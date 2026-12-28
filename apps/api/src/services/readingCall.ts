import { AsyncResource } from 'node:async_hooks';
import { z } from 'zod';
import { MATE_TONES, type MateTone } from '../domain/mate.js';
import { tidyLatin, toLatin } from '../domain/uzbekScript.js';
import { askForJson, TEXT, type Generate } from '../integrations/askForJson.js';
import type { LiveVoice, LiveVoiceEvents, OpenLiveVoice } from '../integrations/geminiLive.js';
import { patienceMs, STAND_INS, type MateLine } from '../integrations/mateTalker.js';
import { prepareSpeechText, type StreamSpeech } from '../integrations/ttsRouter.js';
import { styleOf } from '../integrations/uzbekReader.js';
import { firstAnswer } from '../integrations/zeroBudgetRouter.js';
import { callSoFar, MATE_CUES } from '../prompts/mateLivePrompt.js';

/** Hears the learner and says nothing. `onActivity` tells when somebody begins and stops to speak. */
export type OpenEars = (
  events: Pick<LiveVoiceEvents, 'onHeard' | 'onClosed'> & {
    onActivity: (isSpeaking: boolean) => void;
  },
) => Promise<LiveVoice>;

interface Parts {
  /** The voice that does everything itself, and has an accent in Uzbek. */
  native: OpenLiveVoice;
  ears: OpenEars;
  generate: Generate;
  read: StreamSpeech;
  /** How somebody sounds, by the name of the voice. */
  mannerOf: (voiceName: string) => string;
  /** Whether the voice that reads is at its limit. */
  isResting: () => boolean;
}

const LineSchema = z.object({ tone: z.enum(MATE_TONES).catch('calm'), reply: TEXT(700) });
const LINE_SHAPE = z.toJSONSchema(LineSchema, { io: 'input' }) as Record<string, unknown>;
const FORMAT = `
You write what you say; a voice reads it aloud at once. Output ONLY valid JSON: {"tone":"calm","reply":"..."}. "reply" holds nothing but the spoken words: no stage directions, no emoji. "tone" is one of ${MATE_TONES.join(', ')}.`;

/** On the phone somebody waits; in messages Google gets more time. */
const MOST_PATIENCE_MS = 1_200;
const LINES_TOLD = 24;
/** How often the words catch up with the voice. */
const TICK_MS = 100;
const BYTES_PER_MS = 48;
/** Until all of the sound is there, its length is guessed from the letters. */
const MS_A_LETTER = 65;

/**
 * A call in Uzbek in three parts: Google's live model listens, the AI of the messages thinks, and the
 * model that knows Uzbek speaks. The live model could do it all, and a second sooner, but it speaks
 * Uzbek with an accent. It takes over, with all that was said, when the reading voice has reached its
 * limit; the call goes on without a break.
 */
export const callWithReader =
  (parts: Parts): OpenLiveVoice =>
  async (params, events) => {
    if (!('uzbekVoice' in params) || parts.isResting()) return parts.native(params, events);
    const call = new ReadingCall(parts, params, events);
    try {
      await call.open();
    } catch (err) {
      console.warn('[ReadingCall]', err instanceof Error ? err.message.slice(0, 160) : err);
      return parts.native(params, events);
    }
    return call;
  };

class ReadingCall implements LiveVoice {
  private readonly lines: MateLine[] = [];
  private ears: LiveVoice | null = null;
  /** The voice that has taken over. */
  private native: LiveVoice | null = null;
  private isSwitching = false;
  /** The learner's sound while the other voice is being opened. */
  private waiting: Buffer[] = [];
  private isClosed = false;

  private isLearnerSpeaking = false;
  /** Said by the learner and not answered yet. */
  private heard = '';
  /** What is thought of or said at the moment. */
  private work: AbortController | null = null;
  /** Takes back what has not been heard of the line; `null` when nothing is being said. */
  private cutShort: (() => void) | null = null;
  /** An order that came while something was being said. */
  private nextCue = '';

  constructor(
    private readonly parts: Parts,
    private readonly params: { system: string; uzbekVoice: string },
    private readonly events: LiveVoiceEvents,
  ) {}

  async open(): Promise<void> {
    // The filter for private things knows the learner only inside the request that began the call
    const bound = <A extends unknown[]>(fn: (...args: A) => void) => AsyncResource.bind(fn);
    const ears = await this.parts.ears({
      onHeard: bound((text: string) => this.onHeard(text)),
      onActivity: bound((isSpeaking: boolean) => this.onActivity(isSpeaking)),
      onClosed: (reason) => {
        if (this.isClosed || this.isSwitching || this.native) return;
        this.close();
        this.events.onClosed(reason);
      },
    });
    if (this.isClosed) ears.close();
    else this.ears = ears;
  }

  sendAudio(pcm: Buffer): void {
    if (this.native) this.native.sendAudio(pcm);
    else if (this.isSwitching) this.waiting.push(Buffer.from(pcm));
    else this.ears?.sendAudio(pcm);
  }

  sendText(cue: string): void {
    if (this.native) this.native.sendText(cue);
    else if (this.work) this.nextCue = cue;
    else void this.answer(cue);
  }

  close(): void {
    this.isClosed = true;
    this.work?.abort();
    this.cutShort?.();
    this.ears?.close();
    this.native?.close();
    for (const piece of this.waiting) piece.fill(0);
    this.waiting = [];
  }

  private onHeard(text: string): void {
    if (this.isClosed || this.native) return;
    const words = this.heard && !/^\s/.test(text) ? ` ${text}` : text;
    this.heard += words;
    this.events.onHeard(words);
    this.answerWhenQuiet();
  }

  private onActivity(isSpeaking: boolean): void {
    if (this.isClosed || this.native) return;
    this.isLearnerSpeaking = isSpeaking;
    if (!isSpeaking) return this.answerWhenQuiet();
    // They go on, or speak over the voice: nobody wants to hear the rest
    this.work?.abort();
    this.work = null;
    if (!this.cutShort) return;
    this.cutShort();
    this.events.onInterrupted();
  }

  private answerWhenQuiet(): void {
    if (this.isLearnerSpeaking || !this.heard.trim() || this.isSwitching) return;
    this.work?.abort(); // an answer to the first half of it
    void this.answer('');
  }

  /** Answers what was heard, or does what a cue says. */
  private async answer(cue: string): Promise<void> {
    const work = new AbortController();
    this.work = work;
    const { signal } = work;
    try {
      if (this.parts.isResting()) throw new Error('the voice that reads is at its limit');
      const line = await this.think(cue || `They now say:\n${this.heard.trim()}`);
      if (signal.aborted) return;
      await this.say(line, signal);
    } catch (err) {
      if (signal.aborted) return;
      console.warn('[ReadingCall]', err instanceof Error ? err.message.slice(0, 160) : err);
      return void this.switchToNative(cue);
    } finally {
      if (this.work === work) this.work = null;
    }
    const { nextCue } = this;
    this.nextCue = '';
    if (nextCue && !signal.aborted && !this.work) void this.answer(nextCue);
  }

  private async think(now: string): Promise<{ tone: MateTone; reply: string }> {
    const { generate } = this.parts;
    const past = this.lines
      .slice(-LINES_TOLD)
      .map(({ role, text }) => `${role === 'user' ? 'They' : 'You'}: ${text}`)
      .join('\n');
    const prompt = {
      system: `${this.params.system}${FORMAT}`,
      user: past ? `The call so far:\n${past}\n\n${now}` : now,
    };
    const ask = (customChain?: typeof STAND_INS) =>
      askForJson(generate, LineSchema, prompt, 'uz_talk', {
        jsonSchema: LINE_SHAPE,
        temperature: 0.8,
        timeoutMs: 6_000,
        totalBudgetMs: 12_000,
        customChain,
      });
    const { data } = await firstAnswer(
      [() => ask(), () => ask(STAND_INS)],
      Math.min(MOST_PATIENCE_MS, patienceMs()),
    );
    return { tone: data.tone, reply: tidyLatin(toLatin(data.reply)) };
  }

  /** Resolves when the learner has heard the line. Fails when nothing of it was heard. */
  private async say(line: { tone: MateTone; reply: string }, signal: AbortSignal): Promise<void> {
    const { events } = this;
    const words = line.reply.split(/(?<=\s)/);
    let told = 0;
    let bytes = 0;
    let isWhole = false;
    let beganAt = 0;
    let finish: () => void = () => undefined;
    const over = new Promise<void>((resolve) => {
      finish = resolve;
    });
    /** Gives the words at the pace of the voice, so that a cut line is written down as it was heard. */
    const keepUp = () => {
      const passed = performance.now() - beganAt;
      const known = bytes / BYTES_PER_MS;
      const length = isWhole ? known : Math.max(known, line.reply.length * MS_A_LETTER);
      const due = Math.min(words.length, Math.ceil((words.length * passed) / Math.max(1, length)));
      if (due > told) events.onSaid(words.slice(told, due).join(''));
      told = Math.max(told, due);
      if (!isWhole || passed < length) return;
      end();
      events.onTurnEnd();
    };
    let timer: NodeJS.Timeout | undefined;
    const end = () => {
      clearInterval(timer);
      this.cutShort = null;
      const said = words.slice(0, told).join('').trim();
      if (said) this.lines.push({ role: 'ai', text: told < words.length ? `${said}—` : said });
      finish();
    };
    const { uzbekVoice } = this.params;
    const style = styleOf({
      voiceName: uzbekVoice,
      manner: this.parts.mannerOf(uzbekVoice),
      tone: line.tone,
    });
    await this.parts.read({ text: prepareSpeechText(line.reply), style, voice: uzbekVoice }, (pcm) => {
      if (signal.aborted) return;
      if (!beganAt) {
        beganAt = performance.now();
        if (this.heard.trim()) this.lines.push({ role: 'user', text: this.heard.trim() });
        this.heard = '';
        this.cutShort = end;
        timer = setInterval(keepUp, TICK_MS);
      }
      bytes += pcm.byteLength;
      events.onAudio(pcm);
    }, signal); // prettier-ignore
    isWhole = true;
    if (beganAt) await over;
  }

  /** The reading voice is at its limit, or away: the other one goes on where the call stands. */
  private async switchToNative(cue: string): Promise<void> {
    if (this.isSwitching || this.isClosed) return;
    this.isSwitching = true;
    this.ears?.close();
    const { system, uzbekVoice } = this.params;
    const heard = this.heard.trim();
    const lines: MateLine[] = heard ? [...this.lines, { role: 'user', text: heard }] : this.lines;
    try {
      const native = await this.parts.native(
        { system: lines.length > 0 ? `${system}${callSoFar(lines)}` : system, uzbekVoice },
        this.events,
      );
      if (this.isClosed) return native.close();
      this.native = native;
      native.sendText(cue || MATE_CUES.answer);
      for (const piece of this.waiting) native.sendAudio(piece);
      this.waiting = [];
    } catch (err) {
      if (this.isClosed) return;
      this.close();
      this.events.onClosed(err instanceof Error ? err.message : String(err));
    }
  }
}

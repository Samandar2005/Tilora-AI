import { AsyncResource } from 'node:async_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { Exchanges } from '../domain/liveExchanges.js';
import type { MateFact } from '../domain/mate.js';
import type { AccentTarget } from '../domain/phonetics.js';
import type { LiveVoice, OpenLiveVoice } from '../integrations/geminiLive.js';
import type { RouteKit } from '../routes/routeKit.js';
import type { UserRecord } from '../store/tiloraStore.js';
import { LEARNER_BYTES_PER_SEC, LearnerClips, type LearnerClip } from './learnerClips.js';
import { EnglishHost, type LiveHost } from './liveHost.js';
import type { LiveLine } from './liveLine.js';
import { finishLater, rateSpokenTurns, type SpokenTurn } from './liveRating.js';
import { MateHost, type MateCallRequest } from './mateLive.js';
import { isEndless, QuotaExceededError, type DailyQuotaState } from './quotaGuard.js';

export interface LiveRequest {
  /** The topic of a free talk, as everywhere else: "preset: the learner's own words". */
  context: string;
  /** Or a scene. */
  scenarioSlug: string;
  /** Who a free talk is with; empty for the one the learner had last. */
  partner: string;
  targetAccent: AccentTarget;
  /** Or the Uzbek companion. */
  mate: MateCallRequest | null;
}

export type LiveEnd =
  | 'stop'
  | 'limit'
  | 'silence'
  | 'long'
  | 'elsewhere'
  | 'unavailable'
  | 'pro'
  /** The learner's connection was lost and did not come back. */
  | 'lost';

export interface LiveEndMessage {
  type: 'end';
  reason: LiveEnd;
  seconds: number;
  threadId: string | null;
  /** How many times the learner spoke. */
  turnsCount: number;
  goalsDone: string[];
  /** The learner's voice is being listened to; the conversation has the result a little later. */
  isRating: boolean;
  /** What the Uzbek companion has remembered. */
  learned: MateFact[];
  quota: DailyQuotaState | null;
}

export type LiveMessage =
  | {
      type: 'ready';
      /** To be named when the client comes back after a lost connection. */
      call: string;
      /** `null` when there is no limit. */
      secondsLeft: number | null;
    }
  | { type: 'heard' | 'said'; text: string }
  /** The voice begins to speak; its words follow, and `turn` ends them. */
  | { type: 'answer' }
  | { type: 'turn' }
  | { type: 'interrupted' }
  | { type: 'time'; secondsLeft: number | null }
  /** The voice is gone for a moment, or back. */
  | { type: 'line'; isUp: boolean }
  | LiveEndMessage;

/** Seconds are charged in blocks, so that a talk that breaks off costs at most one. */
const BLOCK_SEC = 5;
/** Of the learner's own silence. */
const SILENCE_SEC = 45;
const HELP_AFTER_SEC = 12;
/** Nobody talks for so long: a phone was forgotten next to a radio. */
const LONGEST_SEC = 3 * 60 * 60;
/** The partner says goodbye instead of being cut off: in a pause, or at the latest moment. */
const GOODBYE_SEC = 12;
const LATEST_GOODBYE_SEC = 7;

/** After so long without a sign of life the learner is not there, and the time stands still. */
const BLINK_SEC = 2;
const AWAY_SEC = 30;
/** Sound that waited for a connection comes all at once. */
const MOST_AT_ONCE_BYTES = 15 * LEARNER_BYTES_PER_SEC;
const WAITING_BYTES = 10 * LEARNER_BYTES_PER_SEC;

/** A voice that is cut again and again is not worth waiting for. */
const MOST_CUTS_A_MINUTE = 3;
const TRIES = 3;
const TRY_AGAIN_MS = 1_000;

/** The voice comes as 16-bit samples at 24 kHz. */
const VOICE_BYTES_PER_MS = 48;
const VOICE_LOUDNESS = 500;
/** A pause between two words is no end of speaking. */
const WORD_GAP_MS = 1_200;
/** So many of the learner's longest answers are listened to after the call. */
const RATED_ANSWERS = 3;

/** Seconds of a clip in which somebody speaks. */
export function voicedSeconds(pcm: Buffer): number {
  const samples = Math.floor(pcm.byteLength / 2);
  if (samples === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples; i += 1) sum += pcm.readInt16LE(i * 2) ** 2;
  return Math.sqrt(sum / samples) > VOICE_LOUDNESS ? samples / 16_000 : 0;
}

const reasonOf = (err: unknown) => (err instanceof Error ? err.message : err);

interface LiveTalkParams {
  kit: RouteKit;
  openVoice: OpenLiveVoice;
  user: UserRecord;
  request: LiveRequest;
  line: Pick<LiveLine, 'id' | 'tell' | 'play' | 'tick'>;
  /** Called when everything is over and saved. */
  onEnd: (end: LiveEndMessage) => void;
}

/**
 * One live talk of a learner, from the first ring to the saved conversation. The sound goes through
 * as it comes; only the learner's longest answers stay in memory, until they have been rated.
 */
export class LiveTalk {
  private readonly talk = new Exchanges();
  private readonly clips = new LearnerClips();
  /** The learner's longest answers, by the exchange they belong to. */
  private readonly longest = new Map<string, LearnerClip>();

  private voice: LiveVoice | null = null;
  /** Counts the voices of this call: what an earlier one still sends means nothing. */
  private voices = 0;
  /** The learner's sound while there is no voice to hear it. */
  private waiting: Buffer[] = [];
  private cutsAt: number[] = [];

  private timer: ReturnType<typeof setInterval> | undefined;
  private ending: Promise<void> | null = null;
  private seconds = 0;
  /** Seconds that have been charged; the last of them may still be to come. */
  private paidSec = 0;
  private spokenSec = 0;
  private allowedBytes = 2 * LEARNER_BYTES_PER_SEC;

  private isAnswering = false;
  /** Until when the learner hears what has been sent so far. */
  private audibleUntil = 0;
  private learnerSpokeAt = -Infinity;
  private hasSpokenSince = false;
  private silentSec = 0;
  private isHelping = false;
  private hasHelped = false;
  private hasSaidGoodbye = false;

  private constructor(
    private readonly p: LiveTalkParams,
    private readonly host: LiveHost,
    private quota: DailyQuotaState,
  ) {}

  /** Rings. The talk that is returned may be over already. */
  static async start(params: LiveTalkParams): Promise<LiveTalk> {
    const { kit, user, request } = params;
    const host = request.mate
      ? await MateHost.find(kit, user, request.mate)
      : await EnglishHost.find(kit, user, request);
    const quota = await kit.quotaGuard.getQuotaState(user.id, user.isPro);
    const talk = new LiveTalk(params, host, quota);
    await talk.begin();
    return talk;
  }

  private get secondsLeft(): number {
    const paidFor = this.quota.liveSecRemaining + this.paidSec - this.seconds;
    return Math.max(0, Math.min(paidFor, LONGEST_SEC - this.seconds));
  }

  /** For the learner: nobody has to know of the end that is only there for forgotten phones. */
  private get shownSecondsLeft(): number | null {
    return isEndless(this.quota.liveSecRemaining) ? null : this.secondsLeft;
  }

  // Both may be asked for from outside the request that began the call, where the PII filter knows
  // no names
  /** Ends the talk and saves it. `isQuick` leaves out what takes time: the server is stopping. */
  readonly stop = AsyncResource.bind((reason: LiveEnd, isQuick = false): Promise<void> =>
    this.finish(reason, isQuick),
  );
  private readonly replaceVoice = AsyncResource.bind((reason: string): Promise<void> =>
    this.takeOver(reason),
  );

  private async begin(): Promise<void> {
    const { user, line } = this.p;
    if (await this.host.isClosed()) return this.stop('pro');
    if (this.quota.liveSecRemaining <= 0) return this.stop(user.isPro ? 'limit' : 'pro');

    try {
      const begin = await this.openVoice(true);
      if (this.ending) return;
      line.tell({ type: 'ready', call: line.id, secondsLeft: this.shownSecondsLeft });
      this.voice?.sendText(begin);
      await this.host.onBegun();
    } catch (err) {
      console.warn('[LiveTalk] Ovoz ochilmadi:', reasonOf(err));
      return this.stop('unavailable');
    }
    await this.charge();
    if (this.ending) return;
    this.timer = setInterval(() => this.everySecond(), 1_000);
  }

  /** Opens a voice that knows what has been said so far. Returns how it is to begin. */
  private async openVoice(isFirst = false): Promise<string> {
    const { line } = this.p;
    const { talk } = this;
    const { voice: wanted, begin } = await this.host.prepare([...talk.list, talk.current], isFirst);

    this.voices += 1;
    const own = this.voices;
    const isOwn = () => own === this.voices && !this.ending;
    const voice = await this.p.openVoice(wanted, {
      onAudio: (pcm) => {
        if (!isOwn()) return;
        this.beginAnswer();
        const from = Math.max(performance.now(), this.audibleUntil);
        this.audibleUntil = from + pcm.byteLength / VOICE_BYTES_PER_MS;
        line.play(pcm);
      },
      onInterrupted: () => {
        if (!isOwn()) return;
        this.endAnswer();
        this.audibleUntil = 0;
        this.clips.mix();
        line.tell({ type: 'interrupted' });
      },
      onHeard: (text) => {
        if (!isOwn()) return;
        this.silentSec = 0;
        this.hasHelped = false;
        this.spoken('heard', text);
      },
      onSaid: (text) => {
        if (isOwn()) this.spoken('said', text);
      },
      onTurnEnd: () => {
        if (!isOwn()) return;
        this.endAnswer();
        line.tell({ type: 'turn' });
      },
      onClosed: (reason) => {
        if (isOwn()) void this.replaceVoice(reason);
      },
    });
    // Hung up while it was ringing
    if (isOwn()) this.voice = voice;
    else voice.close();
    return begin;
  }

  /** Words of either side: for the conversation, and for the learner to read. */
  private spoken(type: 'heard' | 'said', text: string): void {
    this.talk[type](text);
    this.tell(type, this.host.show(type, text));
  }

  private tell(type: 'heard' | 'said', text: string): void {
    if (text) this.p.line.tell({ type, text });
  }

  private beginAnswer(): void {
    if (this.isAnswering) return;
    this.isAnswering = true;
    this.hasSpokenSince = false;
    // An answer means that something was said, also when the words of it did not come through
    if (!this.isHelping) this.silentSec = 0;
    this.isHelping = false;
    const { id } = this.talk.beginAnswer();
    this.keep(id, this.clips.cut());
    this.tell('heard', this.host.show('heard', null));
    this.p.line.tell({ type: 'answer' });
  }

  private endAnswer(): void {
    this.isAnswering = false;
    this.tell('said', this.host.show('said', null));
    this.talk.endAnswer();
  }

  /** Of all answers only the longest few are kept. */
  private keep(exchangeId: string, clip: LearnerClip | null): void {
    if (!clip) return;
    this.longest.get(exchangeId)?.pcm.fill(0);
    this.longest.set(exchangeId, clip);
    if (this.longest.size <= RATED_ANSWERS) return;
    const [[id, shortest]] = [...this.longest].sort((a, b) => a[1].voicedSec - b[1].voicedSec);
    shortest.pcm.fill(0);
    this.longest.delete(id);
  }

  /** The voice was cut in the middle of a call. Another one goes on where it stopped. */
  private async takeOver(reason: string): Promise<void> {
    const { line } = this.p;
    console.warn('[LiveTalk] Ovoz uzildi:', reason);
    this.voice = null;
    this.cutsAt = [...this.cutsAt.filter((at) => this.seconds - at < 60), this.seconds];
    if (this.cutsAt.length > MOST_CUTS_A_MINUTE) return this.stop('unavailable');
    line.tell({ type: 'line', isUp: false });
    for (let left = TRIES; left > 0 && !this.ending; left -= 1) {
      try {
        const begin = await this.openVoice();
        if (this.ending) return;
        this.goOn(begin);
        line.tell({ type: 'line', isUp: true });
        return;
      } catch (err) {
        console.warn('[LiveTalk] Qayta ulanmadi:', reasonOf(err));
        if (left > 1) await sleep(TRY_AGAIN_MS);
      }
    }
    return this.stop('unavailable');
  }

  /** Tells a new voice where the call stands: who was speaking, and what is still to be answered. */
  private goOn(begin: string): void {
    const { voice, waiting, talk } = this;
    const heard = talk.current.heard.trim();
    const said = talk.current.said.trim();
    this.waiting = [];
    if (!voice) return;
    let sound: readonly Buffer[] = waiting;
    if (this.isAnswering) {
      this.spoken('said', ' '); // the next word begins without a space
      voice.sendText(this.host.cueToFinish(said));
    } else if (heard && !said) {
      this.spoken('heard', ' ');
      if (!this.isLearnerSpeaking) voice.sendText(this.host.cues.answer);
    } else if (this.hasSpokenSince) {
      sound = this.clips.pending; // nobody has understood it yet
    } else if (!said && talk.list.length === 0) voice.sendText(begin);
    for (const piece of sound) voice.sendAudio(piece);
    for (const piece of waiting) piece.fill(0);
  }

  private get isLearnerSpeaking(): boolean {
    return performance.now() - this.learnerSpokeAt < WORD_GAP_MS;
  }

  private get isPartnerAudible(): boolean {
    return performance.now() < this.audibleUntil;
  }

  onAudio(pcm: Buffer): void {
    // Nobody can speak faster than time; whoever sends more is not a microphone
    if (this.ending || pcm.byteLength > this.allowedBytes) return;
    this.allowedBytes -= pcm.byteLength;
    const voicedSec = voicedSeconds(pcm);
    this.spokenSec += voicedSec;
    if (voicedSec > 0) {
      this.learnerSpokeAt = performance.now();
      if (!this.isPartnerAudible) this.hasSpokenSince = true;
    }
    if (this.voice) this.voice.sendAudio(pcm);
    else if (this.waiting.length * pcm.byteLength < WAITING_BYTES) {
      this.waiting.push(Buffer.from(pcm));
    }
    this.clips.add(pcm, this.isPartnerAudible);
  }

  /** The learner is back and hears so many bytes of the voice only now. */
  onBack(voiceBytes: number): void {
    const until = performance.now() + voiceBytes / VOICE_BYTES_PER_MS;
    this.audibleUntil = Math.max(this.audibleUntil, until);
  }

  private everySecond(): void {
    const awaySec = this.p.line.tick(); // also while it is being saved: the learner waits for it
    if (this.ending) return;
    this.allowedBytes = Math.min(
      MOST_AT_ONCE_BYTES,
      this.allowedBytes + 1.25 * LEARNER_BYTES_PER_SEC,
    );
    if (awaySec >= AWAY_SEC) {
      void this.stop('lost');
      return;
    }
    if (awaySec >= BLINK_SEC || !this.voice) return; // nobody is on the phone: it costs nothing
    this.seconds += 1;
    if (!this.isPartnerAudible) this.silentSec += 1;
    this.giveCues(this.voice);
    if (this.silentSec >= SILENCE_SEC) void this.stop('silence');
    else if (this.seconds >= LONGEST_SEC) void this.stop('long');
    else if (this.seconds % BLOCK_SEC === 0) {
      void this.charge().catch((err: unknown) => {
        console.error('[LiveTalk]', reasonOf(err));
        void this.stop('unavailable');
      });
    }
  }

  /** What somebody on the phone would notice alone: that the other one is stuck, or time is up. */
  private giveCues(voice: LiveVoice): void {
    const isQuiet = !this.isAnswering && !this.isPartnerAudible && !this.isLearnerSpeaking;
    const { secondsLeft } = this;
    if (!this.hasSaidGoodbye && secondsLeft <= GOODBYE_SEC) {
      if (!isQuiet && secondsLeft > LATEST_GOODBYE_SEC) return;
      this.hasSaidGoodbye = true;
      voice.sendText(this.host.cues.goodbye);
    } else if (
      isQuiet &&
      !this.hasHelped &&
      !this.hasSaidGoodbye &&
      this.silentSec >= HELP_AFTER_SEC
    ) {
      this.hasHelped = true;
      this.isHelping = true;
      voice.sendText(this.host.cues.help);
    }
  }

  private async charge(): Promise<void> {
    const { kit, user, line } = this.p;
    try {
      this.quota = await kit.quotaGuard.consume(user.id, user.isPro, 'liveSecUsed', BLOCK_SEC);
      this.paidSec += BLOCK_SEC;
      line.tell({ type: 'time', secondsLeft: this.shownSecondsLeft });
    } catch (err) {
      if (!(err instanceof QuotaExceededError)) throw err;
      await this.stop('limit');
    }
  }

  private finish(reason: LiveEnd, isQuick: boolean): Promise<void> {
    this.ending ??= (async () => {
      const { kit, user } = this.p;
      this.voice?.close();
      this.keep(this.talk.current.id, this.clips.cut());
      this.talk.close();
      const answers = this.talk.list.filter((it) => it.heard);
      const saved =
        answers.length > 0
          ? await this.host.save(this.talk.list, isQuick).catch(this.report('Saqlanmadi'))
          : null;

      const { ratedAccent } = this.host;
      const turns: SpokenTurn[] = [];
      for (const [turnId, { pcm }] of this.longest) {
        const heard = answers.find((it) => it.id === turnId)?.heard;
        if (heard && saved && ratedAccent && !isQuick) turns.push({ turnId, heard, pcm });
        else pcm.fill(0);
      }
      const isRating = saved !== null && turns.length > 0;
      if (isRating && ratedAccent) {
        finishLater(saved.threadId, async () => {
          const { threadId } = saved;
          const rated = { user, threadId, targetAccent: ratedAccent, turns };
          await this.count(await rateSpokenTurns(kit, rated));
        });
      } else if (saved) await this.count(null).catch(this.report('Hisoblanmadi'));
      const quota = await kit.quotaGuard.getQuotaState(user.id, user.isPro).catch(() => this.quota);
      clearInterval(this.timer);
      this.p.onEnd({
        type: 'end',
        reason,
        seconds: this.seconds,
        threadId: saved?.threadId ?? null,
        turnsCount: answers.length,
        goalsDone: saved?.goalsDone ?? [],
        isRating,
        learned: saved?.learned ?? [],
        quota,
      });
    })();
    return this.ending;
  }

  private report =
    (what: string) =>
    (err: unknown): null => {
      console.error(`[LiveTalk] ${what}:`, reasonOf(err));
      return null;
    };

  private count(clarityPct: number | null): Promise<void> {
    return this.host.count(this.talk.list, this.spokenSec, clarityPct);
  }
}

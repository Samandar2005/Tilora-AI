import { wavOf } from '../audio/wavOf.js';
import type { MateTone } from '../domain/mate.js';
import { toLatin } from '../domain/uzbekScript.js';
import type { LiveVoice, OpenLiveVoice } from './geminiLive.js';
import { prepareSpeechText, streamGeminiTts, type StreamSpeech } from './ttsRouter.js';
import { ProviderUnavailableError } from './zeroBudgetRouter.js';

/** The voice is ready in a second; whoever has not begun after this is not coming. */
const FIRST_SOUND_MS = 4_000;
/** Between two pieces of sound. */
const GAP_MS = 5_000;
/** Seconds of 16-bit sound at 24 kHz. */
const BYTES_A_SEC = 48_000;
/** The slowest of them needs a tenth of a second for a letter; after that a line is said again. */
const longestOf = (text: string): number => (1.5 + text.length * 0.115) * BYTES_A_SEC;

/**
 * As short as it is on purpose. With a word more about how to say the line (the character, the mood,
 * "like a friend") the model now and then said that aloud instead; without it, never in 64 lines. The
 * mood is in the line itself.
 */
const ORDER = 'Repeat in Uzbek, word for word, what stands between <<< and >>>. Nothing else.';

/** Somebody of the companions, as they say a line. */
export interface Actor {
  /** By the name Google gives it. */
  voiceName: string;
  manner: string;
  tone: MateTone;
}

/** For a model that reads. It takes the style apart from the line, and never says it aloud. */
export const styleOf = ({ manner, tone }: Actor): string =>
  `A native speaker from Tashkent talking with a close friend; the voice is ${manner}, and now ${tone}. Living everyday Uzbek with real feeling, small pauses and breaths. Never read aloud, never like an announcer.`;

/**
 * Says a line of a companion, heard while it is still being made. The model that reads comes first: it
 * knows Uzbek, while the one that talks has a foreign accent in it. That one has limits of its own.
 */
export async function sayLine(
  openVoice: OpenLiveVoice,
  { text, actor }: { text: string; actor: Actor },
  onSound: (pcm: Buffer) => void,
  signal?: AbortSignal,
  read: StreamSpeech = streamGeminiTts,
): Promise<void> {
  const line = { text: toLatin(prepareSpeechText(text)), style: styleOf(actor) };
  try {
    await read({ ...line, voice: actor.voiceName }, onSound, signal);
  } catch (err) {
    if (signal?.aborted) throw err;
    console.warn('[UzbekReader]', err instanceof Error ? err.message.slice(0, 160) : err);
    await readAsTalking(openVoice, { text, voiceName: actor.voiceName }, onSound, signal);
  }
}

/** The whole line in one piece, for those who cannot play it while it comes. */
export async function clipAsTalking(
  openVoice: OpenLiveVoice,
  line: { text: string; voiceName: string },
): Promise<Buffer> {
  const pieces: Buffer[] = [];
  await readAsTalking(openVoice, line, (pcm) => pieces.push(pcm));
  return wavOf(pieces, 24_000);
}

/**
 * Should the model say something else after all, it is not to be heard. Its words show it: they come
 * together with the first sound when all is well, and most of a second later when it is not. So the
 * sound waits for them this long, and only when they are late.
 */
const WORDS_MS = 1_000;

const wordsOf = (text: string): string[] =>
  toLatin(text)
    .toLowerCase()
    .replace(/[ʻʼ‘’'`]/g, '')
    .split(/[^\p{L}]+/u)
    .filter(Boolean);

/** The same word, or one that was written down with a slip. */
function isNear(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let at = 0;
  while (at < a.length && a[at] === b[at]) at += 1;
  const shorter = Math.min(a.length, b.length);
  return (
    a.slice(at + 1) === b.slice(at + 1) || // another letter
    (a.length !== b.length &&
      (a.length > b.length ? a.slice(at + 1) === b.slice(at) : a.slice(at) === b.slice(at + 1))) ||
    at >= shorter
  );
}

/** Whether what is heard is the beginning of the line; `null` when that cannot be said yet. */
export function isOnLine(said: string, line: string): boolean | null {
  const text = wordsOf(line).slice(0, 7);
  const [first = '', ...more] = wordsOf(said);
  if (!first) return null;
  if (isNear(first, text[0] ?? '')) return true;
  const long = [first, ...more].filter((word) => word.length > 2).slice(0, 3);
  if (long.some((word) => text.some((other) => isNear(word, other)))) return true;
  return long.length >= 2 ? false : null;
}

/** Whether the whole line was said and something else has begun. */
export function isBeyond(said: string, line: string): boolean {
  const [heard, whole] = [wordsOf(said).join(''), wordsOf(line).join('')];
  const at = heard.indexOf(whole);
  return at >= 0 && heard.length - at - whole.length > 5;
}

/**
 * Reads a line aloud with a voice that talks: the same as on the phone, and heard while it is still
 * speaking. Sound goes to `onSound` as 16-bit samples at 24 kHz. Resolves when all of it was said, and
 * fails when nobody spoke; what was heard before a voice broke off is not said again. A voice that says
 * something else is stopped before it is heard, and another one speaks.
 */
export async function readAsTalking(
  openVoice: OpenLiveVoice,
  line: { text: string; voiceName: string },
  onSound: (pcm: Buffer) => void,
  signal?: AbortSignal,
): Promise<void> {
  const text = toLatin(prepareSpeechText(line.text)).replace(/[<>]/g, ' ');
  const spoken = { text, voiceName: line.voiceName };
  const isSaid = await sayOnce(openVoice, spoken, onSound, signal, false);
  if (isSaid) return;
  if (!(await sayOnce(openVoice, spoken, onSound, signal, true))) {
    throw new ProviderUnavailableError('gemini-live: said something else', { status: 503 });
  }
}

/** Resolves to `false` when nothing was heard: the voice was away, or said something else. */
function sayOnce(
  openVoice: OpenLiveVoice,
  { text, voiceName }: { text: string; voiceName: string },
  onSound: (pcm: Buffer) => void,
  signal: AbortSignal | undefined,
  isSecondTry: boolean,
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    let voice: LiveVoice | null = null;
    /** Sound that waits for its words; `null` when it may be heard as it comes. */
    let held: Buffer[] | null = [];
    let said = '';
    let bytes = 0;
    let isOver = false;
    let timer: NodeJS.Timeout | undefined;
    let wordsTimer: NodeJS.Timeout | undefined;
    const end = () => {
      isOver = true;
      clearTimeout(timer);
      clearTimeout(wordsTimer);
      signal?.removeEventListener('abort', leave);
      voice?.close();
    };
    const release = () => {
      clearTimeout(wordsTimer);
      const sound = held ?? [];
      held = null;
      for (const pcm of sound) onSound(pcm);
    };
    /** Looks at the words so far; at the last moment a doubtful beginning is a wrong one. */
    const judge = (isLastMoment: boolean) => {
      if (isOver || !held) return;
      const isRight = isOnLine(said, text) ?? (isLastMoment ? !wordsOf(said).length : null);
      if (isRight) release();
      else if (isRight === false) {
        console.warn('[UzbekReader] the voice said something else');
        end();
        resolve(false);
      }
    };
    const finish = (why?: string) => {
      if (isOver) return;
      if (held?.length) judge(true);
      if (isOver) return;
      end();
      if (held === null || !why) resolve(true);
      else if (!isSecondTry && !signal?.aborted) resolve(false);
      else reject(new ProviderUnavailableError(`gemini-live: ${why}`, { status: 503 }));
    };
    const leave = () => finish('nobody listens');
    const wait = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => finish('no sound'), ms);
    };
    if (signal?.aborted) return finish('nobody listens');
    signal?.addEventListener('abort', leave);
    wait(FIRST_SOUND_MS);
    openVoice(
      {
        system: ORDER,
        uzbekVoice: voiceName,
        isSecondTry,
      },
      {
        onAudio: (pcm) => {
          if (isOver) return;
          wait(GAP_MS);
          bytes += pcm.length;
          if (bytes > longestOf(text)) return finish();
          if (!held) return onSound(pcm);
          held.push(pcm);
          if (held.length === 1) wordsTimer = setTimeout(() => judge(true), WORDS_MS);
          judge(false);
        },
        onInterrupted: () => undefined,
        onHeard: () => undefined,
        onSaid: (words) => {
          said += words;
          if (held?.length) judge(false);
          else if (!held && isBeyond(said, text)) finish();
        },
        onTurnEnd: () => finish(held?.length === 0 ? 'nothing was said' : undefined),
        onClosed: (reason) => finish(reason),
      },
    ).then(
      (opened) => {
        if (isOver) return opened.close();
        voice = opened;
        opened.sendText(`<<<${text}>>>`);
      },
      (err: unknown) => finish(err instanceof Error ? err.message : String(err)),
    );
  });
}

import type { AccentTarget, MateTone, Speaker, UiLang } from '../types.ts';
import { sayAsTalking, synthesizeSpeechWithMeta, synthesizeUzbekCoachSpeech } from './apiClient.ts';
import type { VoicePlayer } from './liveCall.ts';
import { speechParts } from './sentences.ts';

let activeAudioEl: HTMLAudioElement | null = null;
let finishActiveAudio: (() => void) | null = null;

/** Somebody's turn to be heard. Whoever comes next, or a tap on "stop", ends it. */
interface Turn {
  over: boolean;
  /** Resolves when the turn is taken away. */
  ended: Promise<void>;
  end: () => void;
}
let turn: Turn | null = null;

function takeTurn(): Turn {
  stopActiveAudioPlayback();
  const next: Turn = { over: false, ended: Promise.resolve(), end: () => undefined };
  next.ended = new Promise((resolve) => {
    next.end = () => {
      next.over = true;
      resolve();
    };
  });
  turn = next;
  return next;
}

/**
 * Stops any in-flight comparison or TTS audio playback so clips never overlap. A voice that is still
 * on its way is not played any more.
 */
export function stopActiveAudioPlayback(): void {
  turn?.end();
  turn = null;
  silence();
}

function silence(): void {
  // Paused first: whoever waits for the end forgets the clip, and nobody could stop it any more
  try {
    activeAudioEl?.pause();
  } catch {
    // Ignore pause errors
  }
  finishActiveAudio?.();
  finishActiveAudio = null;
  activeAudioEl = null;
  if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cancel errors
    }
  }
}

/**
 * Plays an in-memory object URL (without revoking it) with optional playbackRate & pitch preservation.
 */
export function playAudioUrl(url: string, opts?: { playbackRate?: number }): Promise<void> {
  stopActiveAudioPlayback();
  return startAudio(url, opts);
}

function startAudio(url: string, opts?: { playbackRate?: number }): Promise<void> {
  silence();
  return new Promise((resolve) => {
    const audio = new Audio(url);
    const rate =
      typeof opts?.playbackRate === 'number' && Number.isFinite(opts.playbackRate)
        ? Math.max(0.5, Math.min(2.0, opts.playbackRate))
        : 1.0;
    audio.playbackRate = rate;
    if ('preservesPitch' in audio) {
      audio.preservesPitch = true;
    }

    let settled = false;
    const cleanup = () => {
      if (settled) return;
      settled = true;
      audio.onended = null;
      audio.onerror = null;
      if (activeAudioEl === audio) {
        activeAudioEl = null;
      }
      if (finishActiveAudio === cleanup) {
        finishActiveAudio = null;
      }
      resolve();
    };

    activeAudioEl = audio;
    finishActiveAudio = cleanup;
    audio.onended = cleanup;
    audio.onerror = cleanup;
    void audio.play().catch(cleanup);
  });
}

/**
 * Plays a Blob as audio in RAM and revokes its temporary object URL right after playback.
 */
export async function playAudioBlob(blob: Blob, opts?: { playbackRate?: number }): Promise<void> {
  const url = URL.createObjectURL(blob);
  try {
    await playAudioUrl(url, opts);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Decodes base64 audio entirely in RAM and plays it with optional speed control.
 */
export async function playBase64Audio(
  base64: string,
  mimeType: string,
  opts?: { playbackRate?: number },
): Promise<void> {
  await playAudioBlob(blobOf(base64, mimeType), opts);
}

function blobOf(base64: string, mimeType: string): Blob {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: mimeType || 'audio/wav' });
}

interface UzbekLine {
  token: string;
  text: string;
  uiLang: UiLang;
  /** Who of the companions says it, and how. */
  person: string;
  tone?: MateTone;
}

let linePlayer: VoicePlayer | null = null;

/**
 * Gets the sound ready for lines that come long after a tap: every tap from now on wakes it, and once
 * awake it stays so. Returns what puts it away again.
 */
export function keepVoiceAwake(): () => void {
  let isOver = false;
  const wake = () => void linePlayer?.wake();
  void import('./liveCall.ts')
    .then(({ VoicePlayer }) => {
      if (!isOver) linePlayer ??= new VoicePlayer();
    })
    .catch(() => undefined);
  document.addEventListener('click', wake);
  return () => {
    isOver = true;
    document.removeEventListener('click', wake);
    linePlayer?.close();
    linePlayer = null;
  };
}

/** Lines that were spoken already, for whoever taps to hear one again. */
const spokenLines = new Map<string, ArrayBuffer[]>();
const LINES_KEPT = 12;

/** Says a line with a voice that talks, heard while it is still speaking. `false` when it is away. */
async function talk({ token, text, person, tone }: UzbekLine, mine: Turn): Promise<boolean> {
  const key = `${person}|${tone}|${text}`;
  const known = spokenLines.get(key);
  const leaving = new AbortController();
  void mine.ended.then(() => leaving.abort());
  const { VoicePlayer } = await import('./liveCall.ts');
  linePlayer ??= new VoicePlayer();
  const player = linePlayer;
  if (!(await player.wake())) return mine.over; // it would play to nobody
  if (mine.over) return true;
  void mine.ended.then(() => player.fallSilent());
  const pieces: ArrayBuffer[] = [];
  try {
    if (known) for (const piece of known) player.play(piece);
    else {
      const res = await sayAsTalking(token, { text, person, tone }, leaving.signal);
      const reader = res.body?.getReader();
      let half = new Uint8Array(0); // a sample may be cut in two on its way
      while (reader) {
        const { done, value } = await reader.read();
        if (done || mine.over) break;
        const bytes = new Uint8Array(half.length + value.length);
        bytes.set(half);
        bytes.set(value, half.length);
        const whole = bytes.length - (bytes.length % 2);
        half = bytes.slice(whole);
        if (whole === 0) continue;
        const piece = bytes.slice(0, whole).buffer;
        pieces.push(piece);
        player.play(piece);
      }
      if (pieces.length === 0) return mine.over;
      if (!mine.over) spokenLines.set(key, pieces);
      if (spokenLines.size > LINES_KEPT) spokenLines.delete(spokenLines.keys().next().value!);
    }
    while (!mine.over && player.isSpeaking) await new Promise((next) => setTimeout(next, 60));
    return true;
  } catch {
    return mine.over || pieces.length > 0; // what was heard is not said again
  }
}

/** Reads a line of a companion aloud. A browser has no Uzbek voice, so without ours it is silent. */
export async function playUzbek(params: UzbekLine): Promise<void> {
  if (!params.text.trim()) return;
  const mine = takeTurn();
  if (await talk(params, mine)) return;
  const { token, person, tone } = params;
  // Only the script matters: in the Russian interface a Russian voice would read it
  const uiLang = params.uiLang === 'uz_cyrl' ? 'uz_cyrl' : 'uz_latn';
  const clip = await synthesizeUzbekCoachSpeech({
    token,
    text: params.text.slice(0, 600),
    uiLang,
    person,
    tone,
  }).catch(() => null);
  if (mine.over || !clip?.audioBase64) return;
  const url = URL.createObjectURL(blobOf(clip.audioBase64, clip.mimeType));
  await Promise.race([startAudio(url), mine.ended]);
  URL.revokeObjectURL(url);
}

const WOMEN =
  /\bava|emma|aria|jenny|michelle|sonia|libby|samantha|google uk english female|google us english|zira|female|natasha/i;
const MEN =
  /andrew|brian|christopher|guy|roger|thomas|ryan|david|mark|george|daniel|alex|fred|google uk english male|\bmale/i;
/** The old voices of a system sound like machines and come first; the others say so in their names. */
const NATURAL = /natural|online|neural|premium|enhanced|google|siri/i;

/** The browser's best voice for a speaker: a natural one if there is any, then in the right accent. */
export function browserVoice<V extends { name: string; lang: string }>(
  voices: readonly V[],
  lang: string,
  speaker: Speaker = 'woman',
): V | undefined {
  const [language] = lang.toLowerCase().split('-');
  const spoken = voices.filter((voice) => voice.lang.toLowerCase().startsWith(language));
  const inAccent = (voice: V) => voice.lang.toLowerCase() === lang.toLowerCase();
  const wanted = speaker.startsWith('man') ? MEN : WOMEN;
  const rank = (voice: V) => (NATURAL.test(voice.name) ? 2 : 0) + (inAccent(voice) ? 1 : 0);
  const fitting = spoken
    .filter((voice) => wanted.test(voice.name))
    .sort((a, b) => rank(b) - rank(a));
  const best = fitting.filter((voice) => rank(voice) === rank(fitting[0]));
  const place = Number(speaker.at(-1)) - 1 || 0; // "woman2" is the second one
  return best[place % best.length] ?? spoken.find(inAccent);
}

/**
 * Fallback to the browser/WebView SpeechSynthesis API when server TTS quota hits 429.
 */
export function speakBrowserText(
  text: string,
  lang: string,
  rate?: number,
  speaker?: Speaker,
): Promise<void> {
  stopActiveAudioPlayback();
  return startBrowserVoice(text, lang, rate, speaker);
}

function startBrowserVoice(
  text: string,
  lang: string,
  rate = 0.96,
  speaker: Speaker = 'woman',
): Promise<void> {
  silence();

  return new Promise((resolve) => {
    if (
      !text.trim() ||
      typeof window === 'undefined' ||
      typeof window.speechSynthesis === 'undefined' ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      resolve();
      return;
    }

    try {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      utterance.rate = Math.max(0.6, Math.min(1.6, rate));
      const voice = browserVoice(window.speechSynthesis.getVoices(), lang, speaker);
      if (voice) utterance.voice = voice;
      utterance.onend = () => resolve();
      utterance.onerror = () => resolve();
      window.speechSynthesis.speak(utterance);
    } catch {
      resolve();
    }
  });
}

/**
 * Reads English aloud. The voice of the first sentence is asked for on its own, so that it is heard
 * soon; the rest is made meanwhile. Without the API's voice the browser reads. Resolves when all is
 * said or somebody else has begun.
 */
export async function playSpeech(params: {
  token: string;
  text: string;
  targetAccent: AccentTarget;
  speed?: number;
  speaker?: Speaker;
}): Promise<void> {
  if (!params.text.trim()) return;
  const speed =
    typeof params.speed === 'number' && Number.isFinite(params.speed)
      ? Math.max(0.6, Math.min(1.6, params.speed))
      : 1.0;
  const mine = takeTurn();
  const parts = speechParts(params.text);
  const clips = parts.map((text) => synthesizeSpeechWithMeta({ ...params, text, speed }));
  for (const clip of clips) clip.catch(() => undefined); // looked at when its turn comes

  const readAll = async () => {
    let byBrowser = false; // two different voices in one line would be odd
    for (const [i, text] of parts.entries()) {
      const clip = byBrowser ? null : await clips[i].catch(() => null);
      if (mine.over) return;
      if (clip) {
        const url = URL.createObjectURL(clip.blob);
        await startAudio(url, { playbackRate: clip.speedApplied ? 1.0 : speed });
        URL.revokeObjectURL(url);
      } else {
        byBrowser = true;
        const lang = params.targetAccent === 'UK' ? 'en-GB' : 'en-US';
        await startBrowserVoice(text, lang, speed === 1.0 ? 0.96 : speed, params.speaker);
      }
      if (mine.over) return;
    }
  };
  await Promise.race([readAll(), mine.ended]);
}

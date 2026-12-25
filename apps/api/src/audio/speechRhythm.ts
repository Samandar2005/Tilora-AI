import { parseWavHeader } from './ramTranscoder.js';

/** How an answer flowed, measured from the voice itself. */
export interface SpeechRhythm {
  /** From the first to the last word. */
  talkSec: number;
  /** Silence before the first word. */
  startSec: number;
  /** Silences of a second or more between words. */
  longPauses: number;
  longestPauseSec: number;
  /** Share of the talk that was silent, 0 to 100. */
  silencePct: number;
  /** Words per minute between the first and the last word; `null` when too few to say. */
  wordsPerMin: number | null;
}

const FRAME_SEC = 0.02;
/** Shorter gaps are the closed lips of a "p" or a "t", not a pause. */
const MIN_GAP_SEC = 0.25;
/** Shorter bursts are a click or a tap on the microphone. */
const MIN_VOICE_SEC = 0.08;
const LONG_PAUSE_SEC = 1;
const QUIET_ROOM_DB = -65;
const FAINTEST_SPEECH_DB = -46;
const MIN_WORDS_FOR_SPEED = 5;

const round1 = (value: number) => Math.round(value * 10) / 10;

export function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)?.length ?? 0;
}

/** Loudness of every 20 ms in dB below full scale. */
function loudness(wav: Buffer, sampleRate: number, from: number): number[] {
  const perFrame = Math.round(sampleRate * FRAME_SEC);
  const samples = Math.floor((wav.byteLength - from) / 2);
  const frames: number[] = [];
  for (let start = 0; start + perFrame <= samples; start += perFrame) {
    let energy = 0;
    for (let i = start; i < start + perFrame; i += 1) energy += wav.readInt16LE(from + i * 2) ** 2;
    const rms = Math.sqrt(energy / perFrame) / 32_768;
    frames.push(Math.max(QUIET_ROOM_DB, 20 * Math.log10(rms + 1e-9)));
  }
  return frames;
}

/** Stretches of speech as [first frame, frame after the last]. */
function voicedStretches(frames: number[]): Array<[number, number]> {
  const sorted = [...frames].sort((a, b) => a - b);
  const at = (share: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
  // Between the room and the voice, nearer to the room: quiet word endings still count as speech
  const room = at(0.1);
  const threshold = Math.max(FAINTEST_SPEECH_DB, room + (at(0.95) - room) * 0.35);

  const stretches: Array<[number, number]> = [];
  frames.forEach((db, i) => {
    if (db < threshold) return;
    const last = stretches.at(-1);
    if (last && (i - last[1]) * FRAME_SEC < MIN_GAP_SEC) last[1] = i + 1;
    else stretches.push([i, i + 1]);
  });
  return stretches.filter(([from, to]) => (to - from) * FRAME_SEC >= MIN_VOICE_SEC);
}

/**
 * Measures pauses and speed of a 16-bit mono WAV answer. `null` when it is in another format or
 * holds no speech.
 */
export function measureRhythm(wav: Buffer, transcript: string): SpeechRhythm | null {
  const meta = parseWavHeader(wav);
  if (!meta?.isPcm || meta.bitsPerSample !== 16 || meta.channels !== 1) return null;
  const frames = loudness(wav, meta.sampleRate, wav.byteLength - meta.dataBytes);
  const voiced = frames.length > 0 ? voicedStretches(frames) : [];
  if (voiced.length === 0) return null;

  const first = voiced[0][0];
  const last = voiced[voiced.length - 1][1];
  const talkSec = (last - first) * FRAME_SEC;
  const gaps = voiced.slice(1).map(([from], i) => (from - voiced[i][1]) * FRAME_SEC);
  const words = countWords(transcript);
  return {
    talkSec: round1(talkSec),
    startSec: round1(first * FRAME_SEC),
    longPauses: gaps.filter((gap) => gap >= LONG_PAUSE_SEC).length,
    longestPauseSec: round1(Math.max(0, ...gaps)),
    silencePct: Math.round((gaps.reduce((sum, gap) => sum + gap, 0) / talkSec) * 100),
    wordsPerMin: words >= MIN_WORDS_FOR_SPEED ? Math.round((words / talkSec) * 60) : null,
  };
}

/** Silence that is left before and after every stretch of speech: 0.16 s. */
const EDGE_FRAMES = 8;
const SPEECH_RATE = 16_000;

/**
 * The speech of a clip with the pauses cut short, from the first one or, with `from` 1, from after
 * the first pause. Works on plain 16 kHz samples without a header. The result is a copy: whoever
 * asks for it wipes it.
 */
export function withoutPauses(pcm: Buffer, from: 0 | 1 = 0): { pcm: Buffer; voicedSec: number } {
  const frames = loudness(pcm, SPEECH_RATE, 0);
  const voiced = frames.length > 0 ? voicedStretches(frames).slice(from) : [];
  const bytes = Math.round(SPEECH_RATE * FRAME_SEC) * 2;
  const parts = voiced.map(([start, to], i) => {
    const before = i === 0 ? 0 : Math.ceil((voiced[i - 1][1] + start) / 2);
    const after = i === voiced.length - 1 ? frames.length : Math.floor((to + voiced[i + 1][0]) / 2);
    return pcm.subarray(
      Math.max(before, start - EDGE_FRAMES) * bytes,
      Math.min(after, to + EDGE_FRAMES) * bytes,
    );
  });
  return {
    pcm: Buffer.concat(parts),
    voicedSec: voiced.reduce((sum, [start, to]) => sum + (to - start) * FRAME_SEC, 0),
  };
}

/**
 * The beginning of an answer, cut in a pause so that no word is torn. The result is a copy: whoever
 * asks for it wipes it.
 */
export function firstSeconds(wav: Buffer, maxSec: number): Buffer {
  const meta = parseWavHeader(wav);
  if (!meta || meta.durationSec <= maxSec || meta.bitsPerSample !== 16 || meta.channels !== 1) {
    return Buffer.from(wav);
  }
  const from = wav.byteLength - meta.dataBytes;
  const frames = loudness(wav, meta.sampleRate, from);
  const limit = Math.floor(maxSec / FRAME_SEC);
  const inTime = voicedStretches(frames).filter(([start]) => start < limit);
  // The last pause before the limit, unless it would throw away more than a third of the time
  const pause = inTime
    .slice(1)
    .filter(([start]) => start > limit * 0.66)
    .at(-1)?.[0];
  const samples = Math.round((pause ?? limit) * FRAME_SEC * meta.sampleRate);
  const cut = Buffer.concat([wav.subarray(0, from), wav.subarray(from, from + samples * 2)]);
  cut.writeUInt32LE(cut.byteLength - 8, 4);
  cut.writeUInt32LE(samples * 2, from - 4);
  return cut;
}

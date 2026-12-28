import { Agent, request } from 'node:https';
import { env } from '../config/env.js';
import type { AccentTarget } from '../domain/phonetics.js';
import { ruleOfSound, soundSymbol, type MeasuredSound } from '../domain/sounds.js';
import { castOf, type Speaker } from '../domain/voices.js';
import { isAzurePaid, isAzureSpeechConfigured, throughAzure } from './azureDoor.js';

interface AzureScores {
  PronScore?: number;
  AccuracyScore?: number;
  ErrorType?: string;
  /** Sounds the voice came closest to, best match first. Only for American English. */
  NBestPhonemes?: Array<{ Phoneme: string; Score: number }>;
}

/** REST answers carry the scores on the item itself, SDK ones inside `PronunciationAssessment`. */
type Scored<T> = T & AzureScores & { PronunciationAssessment?: AzureScores };

export interface AzurePronunciationAnswer {
  RecognitionStatus?: string | number;
  DisplayText?: string;
  Duration?: number;
  NBest?: Array<
    Scored<{
      Words?: Array<Scored<{ Word: string; Phonemes?: Array<Scored<{ Phoneme?: string }>> }>>;
    }>
  >;
}

export interface MeasuredWord {
  word: string;
  score: number;
  /** The word is in the sentence but was not said. */
  skipped: boolean;
  /** Empty when Azure does not name the sounds, as in British English. */
  sounds: MeasuredSound[];
}

export interface MeasuredPronunciation {
  score: number;
  words: MeasuredWord[];
}

const scoresOf = (item: Scored<object>): AzureScores => ({
  ...item,
  ...item.PronunciationAssessment,
});

/**
 * Reads what Azure measured. Returns `null` when the clip holds no speech, and throws when there is
 * no score: a missing score must never turn into an invented one.
 */
export function readAzurePronunciation(
  answer: AzurePronunciationAnswer,
): MeasuredPronunciation | null {
  if (['InitialSilenceTimeout', 'BabbleTimeout'].includes(String(answer.RecognitionStatus))) {
    return null;
  }
  const best = answer.NBest?.[0];
  const overall = best && (scoresOf(best).PronScore ?? scoresOf(best).AccuracyScore);
  if (!best || overall === undefined) {
    throw new Error(`Azure gave no pronunciation score (${answer.RecognitionStatus})`);
  }

  const words = (best.Words ?? []).flatMap((item): MeasuredWord[] => {
    const { AccuracyScore, ErrorType } = scoresOf(item);
    if (ErrorType === 'Insertion') return []; // said, but not part of the sentence
    if (ErrorType === 'Omission') return [{ word: item.Word, score: 0, skipped: true, sounds: [] }];
    if (AccuracyScore === undefined) return [];

    const phonemes = item.Phonemes ?? [];
    const sounds = phonemes.flatMap((phoneme, idx): MeasuredSound[] => {
      const scores = scoresOf(phoneme);
      if (!phoneme.Phoneme || scores.AccuracyScore === undefined) return [];
      const sound = soundSymbol(phoneme.Phoneme);
      const closest = soundSymbol(scores.NBestPhonemes?.[0]?.Phoneme ?? '');
      const heard = closest && closest !== sound ? closest : null;
      return [
        {
          sound,
          score: Math.round(scores.AccuracyScore),
          heard,
          ruleId: ruleOfSound(sound, heard, idx === phonemes.length - 1),
        },
      ];
    });
    return [{ word: item.Word, score: Math.round(AccuracyScore), skipped: false, sounds }];
  });
  return { score: Math.round(overall), words };
}

/**
 * Tracks what is used of a monthly quota of Azure, by default that of listening: 300 minutes are free
 * (18 000 sec), and at 85% Gemini Native Audio takes over (Section 8.2 #4).
 */
export class AzureF0QuotaTracker {
  private used = 0;
  private month = '';

  constructor(
    private readonly monthlyLimit: number = env.AZURE_F0_MONTHLY_LIMIT_SEC,
    private readonly switchThreshold: number = env.AZURE_F0_SWITCH_THRESHOLD,
  ) {}

  public recordUsage(amount: number): void {
    this.used = this.getUsed() + Math.max(0, amount);
  }

  /** What was used in the current month: Azure starts a new quota on the first day of each. */
  public getUsed(now: Date = new Date()): number {
    const month = now.toISOString().slice(0, 7);
    if (month !== this.month) {
      this.month = month;
      this.used = 0;
    }
    return this.used;
  }

  public getUsageRatio(): number {
    return this.getUsed() / this.monthlyLimit;
  }

  public isNearMonthlyLimit(): boolean {
    return this.getUsageRatio() >= this.switchThreshold;
  }
}

export const azureQuotaTracker = new AzureF0QuotaTracker();

export const isAzureF0Configured = isAzureSpeechConfigured;

/** Whether the free minutes of listening are over; the paid service has no such limit. */
export const isAzureListeningUsedUp = (tracker: AzureF0QuotaTracker = azureQuotaTracker): boolean =>
  !isAzurePaid() && tracker.isNearMonthlyLimit();

/** Whoever would wait longer than for these is better served by another provider. */
const MOST_WAITING = 5;
const waiting: Array<() => void> = [];
let listening = 0;

/**
 * Sends a clip to Azure when it is its turn. The free tier listens to one clip at a time and
 * refuses every other one with 429, also those of the same learner.
 */
export async function whenAzureIsFree<T>(send: () => Promise<T>): Promise<T> {
  if (listening >= env.AZURE_SPEECH_AT_ONCE) {
    if (waiting.length >= MOST_WAITING) {
      throw Object.assign(new Error('Azure Speech is busy'), { status: 429 });
    }
    await new Promise<void>((resolve) => waiting.push(resolve)); // takes over the place of another
  } else listening += 1;
  try {
    return await send();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else listening -= 1;
  }
}

/** Longest clip the short-audio REST API scores for pronunciation. */
export const AZURE_PRONUNCIATION_MAX_SEC = 30;

/**
 * Assesses WAV (16kHz PCM) audio pronunciation via Azure Speech F0 REST API.
 * Never persists audio to disk; works strictly with in-memory Buffers.
 * Returns `null` when the clip holds no speech.
 */
export async function assessPronunciationWithAzureF0(params: {
  wavBuffer: Buffer;
  referenceText: string;
  /** The text is what was heard, not a sentence to read: words cannot be missing from it. */
  isTranscript?: boolean;
  targetAccent: AccentTarget;
  timeoutMs?: number;
}): Promise<MeasuredPronunciation | null> {
  if (!isAzureF0Configured()) {
    throw new Error('Azure Speech F0 is not configured');
  }

  const locale = params.targetAccent === 'UK' ? 'en-GB' : 'en-US';
  const paConfig = {
    ReferenceText: params.referenceText,
    GradingSystem: 'HundredMark',
    Granularity: 'Phoneme',
    Dimension: 'Comprehensive',
    EnableMiscue: !params.isTranscript,
    // Azure tells which sound was said instead only in American English
    ...(locale === 'en-US' ? { NBestPhonemeCount: 5 } : {}),
  };
  const paHeader = Buffer.from(JSON.stringify(paConfig), 'utf8').toString('base64');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 12_000);

  try {
    let isPaid = false;
    const response = await throughAzure((door) => {
      ({ isPaid } = door);
      return fetch(`${door.stt}?language=${locale}&format=detailed`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          ...door.headers,
          'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
          Accept: 'application/json',
          'Pronunciation-Assessment': paHeader,
        },
        body: new Uint8Array(params.wavBuffer),
      });
    }, whenAzureIsFree);

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const err = new Error(
        `Azure F0 HTTP ${response.status}: ${errText.slice(0, 200)}`,
      ) as Error & {
        status?: number;
      };
      err.status = response.status;
      throw err;
    }

    const answer = (await response.json()) as AzurePronunciationAnswer;
    if (!isPaid) azureQuotaTracker.recordUsage(answer.Duration ? answer.Duration / 10_000_000 : 15);
    return readAzurePronunciation(answer);
  } finally {
    clearTimeout(timer);
  }
}

/** Sends a line to be read and returns the voice. */
export type AskForVoice = (
  url: string,
  headers: Record<string, string>,
  ssml: string,
  signal: AbortSignal,
) => Promise<{ status: number; body: Buffer }>;

/**
 * Opening a connection takes as long as making a short sentence, and between two lines of a talk
 * `fetch` would close it. This one stays open for the next line.
 */
const kept = new Agent({ keepAlive: true, maxFreeSockets: 8 });
const askOverKeptConnection: AskForVoice = (url, headers, ssml, signal) =>
  new Promise((resolve, reject) => {
    const req = request(url, { method: 'POST', agent: kept, headers, signal }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (part: Buffer) => parts.push(part));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(parts) }));
      res.on('error', reject);
    });
    req.on('error', (err: NodeJS.ErrnoException) => {
      // Azure had closed the kept connection meanwhile. The next one is another, or new
      if (req.reusedSocket && err.code === 'ECONNRESET') {
        askOverKeptConnection(url, headers, ssml, signal).then(resolve, reject);
      } else reject(err);
    });
    req.end(ssml);
  });

/** Below this speed the HD voices are not asked: Azure does not promise that they slow down. */
const SLOW = 0.85;
/** Clear enough for every sound, and a quarter of the size of the plain recording. */
const AZURE_VOICE_FORMAT = 'audio-24khz-96kbitrate-mono-mp3';
export const AZURE_VOICE_MIME = 'audio/mpeg';

/** Characters read this month. A paid account goes on after the free ones, and that costs money. */
export const azureVoiceTracker = new AzureF0QuotaTracker(env.AZURE_TTS_MONTHLY_CHARS, 1);
const paidVoiceTracker = new AzureF0QuotaTracker(env.AZURE_PAID_TTS_MONTHLY_CHARS, 1);
export const areAzureVoicesUsedUp = (): boolean =>
  (isAzurePaid() ? paidVoiceTracker : azureVoiceTracker).isNearMonthlyLimit();

/** Reads English aloud with one of Azure's voices. */
export async function synthesizeWithAzureF0(
  params: {
    text: string;
    targetAccent: AccentTarget;
    speaker?: Speaker;
    speed?: number;
    timeoutMs?: number;
  },
  ask: AskForVoice = askOverKeptConnection,
): Promise<Buffer> {
  if (!isAzureF0Configured()) {
    throw new Error('Azure Speech F0 is not configured');
  }

  const locale = params.targetAccent === 'UK' ? 'en-GB' : 'en-US';
  const { hd, even } = castOf(params.targetAccent, params.speaker);
  const speed = Math.max(
    0.6,
    Math.min(1.6, Number.isFinite(params.speed) ? Number(params.speed) : 1.0),
  );
  const text = params.text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const signal = AbortSignal.timeout(params.timeoutMs ?? 12_000);

  let status = 0;
  for (const [name, pace] of speed < SLOW ? [even] : [hd, even]) {
    const rate = Math.round((speed * (1 + pace / 100) - 1) * 100);
    let isPaid = false;
    const answer = await throughAzure((door) => {
      ({ isPaid } = door);
      return ask(
        door.tts,
        {
          ...door.headers,
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': AZURE_VOICE_FORMAT,
          'User-Agent': 'TiloraAI/4.0',
        },
        `<speak version='1.0' xml:lang='${locale}'><voice name='${name}'><prosody rate='${rate < 0 ? '' : '+'}${rate}%'>${text}</prosody></voice></speak>`,
        signal,
      );
    });
    if (answer.status === 200 && answer.body.byteLength > 0) {
      (isPaid ? paidVoiceTracker : azureVoiceTracker).recordUsage(params.text.length);
      return answer.body;
    }
    status = answer.status;
    if (status !== 400) break; // 400: this region does not have the voice, but it has the other one
  }
  throw Object.assign(new Error(`Azure TTS HTTP ${status}`), { status });
}

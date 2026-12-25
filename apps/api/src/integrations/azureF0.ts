import { env } from '../config/env.js';
import type { AccentTarget } from '../domain/phonetics.js';
import { ruleOfSound, soundSymbol, type MeasuredSound } from '../domain/sounds.js';
import { castOf, type Speaker } from '../domain/voices.js';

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
    Scored<{ Words?: Array<Scored<{ Word: string; Phonemes?: Array<Scored<{ Phoneme?: string }>> }>> }>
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

const scoresOf = (item: Scored<object>): AzureScores => ({ ...item, ...item.PronunciationAssessment });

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
 * Tracks Azure F0 free-tier monthly quota (300 min = 18 000 sec/month)
 * and enforces automatic switchover to Gemini Native Audio at 85% (Section 8.2 #4).
 */
export class AzureF0QuotaTracker {
  private usedSeconds = 0;
  private month = '';

  constructor(
    private readonly monthlyLimitSec: number = env.AZURE_F0_MONTHLY_LIMIT_SEC,
    private readonly switchThreshold: number = env.AZURE_F0_SWITCH_THRESHOLD,
  ) {}

  public recordUsage(seconds: number): void {
    this.usedSeconds = this.getUsedSeconds() + Math.max(0, seconds);
  }

  /** Seconds used in the current month: Azure starts a new quota on the first day of each. */
  public getUsedSeconds(now: Date = new Date()): number {
    const month = now.toISOString().slice(0, 7);
    if (month !== this.month) {
      this.month = month;
      this.usedSeconds = 0;
    }
    return this.usedSeconds;
  }

  public getUsageRatio(): number {
    return this.getUsedSeconds() / this.monthlyLimitSec;
  }

  public isNearMonthlyLimit(): boolean {
    return this.getUsageRatio() >= this.switchThreshold;
  }
}

export const azureQuotaTracker = new AzureF0QuotaTracker();

export function isAzureF0Configured(): boolean {
  return Boolean(env.AZURE_SPEECH_KEY.trim() && env.AZURE_SPEECH_REGION.trim());
}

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
export const assessPronunciationWithAzureF0 = (
  params: Parameters<typeof assess>[0],
): ReturnType<typeof assess> => whenAzureIsFree(() => assess(params));

async function assess(params: {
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

  const url = `https://${env.AZURE_SPEECH_REGION}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${locale}&format=detailed`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 12_000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY,
        'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
        Accept: 'application/json',
        'Pronunciation-Assessment': paHeader,
      },
      body: new Uint8Array(params.wavBuffer),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const err = new Error(`Azure F0 HTTP ${response.status}: ${errText.slice(0, 200)}`) as Error & {
        status?: number;
      };
      err.status = response.status;
      throw err;
    }

    const answer = (await response.json()) as AzurePronunciationAnswer;
    azureQuotaTracker.recordUsage(answer.Duration ? answer.Duration / 10_000_000 : 15);
    return readAzurePronunciation(answer);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Synthesizes English speech via Azure Speech F0 TTS (500k chars/month free).
 */
export async function synthesizeWithAzureF0(params: {
  text: string;
  targetAccent: AccentTarget;
  speaker?: Speaker;
  speed?: number;
  timeoutMs?: number;
}): Promise<Buffer> {
  if (!isAzureF0Configured()) {
    throw new Error('Azure Speech F0 is not configured');
  }

  const locale = params.targetAccent === 'UK' ? 'en-GB' : 'en-US';
  const voice = castOf(params.targetAccent, params.speaker).azure;
  const safeSpeed = Math.max(
    0.6,
    Math.min(1.6, Number.isFinite(params.speed) ? Number(params.speed) : 1.0),
  );
  const ratePct = Math.round((safeSpeed - 1.0) * 100);
  const escapedText = params.text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

  const bodyText =
    ratePct !== 0
      ? `<prosody rate='${ratePct >= 0 ? `+${ratePct}` : `${ratePct}`}%'>${escapedText}</prosody>`
      : escapedText;
  const ssml = `<speak version='1.0' xml:lang='${locale}'><voice xml:lang='${locale}' name='${voice}'>${bodyText}</voice></speak>`;
  const url = `https://${env.AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 12_000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'riff-16khz-16bit-mono-pcm',
        'User-Agent': 'TiloraAI/4.0',
      },
      body: ssml,
    });

    if (!response.ok) {
      const err = new Error(`Azure TTS HTTP ${response.status}`) as Error & { status?: number };
      err.status = response.status;
      throw err;
    }

    const ab = await response.arrayBuffer();
    return Buffer.from(ab);
  } finally {
    clearTimeout(timer);
  }
}

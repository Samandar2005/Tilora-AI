import { env } from '../config/env.js';
import type { AccentTarget } from '../domain/phonetics.js';

export interface AzurePronunciationWord {
  Word: string;
  PronunciationAssessment?: {
    AccuracyScore?: number;
    ErrorType?: string;
  };
  Phonemes?: Array<{
    Phoneme: string;
    PronunciationAssessment?: {
      AccuracyScore?: number;
    };
  }>;
}

export interface AzurePronunciationResult {
  RecognitionStatus: string;
  DisplayText?: string;
  Duration?: number;
  NBest?: Array<{
    Display?: string;
    PronunciationAssessment?: {
      AccuracyScore?: number;
      FluencyScore?: number;
      CompletenessScore?: number;
      PronScore?: number;
    };
    Words?: AzurePronunciationWord[];
  }>;
}

/**
 * Tracks Azure F0 free-tier monthly quota (300 min = 18 000 sec/month)
 * and enforces automatic switchover to Gemini Native Audio at 85% (Section 8.2 #4).
 */
export class AzureF0QuotaTracker {
  private usedSecondsThisMonth = 0;

  constructor(
    private readonly monthlyLimitSec: number = env.AZURE_F0_MONTHLY_LIMIT_SEC,
    private readonly switchThreshold: number = env.AZURE_F0_SWITCH_THRESHOLD,
  ) {}

  public recordUsage(seconds: number): void {
    this.usedSecondsThisMonth += Math.max(0, seconds);
  }

  public getUsedSeconds(): number {
    return this.usedSecondsThisMonth;
  }

  public getUsageRatio(): number {
    return this.usedSecondsThisMonth / this.monthlyLimitSec;
  }

  public isNearMonthlyLimit(): boolean {
    return this.getUsageRatio() >= this.switchThreshold;
  }
}

export const azureQuotaTracker = new AzureF0QuotaTracker();

export function isAzureF0Configured(): boolean {
  return Boolean(env.AZURE_SPEECH_KEY.trim() && env.AZURE_SPEECH_REGION.trim());
}

/**
 * Assesses WAV (16kHz PCM) audio pronunciation via Azure Speech F0 REST API.
 * Never persists audio to disk; works strictly with in-memory Buffers.
 */
export async function assessPronunciationWithAzureF0(params: {
  wavBuffer: Buffer;
  referenceText: string;
  targetAccent: AccentTarget;
  timeoutMs?: number;
}): Promise<AzurePronunciationResult> {
  if (!isAzureF0Configured()) {
    throw new Error('Azure Speech F0 is not configured');
  }

  const locale = params.targetAccent === 'UK' ? 'en-GB' : 'en-US';
  const paConfig = {
    ReferenceText: params.referenceText,
    GradingSystem: 'HundredMark',
    Granularity: 'Phoneme',
    Dimension: 'Comprehensive',
    EnableMiscue: true,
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

    const result = (await response.json()) as AzurePronunciationResult;
    const durationSec = result.Duration ? result.Duration / 10_000_000 : 15;
    azureQuotaTracker.recordUsage(durationSec);
    return result;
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
  speed?: number;
  timeoutMs?: number;
}): Promise<Buffer> {
  if (!isAzureF0Configured()) {
    throw new Error('Azure Speech F0 is not configured');
  }

  const locale = params.targetAccent === 'UK' ? 'en-GB' : 'en-US';
  const voice = params.targetAccent === 'UK' ? 'en-GB-SoniaNeural' : 'en-US-JennyNeural';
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

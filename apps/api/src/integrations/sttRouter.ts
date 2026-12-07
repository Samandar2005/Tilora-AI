import { GoogleGenAI } from '@google/genai';
import { detectAudioContainer, transcodeToWavInRam } from '../audio/ramTranscoder.js';
import { env, getActiveGeminiKey } from '../config/env.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import { isAzureF0Configured } from './azureF0.js';
import { audioProviderCooldown } from './providerCooldown.js';
import { isFallbackEligibleError, ProviderNotConfiguredError, ProviderUnavailableError } from './zeroBudgetRouter.js';

export type SttProviderName =
  | 'deepgram-nova'
  | 'groq-whisper'
  | 'azure-f0'
  | 'gemini-transcribe';

export interface SttResult {
  provider: SttProviderName;
  transcript: string;
  latencyMs: number;
  sessionUuid: string;
}

async function transcribeWithDeepgram(
  audioBuffer: Buffer,
  mimeType: string,
  timeoutMs: number,
): Promise<string> {
  if (!env.DEEPGRAM_API_KEY.trim()) {
    throw new ProviderNotConfiguredError('deepgram-nova');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(
      'https://api.deepgram.com/v1/listen?model=nova-3&language=en&smart_format=true',
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Token ${env.DEEPGRAM_API_KEY}`,
          'Content-Type': mimeType,
        },
        body: new Uint8Array(audioBuffer),
      },
    );

    if (!res.ok) {
      throw new ProviderUnavailableError(`Deepgram HTTP ${res.status}`, { status: res.status });
    }

    const json = (await res.json()) as {
      results?: { channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> };
    };
    return json.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ?? '';
  } finally {
    clearTimeout(timer);
  }
}

async function transcribeWithGroqWhisper(
  audioBuffer: Buffer,
  mimeType: string,
  timeoutMs: number,
): Promise<string> {
  if (!env.GROQ_API_KEY.trim()) {
    throw new ProviderNotConfiguredError('groq-whisper');
  }

  const ext = mimeType.includes('wav') ? 'wav' : mimeType.includes('mp3') ? 'mp3' : 'webm';
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audioBuffer)], { type: mimeType }), `clip.${ext}`);
  form.append('model', env.GROQ_STT_MODEL);
  form.append('language', 'en');
  form.append('response_format', 'json');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${env.GROQ_API_KEY}`,
      },
      body: form,
    });

    if (!res.ok) {
      throw new ProviderUnavailableError(`Groq Whisper HTTP ${res.status}`, { status: res.status });
    }

    const json = (await res.json()) as { text?: string };
    return json.text?.trim() ?? '';
  } finally {
    clearTimeout(timer);
  }
}

async function transcribeWithAzureF0(
  audioBuffer: Buffer,
  mimeType: string,
  timeoutMs: number,
): Promise<string> {
  if (!isAzureF0Configured()) {
    throw new ProviderNotConfiguredError('azure-f0');
  }

  let wavBuf: Buffer;
  let shouldWipe = false;
  try {
    const transcoded = await transcodeToWavInRam(audioBuffer, mimeType);
    wavBuf = transcoded.wavBuffer;
    shouldWipe = transcoded.transcoded && wavBuf !== audioBuffer;
  } catch {
    throw new ProviderNotConfiguredError('azure-f0-transcode-unavailable');
  }

  const url = `https://${env.AZURE_SPEECH_REGION}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY,
        'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
      },
      body: new Uint8Array(wavBuf),
    });

    if (!res.ok) {
      throw new ProviderUnavailableError(`Azure STT HTTP ${res.status}`, { status: res.status });
    }

    const json = (await res.json()) as { DisplayText?: string };
    return json.DisplayText?.trim() ?? '';
  } finally {
    clearTimeout(timer);
    if (shouldWipe) {
      wavBuf.fill(0);
    }
  }
}

async function transcribeWithGemini(
  audioBuffer: Buffer,
  mimeType: string,
  timeoutMs: number,
): Promise<string> {
  const { key } = getActiveGeminiKey(env);
  if (!key) {
    throw new ProviderNotConfiguredError('gemini-transcribe');
  }

  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: { apiVersion: 'v1beta', timeout: Math.max(10_000, timeoutMs) },
  });

  const container = detectAudioContainer(audioBuffer, mimeType);
  const normalizedMime =
    container !== 'unknown' ? `audio/${container}` : mimeType.split(';')[0].trim();

  const response = await ai.models.generateContent({
    model: env.GEMINI_TRANSCRIBE_MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: 'Transcribe the exact spoken English words verbatim. Do not fix grammar or add commentary.',
          },
          {
            inlineData: {
              mimeType: normalizedMime,
              data: audioBuffer.toString('base64'),
            },
          },
        ],
      },
    ],
  });

  return response.text?.trim() ?? '';
}

/**
 * Speech-to-Text Fallback Chain (Section 3.2 & 3.4):
 * Deepgram Nova ($200 credit) -> Groq Whisper-v3-turbo (free) -> Azure Speech F0 -> Gemini Transcribe
 * All audio stays strictly in RAM (Buffer).
 */
export async function transcribeWithFallback(params: {
  audioBuffer: Buffer;
  mimeType: string;
  timeoutMs?: number;
  sessionUuid?: string;
}): Promise<SttResult> {
  const sessionUuid = params.sessionUuid ?? createAnonymousSessionUuid();
  const timeoutMs = params.timeoutMs ?? 15_000;
  const start = performance.now();

  const chain: Array<{ name: SttProviderName; fn: () => Promise<string> }> = [
    {
      name: 'deepgram-nova',
      fn: () => transcribeWithDeepgram(params.audioBuffer, params.mimeType, timeoutMs),
    },
    {
      name: 'groq-whisper',
      fn: () => transcribeWithGroqWhisper(params.audioBuffer, params.mimeType, timeoutMs),
    },
    {
      name: 'azure-f0',
      fn: () => transcribeWithAzureF0(params.audioBuffer, params.mimeType, timeoutMs),
    },
    {
      name: 'gemini-transcribe',
      fn: () => transcribeWithGemini(params.audioBuffer, params.mimeType, timeoutMs),
    },
  ];

  for (const provider of chain) {
    if (audioProviderCooldown.isCoolingDown(`stt:${provider.name}`)) {
      continue;
    }
    try {
      const transcript = await provider.fn();
      return {
        provider: provider.name,
        transcript,
        latencyMs: Math.round(performance.now() - start),
        sessionUuid,
      };
    } catch (err) {
      if (err instanceof ProviderNotConfiguredError) {
        continue;
      }
      const { eligible, code } = isFallbackEligibleError(err);
      if (eligible) {
        if (code === 401 || code === 403) {
          audioProviderCooldown.markCooldown(`stt:${provider.name}`, 5 * 60_000, `HTTP ${code}`);
        }
        console.warn(`[STTRouter] ${provider.name} band (${code}), zaxiraga o'tilmoqda...`);
        continue;
      }
      throw err;
    }
  }

  throw new Error('Hech qaysi STT provayder javob bermadi.');
}

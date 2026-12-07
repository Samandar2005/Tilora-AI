import { GoogleGenAI } from '@google/genai';
import { env, getActiveGeminiKey } from '../config/env.js';
import type { AccentTarget } from '../domain/phonetics.js';
import { isAzureF0Configured, synthesizeWithAzureF0 } from './azureF0.js';
import { audioProviderCooldown } from './providerCooldown.js';
import { buildR2AudioObjectKey, getCachedAudioFromR2, putCachedAudioToR2 } from './r2Cache.js';
import { isFallbackEligibleError, ProviderNotConfiguredError, ProviderUnavailableError } from './zeroBudgetRouter.js';

export type TtsProviderName =
  | 'r2-cache'
  | 'kokoro-82m'
  | 'azure-f0'
  | 'deepgram-aura'
  | 'gemini-tts';

export interface TtsResult {
  provider: TtsProviderName;
  audioBuffer: Buffer;
  mimeType: string;
  latencyMs: number;
}

async function synthesizeWithKokoro(
  text: string,
  targetAccent: AccentTarget,
  timeoutMs: number,
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (!env.KOKORO_TTS_URL.trim()) {
    throw new ProviderNotConfiguredError('kokoro-82m');
  }

  const voice = targetAccent === 'UK' ? 'bf_emma' : 'af_heart';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${env.KOKORO_TTS_URL.replace(/\/$/, '')}/v1/audio/speech`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'kokoro',
        input: text,
        voice,
        response_format: 'wav',
      }),
    });

    if (!res.ok) {
      throw new ProviderUnavailableError(`Kokoro TTS HTTP ${res.status}`, { status: res.status });
    }

    return { buffer: Buffer.from(await res.arrayBuffer()), mimeType: 'audio/wav' };
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeWithDeepgramAura(
  text: string,
  targetAccent: AccentTarget,
  timeoutMs: number,
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (!env.DEEPGRAM_API_KEY.trim()) {
    throw new ProviderNotConfiguredError('deepgram-aura');
  }

  const model = targetAccent === 'UK' ? 'aura-2-pandora-en' : 'aura-2-thalia-en';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(
      `https://api.deepgram.com/v1/speak?model=${model}&encoding=linear16&container=wav`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Token ${env.DEEPGRAM_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text }),
      },
    );

    if (!res.ok) {
      throw new ProviderUnavailableError(`Deepgram Aura HTTP ${res.status}`, { status: res.status });
    }

    return { buffer: Buffer.from(await res.arrayBuffer()), mimeType: 'audio/wav' };
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeWithGeminiTts(
  text: string,
  targetAccent: AccentTarget,
  timeoutMs: number,
): Promise<{ buffer: Buffer; mimeType: string }> {
  const { key } = getActiveGeminiKey(env);
  if (!key) {
    throw new ProviderNotConfiguredError('gemini-tts');
  }

  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: { apiVersion: 'v1beta', timeout: timeoutMs },
  });

  const accentStyle =
    targetAccent === 'UK'
      ? 'clear British RP English accent, natural pacing'
      : 'clear General American English accent, natural pacing';

  const interaction = await ai.interactions.create({
    model: env.GEMINI_TTS_MODEL,
    store: false,
    input: [
      {
        type: 'user_input',
        content: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style: accentStyle,
              },
            ],
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [{ voice: targetAccent === 'UK' ? 'Fenrir' : 'Kore' }],
    },
  });

  const data = interaction.output_audio?.data;
  if (!data) {
    throw new ProviderUnavailableError('Empty audio output from Gemini TTS', { status: 502 });
  }

  return {
    buffer: Buffer.from(data, 'base64'),
    mimeType: interaction.output_audio?.mime_type ?? 'audio/wav',
  };
}

/**
 * TTS Fallback Chain (Section 3.2 & 3.4):
 * Cloudflare R2 static cache ($0) -> Kokoro-82M (Oracle VPS) -> Azure F0 -> Deepgram Aura -> Gemini TTS
 */
export async function synthesizeWithFallback(params: {
  text: string;
  targetAccent?: AccentTarget;
  timeoutMs?: number;
  cacheStatic?: boolean;
}): Promise<TtsResult> {
  const targetAccent = params.targetAccent ?? 'US';
  const timeoutMs = params.timeoutMs ?? 20_000;
  const start = performance.now();
  const r2Key = params.cacheStatic
    ? buildR2AudioObjectKey({ text: params.text, targetAccent })
    : null;

  if (r2Key) {
    const cached = await getCachedAudioFromR2(r2Key);
    if (cached) {
      return {
        provider: 'r2-cache',
        audioBuffer: cached,
        mimeType: 'audio/wav',
        latencyMs: Math.round(performance.now() - start),
      };
    }
  }

  const chain: Array<{
    name: TtsProviderName;
    fn: () => Promise<{ buffer: Buffer; mimeType: string }>;
  }> = [
    {
      name: 'kokoro-82m',
      fn: () => synthesizeWithKokoro(params.text, targetAccent, timeoutMs),
    },
    {
      name: 'azure-f0',
      fn: async () => {
        if (!isAzureF0Configured()) {
          throw new ProviderNotConfiguredError('azure-f0');
        }
        return {
          buffer: await synthesizeWithAzureF0({
            text: params.text,
            targetAccent,
            timeoutMs,
          }),
          mimeType: 'audio/wav',
        };
      },
    },
    {
      name: 'deepgram-aura',
      fn: () => synthesizeWithDeepgramAura(params.text, targetAccent, timeoutMs),
    },
    {
      name: 'gemini-tts',
      fn: () => synthesizeWithGeminiTts(params.text, targetAccent, timeoutMs),
    },
  ];

  for (const provider of chain) {
    if (audioProviderCooldown.isCoolingDown(`tts:${provider.name}`)) {
      continue;
    }
    try {
      const { buffer, mimeType } = await provider.fn();
      if (r2Key) {
        void putCachedAudioToR2(r2Key, buffer, mimeType);
      }
      return {
        provider: provider.name,
        audioBuffer: buffer,
        mimeType,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      if (err instanceof ProviderNotConfiguredError) {
        continue;
      }
      const { eligible, code } = isFallbackEligibleError(err);
      if (eligible) {
        if (code === 401 || code === 403) {
          audioProviderCooldown.markCooldown(`tts:${provider.name}`, 5 * 60_000, `HTTP ${code}`);
        }
        console.warn(`[TTSRouter] ${provider.name} band (${code}), zaxiraga o'tilmoqda...`);
        continue;
      }
      throw err;
    }
  }

  throw new Error('TTS provayderlardan hech biri ishlamadi.');
}

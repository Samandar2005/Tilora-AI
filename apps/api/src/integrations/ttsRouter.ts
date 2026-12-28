import { GoogleGenAI } from '@google/genai';
import { env, getActiveGeminiKey } from '../config/env.js';
import { PARTNER_NAMES } from '../domain/partners.js';
import type { AccentTarget, UiLang } from '../domain/phonetics.js';
import { toLatin } from '../domain/uzbekScript.js';
import { castOf, DEFAULT_SPEAKER, type Speaker } from '../domain/voices.js';
import {
  AZURE_VOICE_MIME,
  azureVoiceTracker,
  isAzureF0Configured,
  synthesizeWithAzureF0,
} from './azureF0.js';
import { removePiiTokens, sanitizeTextForFreeAi } from '../security/piiFilter.js';
import { audioProviderCooldown } from './providerCooldown.js';
import { buildR2AudioObjectKey, getCachedAudioFromR2, putCachedAudioToR2 } from './r2Cache.js';
import {
  askedToWaitMs,
  isFallbackEligibleError,
  ProviderNotConfiguredError,
  ProviderUnavailableError,
  withDeadline,
} from './zeroBudgetRouter.js';

export type TtsProviderName =
  | 'r2-cache'
  | 'memory-cache'
  | 'kokoro-82m'
  | 'azure-f0'
  | 'deepgram-aura'
  | 'gemini-tts'
  | 'baseten-tts'
  | 'text-fallback'
  | 'browser-tts';

interface SpokenClip {
  buffer: Buffer;
  mimeType: string;
  /** Whose voice it is, when it is not that of the service itself. */
  voiceOf?: TtsProviderName;
}
interface KeptClip extends SpokenClip {
  speedApplied: boolean;
}
const ttsRamCache = new Map<string, KeptClip>();
const MAX_TTS_RAM_CACHE = 120;

/** The usual speaker is left out of the key, as in the files that are cached already. */
const ramCacheKey = (accent: AccentTarget, speaker: Speaker, speed: number, text: string) =>
  `${accent}:${speaker === DEFAULT_SPEAKER ? '' : `${speaker}:`}${speed.toFixed(2)}:${text}`;

function readRamTtsCache(key: string): KeptClip | undefined {
  return ttsRamCache.get(key);
}

function writeRamTtsCache(
  key: string,
  buffer: Buffer,
  mimeType: string,
  speedApplied = true,
  voiceOf?: TtsProviderName,
): void {
  if (ttsRamCache.size >= MAX_TTS_RAM_CACHE) {
    const oldestKey = ttsRamCache.keys().next().value;
    if (oldestKey) ttsRamCache.delete(oldestKey);
  }
  ttsRamCache.set(key, { buffer, mimeType, speedApplied, voiceOf });
}

export function clampTtsSpeed(rawSpeed?: number): number {
  if (typeof rawSpeed !== 'number' || !Number.isFinite(rawSpeed)) return 1.0;
  return Math.round(Math.max(0.6, Math.min(1.6, rawSpeed)) * 100) / 100;
}

/** Text as it may be sent to a speech provider and cached: names and contact details are left out. */
export function prepareSpeechText(text: string): string {
  // "Hi, I'm Emma" is said by a partner; the names of learners never reach a speech service
  const { sanitizedText } = sanitizeTextForFreeAi(text, undefined, PARTNER_NAMES);
  const speech = removePiiTokens(sanitizedText);
  if (/[\p{L}\p{N}]/u.test(speech)) return speech;
  throw Object.assign(new Error("Bu matnda ovozga aylantiriladigan so'z yo'q."), {
    statusCode: 422,
  });
}

export interface TtsResult {
  provider: TtsProviderName;
  /** The service whose voice it is, also when the clip was kept from before; if it is known. */
  voiceOf?: TtsProviderName;
  audioBuffer: Buffer;
  mimeType: string;
  speedApplied?: boolean;
  latencyMs: number;
}

export function resolveKokoroServiceUrl(): string {
  const configured = env.KOKORO_TTS_URL.trim();
  if (configured) return configured.replace(/\/$/, '');
  if (env.APP_ENV === 'development' && process.env.VITEST !== 'true') {
    return 'http://127.0.0.1:8001';
  }
  return '';
}

async function callKokoroServerSpeech(params: {
  text: string;
  voice: string;
  lang: string;
  speed?: number;
  /** The free voice that reads while the service has no weights for Kokoro, and its pace. */
  standIn?: [name: string, pace: number];
  /** Hertz higher or lower. */
  pitch?: number;
  timeoutMs: number;
}): Promise<{ buffer: Buffer; mimeType: string; engine: string }> {
  const baseUrl = resolveKokoroServiceUrl();
  if (!baseUrl) {
    throw new ProviderNotConfiguredError('kokoro-82m');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);

  try {
    const res = await fetch(`${baseUrl}/v1/audio/speech`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'kokoro',
        input: params.text,
        voice: params.voice,
        lang: params.lang,
        speed: clampTtsSpeed(params.speed),
        response_format: 'wav',
        edge_voice: params.standIn?.[0],
        edge_pace: params.standIn?.[1],
        pitch: params.pitch,
      }),
    });

    if (!res.ok) {
      throw new ProviderUnavailableError(`Kokoro TTS HTTP ${res.status}`, { status: res.status });
    }

    const ctype = res.headers.get('content-type')?.split(';')[0]?.trim() || 'audio/wav';
    const engine = res.headers.get('x-tts-engine') ?? '';
    return { buffer: Buffer.from(await res.arrayBuffer()), mimeType: ctype, engine };
  } catch (err) {
    if (err instanceof ProviderUnavailableError) throw err;
    throw new ProviderUnavailableError(
      err instanceof Error ? err.message : 'Kokoro local service unreachable',
      { code: 'ECONNREFUSED' },
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function synthesizeLocalizedViaKokoro(params: {
  text: string;
  uiLang: UiLang;
  voice?: 'woman' | 'man';
  /** Percent faster and hertz higher than the voice is by itself. */
  pace?: number;
  pitch?: number;
  timeoutMs?: number;
}): Promise<{ buffer: Buffer; mimeType: string; provider: string }> {
  const isRu = params.uiLang === 'ru';
  const res = await callKokoroServerSpeech({
    text: isRu ? params.text : toLatin(params.text),
    voice: isRu ? 'ru_svetlana' : params.voice === 'man' ? 'uz_sardor' : 'uz_madina',
    lang: isRu ? 'ru' : 'uz',
    speed: 1 + (params.pace ?? 0) / 100,
    pitch: params.pitch,
    timeoutMs: params.timeoutMs ?? 8_000,
  });
  return { ...res, provider: isRu ? 'edge-neural-ru' : 'edge-neural-uz' };
}

async function synthesizeWithKokoro(
  text: string,
  targetAccent: AccentTarget,
  speaker: Speaker,
  speed: number,
  timeoutMs: number,
): Promise<SpokenClip> {
  const { kokoro, even, edge } = castOf(targetAccent, speaker);
  const { engine, ...clip } = await callKokoroServerSpeech({
    text,
    voice: kokoro,
    lang: targetAccent === 'UK' ? 'en-gb' : 'en-us',
    speed,
    standIn: edge ? [edge, 0] : even,
    timeoutMs,
  });
  // The same person speaks for Azure, so it is no reason to stay away from there afterwards
  const isPersonOfAzure = engine.startsWith('edge') && !edge;
  return { ...clip, voiceOf: isPersonOfAzure ? 'azure-f0' : undefined };
}

async function synthesizeWithDeepgramAura(
  text: string,
  targetAccent: AccentTarget,
  speaker: Speaker,
  timeoutMs: number,
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (!env.DEEPGRAM_API_KEY.trim()) {
    throw new ProviderNotConfiguredError('deepgram-aura');
  }

  const model = castOf(targetAccent, speaker).deepgram;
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
      throw new ProviderUnavailableError(`Deepgram Aura HTTP ${res.status}`, {
        status: res.status,
      });
    }

    return { buffer: Buffer.from(await res.arrayBuffer()), mimeType: 'audio/wav' };
  } finally {
    clearTimeout(timer);
  }
}

export interface GeminiInteractionTtsResult {
  buffer: Buffer;
  mimeType: string;
  provider: string;
}

/**
 * Shared fail-fast Gemini 3.8 TTS caller (`attempts: 1`, `maxRetries: 0`) so an exhausted
 * daily/per-minute Free Tier model (e.g. `gemini-3.8-flash-lite-tts` 10 RPD) fails in
 * ~250ms and enters per-model cooldown rather than blocking 34s in SDK backoff retries.
 */
export async function synthesizeGeminiTtsAudio(params: {
  text: string;
  style: string;
  voice?: string;
  cacheKey: string;
  timeoutMs?: number;
  preferModels?: string[];
}): Promise<GeminiInteractionTtsResult> {
  const cached = readRamTtsCache(params.cacheKey);
  if (cached) {
    return { buffer: cached.buffer, mimeType: cached.mimeType, provider: 'memory-cache' };
  }

  const { key } = getActiveGeminiKey(env);
  if (!key) {
    throw new ProviderNotConfiguredError('gemini-tts');
  }

  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      apiVersion: 'v1beta',
      timeout: Math.max(10_000, params.timeoutMs ?? 12_000),
      retryOptions: { attempts: 1 },
    },
  });

  const candidates = Array.from(
    new Set(
      (
        params.preferModels ?? [
          'gemini-3.8-flash-tts',
          env.GEMINI_TTS_MODEL,
          'gemini-3.8-flash-lite-tts',
        ]
      ).filter(Boolean),
    ),
  );

  const activeModels = candidates.filter(
    (m) => !audioProviderCooldown.isCoolingDown(`tts:gemini-model:${m}`),
  );
  if (activeModels.length === 0) {
    throw new ProviderUnavailableError('All Gemini TTS models on cooldown', { status: 429 });
  }

  let lastErr: unknown;
  for (let i = 0; i < activeModels.length; i += 1) {
    const model = activeModels[i];
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          store: false,
          input: [
            {
              type: 'user_input',
              content: [
                {
                  type: 'text',
                  text: params.text,
                  annotations: [{ type: 'speech_metadata', style: params.style }],
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [{ voice: params.voice ?? 'Kore' }],
          },
        },
        { maxRetries: 0 },
      );

      const data = interaction.output_audio?.data;
      if (data) {
        const buffer = Buffer.from(data, 'base64');
        const mimeType = interaction.output_audio?.mime_type ?? 'audio/wav';
        writeRamTtsCache(params.cacheKey, buffer, mimeType);
        return { buffer, mimeType, provider: model };
      }
      lastErr = new ProviderUnavailableError(`Empty audio output from ${model}`, { status: 502 });
    } catch (err) {
      lastErr = err;
      const { code } = isFallbackEligibleError(err);
      if (code === 429 || code === 401 || code === 403) {
        audioProviderCooldown.markCooldown(
          `tts:gemini-model:${model}`,
          askedToWaitMs(err) ?? 15 * 60_000, // some limits are for a minute only
          `HTTP ${code}`,
        );
      }
      if (i === activeModels.length - 1) {
        throw err;
      }
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new ProviderUnavailableError('Gemini TTS models unavailable', { status: 429 });
}

/** The quicker one is also the one whose Uzbek was liked best. */
export const UZBEK_READERS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];
/** Whether nobody of them can read at the moment. */
export const areUzbekReadersResting = (): boolean =>
  UZBEK_READERS.every((model) => audioProviderCooldown.isCoolingDown(`tts:gemini-model:${model}`));
/** Whoever has not begun after this is left behind. */
const FIRST_PIECE_MS = 4_000;

export type StreamSpeech = (
  line: { text: string; style: string; voice: string },
  onSound: (pcm: Buffer) => void,
  signal?: AbortSignal,
) => Promise<void>;

/**
 * Reads a line aloud and gives its sound while it is still being made: 16-bit samples at 24 kHz.
 * Fails only when nothing was heard.
 */
export const streamGeminiTts: StreamSpeech = async ({ text, style, voice }, onSound, signal) => {
  const { key } = getActiveGeminiKey(env);
  if (!key) throw new ProviderNotConfiguredError('gemini-tts');
  const ai = new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: 'v1beta' } });
  let lastErr: unknown = new ProviderUnavailableError('All Gemini TTS models on cooldown', {
    status: 429,
  });
  for (const model of UZBEK_READERS) {
    const restKey = `tts:gemini-model:${model}`;
    if (audioProviderCooldown.isCoolingDown(restKey)) continue;
    let isHeard = false;
    let isLeft = false;
    const read = async (begun: () => void) => {
      const events = await ai.interactions.create(
        {
          model,
          store: false,
          stream: true,
          input: [
            {
              type: 'user_input',
              content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: { speech_config: [{ voice }] },
        },
        { maxRetries: 0 },
      );
      for await (const event of events) {
        if (isLeft || signal?.aborted) return; // leaving the loop closes the stream
        if (event.event_type !== 'step.delta' || event.delta.type !== 'audio') continue;
        if (!event.delta.data) continue;
        isHeard = true;
        begun();
        onSound(Buffer.from(event.delta.data, 'base64'));
      }
    };
    try {
      let whole: Promise<void> = Promise.resolve();
      const first = new Promise<void>((resolve, reject) => {
        whole = read(resolve);
        whole.then(resolve, reject);
      });
      await withDeadline(first, FIRST_PIECE_MS, model);
      await whole;
      if (isHeard || signal?.aborted) return;
      lastErr = new ProviderUnavailableError(`Empty audio output from ${model}`, { status: 502 });
    } catch (err) {
      isLeft = true;
      if (isHeard) return; // the beginning is not said twice
      lastErr = err;
      const { code } = isFallbackEligibleError(err);
      if (code === 429 || code === 401 || code === 403) {
        audioProviderCooldown.markCooldown(
          restKey,
          askedToWaitMs(err) ?? 15 * 60_000,
          `HTTP ${code}`,
        );
      }
    }
  }
  throw lastErr;
};

async function synthesizeWithGeminiTts(
  text: string,
  targetAccent: AccentTarget,
  speaker: Speaker,
  speed: number,
  timeoutMs: number,
  preferSecondaryModel = false,
): Promise<{ buffer: Buffer; mimeType: string }> {
  const safeSpeed = clampTtsSpeed(speed);
  const paceNote =
    safeSpeed < 0.9
      ? ', spoken slowly and clearly at 0.75x learner pace'
      : safeSpeed > 1.1
        ? ', spoken briskly'
        : ', natural pacing';
  const accentStyle =
    targetAccent === 'UK'
      ? `clear British RP English accent${paceNote}`
      : `clear General American English accent${paceNote}`;
  const preferModels = preferSecondaryModel
    ? ['gemini-3.8-flash-tts', env.GEMINI_TTS_MODEL, 'gemini-3.8-flash-lite-tts']
    : [env.GEMINI_TTS_MODEL, 'gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];

  const res = await synthesizeGeminiTtsAudio({
    text,
    style: accentStyle,
    voice: castOf(targetAccent, speaker).gemini,
    cacheKey: ramCacheKey(targetAccent, speaker, safeSpeed, text.trim()),
    timeoutMs,
    preferModels,
  });
  return { buffer: res.buffer, mimeType: res.mimeType };
}

async function synthesizeWithBasetenTts(
  text: string,
  targetAccent: AccentTarget,
  speaker: Speaker,
  speed: number,
  timeoutMs: number,
): Promise<{ buffer: Buffer; mimeType: string }> {
  const url = env.BASETEN_TTS_URL.trim();
  const key = env.BASETEN_API_KEY.trim();
  if (!url || !key) {
    throw new ProviderNotConfiguredError('baseten-tts');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'kokoro',
        input: text,
        voice: castOf(targetAccent, speaker).kokoro,
        speed: clampTtsSpeed(speed),
        response_format: 'wav',
      }),
    });
    if (!res.ok) {
      throw new ProviderUnavailableError(`Baseten TTS HTTP ${res.status}`, { status: res.status });
    }
    const ctype = res.headers.get('content-type')?.split(';')[0]?.trim() || 'audio/wav';
    return { buffer: Buffer.from(await res.arrayBuffer()), mimeType: ctype };
  } finally {
    clearTimeout(timer);
  }
}

interface SpeechService {
  name: TtsProviderName;
  /** What the service calls the voice. */
  voice: string;
  isReady: boolean;
  /** Its share of this month has been read. */
  isUsedUp?: boolean;
  appliesSpeed: boolean;
  /** Who takes longer than this is not going to answer; without it, what the caller allows. */
  patienceMs?: number;
  speak: (timeoutMs: number) => Promise<SpokenClip>;
}

/**
 * Reads English aloud (Section 3.2 & 3.4): RAM cache -> Cloudflare R2 cache -> Azure's HD voices, the
 * closest to real people -> our own voice service -> Deepgram Aura -> Gemini TTS -> Baseten.
 */
export async function synthesizeWithFallback(params: {
  text: string;
  targetAccent?: AccentTarget;
  speaker?: Speaker;
  speed?: number;
  timeoutMs?: number;
  /** Wall-clock limit for the whole chain, not for one provider. */
  totalBudgetMs?: number;
  cacheStatic?: boolean;
  preferSecondaryGemini?: boolean;
  /** The service to ask first, so that a voice stays the same during a talk. */
  preferred?: TtsProviderName;
}): Promise<TtsResult> {
  const targetAccent = params.targetAccent ?? 'US';
  const speaker = params.speaker ?? DEFAULT_SPEAKER;
  const text = prepareSpeechText(params.text);
  const safeSpeed = clampTtsSpeed(params.speed);
  const maxStepMs = params.timeoutMs ?? 20_000;
  const totalBudgetMs = params.totalBudgetMs ?? 30_000;
  const start = performance.now();
  const ramKey = ramCacheKey(targetAccent, speaker, safeSpeed, text);
  const cachedRam = readRamTtsCache(ramKey);
  if (cachedRam) {
    return {
      provider: 'memory-cache',
      voiceOf: cachedRam.voiceOf,
      audioBuffer: cachedRam.buffer,
      mimeType: cachedRam.mimeType,
      speedApplied: cachedRam.speedApplied,
      latencyMs: Math.round(performance.now() - start),
    };
  }

  const cast = castOf(targetAccent, speaker);
  const known: SpeechService[] = [
    {
      name: 'azure-f0',
      voice: cast.hd[0],
      isReady: isAzureF0Configured(),
      isUsedUp: azureVoiceTracker.isNearMonthlyLimit(),
      appliesSpeed: true,
      patienceMs: 4_000 + text.length * 20,
      speak: async (timeoutMs) => ({
        buffer: await synthesizeWithAzureF0({
          text,
          targetAccent,
          speaker,
          speed: safeSpeed,
          timeoutMs,
        }),
        mimeType: AZURE_VOICE_MIME,
      }),
    },
    {
      name: 'kokoro-82m',
      voice: cast.kokoro,
      isReady: Boolean(resolveKokoroServiceUrl()),
      appliesSpeed: true,
      speak: (timeoutMs) => synthesizeWithKokoro(text, targetAccent, speaker, safeSpeed, timeoutMs),
    },
    {
      name: 'deepgram-aura',
      voice: cast.deepgram,
      isReady: Boolean(env.DEEPGRAM_API_KEY.trim()),
      appliesSpeed: safeSpeed === 1.0,
      speak: (timeoutMs) => synthesizeWithDeepgramAura(text, targetAccent, speaker, timeoutMs),
    },
    {
      name: 'gemini-tts',
      voice: cast.gemini,
      isReady: Boolean(getActiveGeminiKey(env).key),
      appliesSpeed: true,
      speak: (timeoutMs) =>
        synthesizeWithGeminiTts(
          text,
          targetAccent,
          speaker,
          safeSpeed,
          timeoutMs,
          params.preferSecondaryGemini ?? false,
        ),
    },
    {
      name: 'baseten-tts',
      voice: cast.kokoro,
      isReady: Boolean(env.BASETEN_TTS_URL.trim() && env.BASETEN_API_KEY.trim()),
      appliesSpeed: true,
      speak: (timeoutMs) =>
        synthesizeWithBasetenTts(text, targetAccent, speaker, safeSpeed, timeoutMs),
    },
  ];
  const services = known.filter((service) => service.isReady);

  // Only the first service's voice is kept for good: whoever stands in for it is not heard for ever
  const [first] = services;
  const r2Key =
    params.cacheStatic && first
      ? buildR2AudioObjectKey({
          text,
          targetAccent,
          voice: safeSpeed === 1 ? first.voice : `${first.voice}-speed-${safeSpeed.toFixed(2)}`,
        })
      : null;
  if (r2Key) {
    const cached = await getCachedAudioFromR2(r2Key);
    if (cached) {
      writeRamTtsCache(ramKey, cached.buffer, cached.mimeType, true, first.name);
      return {
        provider: 'r2-cache',
        voiceOf: first.name,
        audioBuffer: cached.buffer,
        mimeType: cached.mimeType,
        speedApplied: true,
        latencyMs: Math.round(performance.now() - start),
      };
    }
  }

  let lastError: unknown;
  const usual = services.filter((service) => service.name === params.preferred);
  for (const service of new Set([...usual, ...services])) {
    const remainingMs = totalBudgetMs - (performance.now() - start);
    if (remainingMs <= 500) break;
    if (service.isUsedUp || audioProviderCooldown.isCoolingDown(`tts:${service.name}`)) {
      continue;
    }
    const waitMs = Math.min(remainingMs, service.patienceMs ?? remainingMs);
    try {
      const {
        buffer,
        mimeType,
        voiceOf = service.name,
      } = await withDeadline(service.speak(Math.min(maxStepMs, waitMs)), waitMs, service.name);
      audioProviderCooldown.clearTransientFailures(`tts:${service.name}`);
      writeRamTtsCache(ramKey, buffer, mimeType, service.appliesSpeed, voiceOf);
      if (r2Key && service === first && service.appliesSpeed) {
        void putCachedAudioToR2(r2Key, buffer, mimeType);
      }
      return {
        provider: service.name,
        voiceOf,
        audioBuffer: buffer,
        mimeType,
        speedApplied: service.appliesSpeed,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      if (err instanceof ProviderNotConfiguredError) {
        continue;
      }
      const { code } = isFallbackEligibleError(err);
      lastError = err;
      if (code === 401 || code === 403) {
        audioProviderCooldown.markCooldown(`tts:${service.name}`, 5 * 60_000, `HTTP ${code}`);
      } else if (typeof code !== 'number') {
        audioProviderCooldown.recordTransientFailure(`tts:${service.name}`, code);
      }
      console.warn(`[TTSRouter] ${service.name} band (${code}), zaxiraga o'tilmoqda...`);
    }
  }

  throw new Error('TTS provayderlardan hech biri ishlamadi.', { cause: lastError });
}

import { GoogleGenAI } from '@google/genai';
import { detectAudioContainer, transcodeToWavInRam } from '../audio/ramTranscoder.js';
import { env, getActiveGeminiKey } from '../config/env.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import { isAzureF0Configured, whenAzureIsFree } from './azureF0.js';
import { audioProviderCooldown, llmProviderCooldown } from './providerCooldown.js';
import {
  everyModelRests,
  firstAnswer,
  geminiRestKey,
  isFallbackEligibleError,
  ProviderNotConfiguredError,
  ProviderUnavailableError,
  restMs,
  withDeadline,
} from './zeroBudgetRouter.js';

export type SttProviderName =
  | 'gemini-listener'
  | 'deepgram-nova'
  | 'groq-whisper'
  | 'cloudflare-whisper'
  | 'azure-f0'
  | 'gemini-transcribe'
  | 'fireworks-whisper'
  | 'baseten-whisper';

/** What is spoken in a clip: the learner's English, or their own language when they ask for help. */
export type SpokenLanguage = 'en' | 'uz' | 'ru';

export interface SttResult {
  provider: SttProviderName;
  transcript: string;
  latencyMs: number;
  sessionUuid: string;
}

/** The clip was processed but holds no speech, so there is nothing to answer or grade. */
export class NoSpeechError extends Error {
  public readonly statusCode = 422;

  constructor() {
    super("Ovoz eshitilmadi. Mikrofonga yaqinroq gapirib, qayta urinib ko'ring.");
    this.name = 'NoSpeechError';
  }
}

async function transcribeWithDeepgram(
  audioBuffer: Buffer,
  mimeType: string,
  timeoutMs: number,
  language: SpokenLanguage,
): Promise<string> {
  if (!env.DEEPGRAM_API_KEY.trim()) {
    throw new ProviderNotConfiguredError('deepgram-nova');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(
      `https://api.deepgram.com/v1/listen?model=nova-3&language=${language}&smart_format=true`,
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
  language: SpokenLanguage,
): Promise<string> {
  if (!env.GROQ_API_KEY.trim()) {
    throw new ProviderNotConfiguredError('groq-whisper');
  }

  const ext = mimeType.includes('wav') ? 'wav' : mimeType.includes('mp3') ? 'mp3' : 'webm';
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audioBuffer)], { type: mimeType }), `clip.${ext}`);
  form.append('model', env.GROQ_STT_MODEL);
  form.append('language', language);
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

const AZURE_LOCALE: Record<SpokenLanguage, string> = { en: 'en-US', uz: 'uz-UZ', ru: 'ru-RU' };

async function transcribeWithAzureF0(
  audioBuffer: Buffer,
  mimeType: string,
  timeoutMs: number,
  language: SpokenLanguage,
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

  const url = `https://${env.AZURE_SPEECH_REGION}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${AZURE_LOCALE[language]}`;

  try {
    const res = await whenAzureIsFree(() =>
      fetch(url, {
        method: 'POST',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY,
          'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
        },
        body: new Uint8Array(wavBuf),
      }),
    );

    if (!res.ok) {
      throw new ProviderUnavailableError(`Azure STT HTTP ${res.status}`, { status: res.status });
    }

    const json = (await res.json()) as { DisplayText?: string };
    return json.DisplayText?.trim() ?? '';
  } finally {
    if (shouldWipe) {
      wavBuf.fill(0);
    }
  }
}

/** What the listening model is told. It writes [silence] where a transcriber would invent something. */
const LISTENER_ORDER: Record<SpokenLanguage, string> = {
  en: `Write down what is said in this recording. The speaker is from Uzbekistan and learns English, so the accent can be strong: "th" like s, z or t, "w" like v, long and short vowels mixed up. Write the English words they most likely said, in the order and grammar in which they were said: keep every mistake ("he have", "more cheaper", "I am agree", "buyed"), correct nothing and add nothing. Words that are clearly Uzbek or Russian stay as they are. Answer with the words only, as normal sentences with capital letters and punctuation. If nobody speaks, answer with [silence].`,
  uz: `Write down what is said in this recording. The speaker speaks Uzbek: write it word for word in Latin script. English or Russian words in it stay as they are. Do not translate, correct or add anything. Answer with the words only. If nobody speaks, answer with [silence].`,
  ru: `Write down what is said in this recording. The speaker speaks Russian: write it word for word. English or Uzbek words in it stay as they are. Do not translate, correct or add anything. Answer with the words only. If nobody speaks, answer with [silence].`,
};

/** Most clips are written down in one second. A long answer of an exam takes longer. */
const LONG_CLIP_BYTES = 1_000_000;

/**
 * A model that understands what it hears, and knows who speaks. With a very strong Uzbek accent it got
 * 28% of the words wrong where Whisper got 59% and Azure 69%, and with a lighter one next to none
 * (measured on 2026-12-26). It keeps the learner's mistakes, which the corrections are about.
 */
async function listenWithGemini(
  audioBuffer: Buffer,
  mimeType: string,
  timeoutMs: number,
  language: SpokenLanguage,
): Promise<string> {
  const { key } = getActiveGeminiKey(env);
  if (!key) throw new ProviderNotConfiguredError('gemini-listener');

  const models = [...new Set([env.GEMINI_FLASH_LITE_MODEL, env.GEMINI_SPARE_MODEL])].filter(Boolean);
  const awake = models.filter((model) => !llmProviderCooldown.isCoolingDown(geminiRestKey(model)));
  const allRest = () => everyModelRests(llmProviderCooldown, 'Gemini', models.map(geminiRestKey));
  if (awake.length === 0) throw allRest() ?? new ProviderNotConfiguredError('gemini-listener');

  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      apiVersion: 'v1beta',
      timeout: Math.max(10_000, timeoutMs), // Google refuses less
      retryOptions: { attempts: 1 },
    },
  });
  const container = detectAudioContainer(audioBuffer, mimeType);
  const clip = {
    type: 'audio' as const,
    data: audioBuffer.toString('base64'),
    mime_type: (container !== 'unknown'
      ? `audio/${container}`
      : mimeType.split(';')[0].trim()) as 'audio/wav',
  };
  const listen = async (model: string): Promise<string> => {
    try {
      const { output_text } = await ai.interactions.create(
        {
          model,
          store: false, // Privacy rule (Section 6.2)
          input: [{ type: 'text', text: LISTENER_ORDER[language] }, clip],
          generation_config: { temperature: 0 },
        },
        { maxRetries: 0 },
      );
      if (!output_text?.trim()) throw new ProviderUnavailableError(`${model} said nothing`, { status: 502 });
      return output_text
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^"(.*)"$/, '$1');
    } catch (err) {
      const { code, category = 'rpm_burst' } = isFallbackEligibleError(err);
      if (code !== 400 && code !== 413) {
        llmProviderCooldown.markCooldown(
          geminiRestKey(model),
          restMs(err, category),
          `HTTP ${code}`,
          Date.now(),
          category,
        );
      }
      throw err;
    }
  };
  const isLong = audioBuffer.byteLength > LONG_CLIP_BYTES;
  return withDeadline(
    firstAnswer(
      awake.map((model) => () => listen(model)),
      isLong ? 5_000 : 2_000,
    ),
    Math.min(timeoutMs, isLong ? 14_000 : 7_000),
    'gemini-listener',
  ).catch((err: unknown) => {
    throw allRest() ?? err;
  });
}

const GEMINI_ORDER: Record<SpokenLanguage, string> = {
  en: 'Transcribe the exact spoken English words verbatim. Do not fix grammar or add commentary.',
  uz: 'Transcribe the spoken Uzbek verbatim in Latin script. English or Russian words in it stay as they are. Do not translate or add commentary.',
  ru: 'Transcribe the spoken Russian verbatim. English or Uzbek words in it stay as they are. Do not translate or add commentary.',
};
/** Without it a strong accent is taken for another language, and written down in its letters. */
const GEMINI_LANGUAGE: Record<SpokenLanguage, string> = { en: 'en-US', uz: 'uz-UZ', ru: 'ru-RU' };

async function transcribeWithGemini(
  audioBuffer: Buffer,
  mimeType: string,
  timeoutMs: number,
  language: SpokenLanguage,
): Promise<string> {
  const { key } = getActiveGeminiKey(env);
  if (!key) {
    throw new ProviderNotConfiguredError('gemini-transcribe');
  }

  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      apiVersion: 'v1beta',
      timeout: Math.max(10_000, timeoutMs),
      retryOptions: { attempts: 1 },
    },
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
          { text: GEMINI_ORDER[language] },
          {
            inlineData: {
              mimeType: normalizedMime,
              data: audioBuffer.toString('base64'),
            },
          },
        ],
      },
    ],
    config: { audioTranscriptionConfig: { languageCodes: [GEMINI_LANGUAGE[language]] } },
  });

  return response.text?.trim() ?? '';
}

async function transcribeWithCloudflareWhisper(
  audioBuffer: Buffer,
  timeoutMs: number,
  language: SpokenLanguage,
): Promise<string> {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID.trim();
  const token = env.CLOUDFLARE_AI_TOKEN.trim();
  if (!accountId || !token) {
    throw new ProviderNotConfiguredError('cloudflare-whisper');
  }
  if (
    llmProviderCooldown.isDailyBudgetExceeded('cloudflare-workers-ai', {
      maxDailyNeurons: env.CLOUDFLARE_DAILY_NEURON_LIMIT,
    })
  ) {
    throw new ProviderUnavailableError('Cloudflare daily neuron budget reached', { status: 429 });
  }

  const model = env.CLOUDFLARE_AI_STT_MODEL.trim();
  const isTurbo = model.includes('v3-turbo');
  const bodyPayload = isTurbo
    ? JSON.stringify({
        audio: audioBuffer.toString('base64'),
        task: 'transcribe',
        language,
      })
    : JSON.stringify({
        audio: Array.from(audioBuffer),
      });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: bodyPayload,
      },
    );

    if (!res.ok) {
      throw new ProviderUnavailableError(`Cloudflare STT HTTP ${res.status}`, {
        status: res.status,
      });
    }

    const json = (await res.json()) as { result?: { text?: string } };
    llmProviderCooldown.recordUsage('cloudflare-workers-ai', {
      success: true,
      estimatedNeurons: 25,
    });
    return json.result?.text?.trim() ?? '';
  } finally {
    clearTimeout(timer);
  }
}

async function transcribeWithOpenAiWhisperEndpoint(opts: {
  providerName: SttProviderName;
  endpoint: string;
  apiKey: string;
  model: string;
  audioBuffer: Buffer;
  mimeType: string;
  timeoutMs: number;
  language: SpokenLanguage;
}): Promise<string> {
  if (!opts.apiKey) {
    throw new ProviderNotConfiguredError(opts.providerName);
  }

  const ext = opts.mimeType.includes('wav')
    ? 'wav'
    : opts.mimeType.includes('mp3')
      ? 'mp3'
      : 'webm';
  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(opts.audioBuffer)], { type: opts.mimeType }),
    `clip.${ext}`,
  );
  form.append('model', opts.model);
  form.append('language', opts.language);
  form.append('response_format', 'json');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);

  try {
    const res = await fetch(opts.endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
      },
      body: form,
    });

    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      throw new ProviderUnavailableError(`${opts.providerName} HTTP ${res.status}`, {
        status: res.status,
        responseBody: bodyText.slice(0, 300),
      });
    }

    const json = (await res.json()) as { text?: string };
    return json.text?.trim() ?? '';
  } finally {
    clearTimeout(timer);
  }
}

/** Azure is kept for last but one: its free hours also rate the pronunciation, which nobody else can. */
export const UZBEK_ORDER: readonly SttProviderName[] = [
  'gemini-transcribe',
  'gemini-listener',
  'azure-f0',
  'deepgram-nova',
];

/**
 * Speech-to-Text Fallback Chain, the best with an Uzbek accent first:
 * Gemini as a listener -> Gemini Transcribe -> Deepgram Nova -> Groq Whisper-v3-turbo -> Cloudflare
 * Whisper -> Azure Speech F0 -> Fireworks Whisper ($1 buffer) -> Baseten Whisper ($30 buffer)
 * All audio stays strictly in RAM (Buffer).
 *
 * Uzbek has an order of its own: three services take it officially, and Whisper is left out. It
 * writes something for every clip, but in Uzbek almost none of it is what was said, and wrong words
 * would be turned into a wrong English sentence. No answer is better: the learner can type.
 */
export async function transcribeWithFallback(params: {
  audioBuffer: Buffer;
  mimeType: string;
  language?: SpokenLanguage;
  /** Asks only these services, in this order. */
  order?: readonly SttProviderName[];
  timeoutMs?: number;
  /** Wall-clock limit for the whole chain, not for one provider. */
  totalBudgetMs?: number;
  sessionUuid?: string;
}): Promise<SttResult> {
  const sessionUuid = params.sessionUuid ?? createAnonymousSessionUuid();
  const maxStepMs = params.timeoutMs ?? 15_000;
  const totalBudgetMs = params.totalBudgetMs ?? 30_000;
  const start = performance.now();
  const { language = 'en' } = params;

  const services: Array<{ name: SttProviderName; fn: (timeoutMs: number) => Promise<string> }> = [
    {
      name: 'gemini-listener',
      fn: (timeoutMs) => listenWithGemini(params.audioBuffer, params.mimeType, timeoutMs, language),
    },
    {
      name: 'gemini-transcribe',
      fn: (timeoutMs) => transcribeWithGemini(params.audioBuffer, params.mimeType, timeoutMs, language),
    },
    {
      name: 'deepgram-nova',
      fn: (timeoutMs) => transcribeWithDeepgram(params.audioBuffer, params.mimeType, timeoutMs, language),
    },
    {
      name: 'groq-whisper',
      fn: (timeoutMs) => transcribeWithGroqWhisper(params.audioBuffer, params.mimeType, timeoutMs, language),
    },
    {
      name: 'cloudflare-whisper',
      fn: (timeoutMs) => transcribeWithCloudflareWhisper(params.audioBuffer, timeoutMs, language),
    },
    {
      name: 'azure-f0',
      fn: (timeoutMs) => transcribeWithAzureF0(params.audioBuffer, params.mimeType, timeoutMs, language),
    },
    {
      name: 'fireworks-whisper',
      fn: (timeoutMs) =>
        transcribeWithOpenAiWhisperEndpoint({
          providerName: 'fireworks-whisper',
          endpoint: 'https://api.fireworks.ai/inference/v1/audio/transcriptions',
          apiKey: env.FIREWORKS_API_KEY.trim(),
          model: env.FIREWORKS_STT_MODEL,
          audioBuffer: params.audioBuffer,
          mimeType: params.mimeType,
          timeoutMs,
          language,
        }),
    },
    {
      name: 'baseten-whisper',
      fn: (timeoutMs) =>
        transcribeWithOpenAiWhisperEndpoint({
          providerName: 'baseten-whisper',
          endpoint: env.BASETEN_STT_URL.trim(),
          apiKey: env.BASETEN_API_KEY.trim(),
          model: 'whisper-large-v3',
          audioBuffer: params.audioBuffer,
          mimeType: params.mimeType,
          timeoutMs,
          language,
        }),
    },
  ];

  const order = params.order ?? (language === 'uz' ? UZBEK_ORDER : null);
  const chain = order
    ? order.flatMap((name) => services.filter((service) => service.name === name))
    : services;

  let lastError: unknown;
  for (const provider of chain) {
    const remainingMs = totalBudgetMs - (performance.now() - start);
    if (remainingMs <= 500) break;
    if (provider.name === 'baseten-whisper' && !env.BASETEN_STT_URL.trim()) {
      continue;
    }
    if (audioProviderCooldown.isCoolingDown(`stt:${provider.name}`)) {
      continue;
    }
    try {
      const transcript = await withDeadline(
        provider.fn(Math.min(maxStepMs, remainingMs)),
        remainingMs,
        provider.name,
      );
      audioProviderCooldown.clearTransientFailures(`stt:${provider.name}`);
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
      const { code, category, shouldCooldown } = isFallbackEligibleError(err);
      lastError = err;
      if (shouldCooldown && category) {
        audioProviderCooldown.markCooldown(
          `stt:${provider.name}`,
          restMs(err, category),
          `HTTP ${code}`,
          Date.now(),
          category,
        );
      } else if (typeof code !== 'number') {
        audioProviderCooldown.recordTransientFailure(`stt:${provider.name}`, code);
      }
      console.warn(`[STTRouter] ${provider.name} band (${code}), zaxiraga o'tilmoqda...`);
    }
  }

  throw new Error('Hech qaysi STT provayder javob bermadi.', { cause: lastError });
}

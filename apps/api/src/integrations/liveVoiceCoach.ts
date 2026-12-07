import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { detectAudioContainer } from '../audio/ramTranscoder.js';
import { env, getActiveGeminiKey } from '../config/env.js';
import { getRuleById, type AccentTarget, type UiLang } from '../domain/phonetics.js';
import {
  buildCalibratedLiveVoiceCoachPrompt,
  type LiveCoachTurnMessage,
} from '../domain/uzbekAccentCalibration.js';
import { createAnonymousSessionUuid, sanitizeTextForFreeAi } from '../security/piiFilter.js';
import { isAzureF0Configured } from './azureF0.js';
import { scoreToColor } from './accentAnalyzer.js';
import { synthesizeWithFallback } from './ttsRouter.js';
import { isFallbackEligibleError } from './zeroBudgetRouter.js';

const UzRuleIdSchema = z.preprocess((val) => {
  if (val === null || val === undefined || val === '' || val === 0 || val === '0' || val === 'correct') {
    return null;
  }
  const n = Number(val);
  return Number.isInteger(n) && n >= 1 && n <= 12 ? n : null;
}, z.number().int().min(1).max(12).nullable());

export const LiveVoiceAnalysisSchema = z.object({
  heard_transcript: z.string(),
  intended_english: z.string(),
  better_native_variant: z.string().optional().default(''),
  upgrade_reason_uz: z.string().optional().default(''),
  intelligibility_pct: z.number().min(0).max(100),
  accent_influence: z.string(),
  estimated_cefr: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']).catch('B1'),
  words: z.array(
    z.object({
      word: z.string(),
      score: z.number().min(0).max(100),
      color: z.enum(['green', 'yellow', 'red']),
      uz_rule_id: UzRuleIdSchema.optional().default(null),
      tip_localized: z.string().optional().default(''),
    }),
  ),
  turn_status: z
    .enum(['needs_repair', 'fixed_and_continue', 'continue_chat'])
    .optional()
    .default('continue_chat'),
  retry_target: z.string().optional().default(''),
  ai_partner_reply: z.string().optional().default(''),
  next_reply_ideas: z
    .array(
      z.object({
        label_localized: z.string(),
        english: z.string(),
        level: z.string().optional().default('B1'),
      }),
    )
    .optional()
    .default([]),
  spoken_feedback_localized: z.string(),
  native_demo_phrase: z.string(),
  followup_question_en: z.string().optional().default(''),
});

export type LiveVoiceAnalysis = z.infer<typeof LiveVoiceAnalysisSchema>;

export interface DualVoiceTurnResult {
  analysis: LiveVoiceAnalysis;
  uzbekFeedbackAudioBase64: string;
  uzbekFeedbackMimeType: string;
  englishDemoAudioBase64: string;
  englishDemoMimeType: string;
  providers: {
    analyzer: string;
    feedbackTts: string;
    englishDemoTts: string;
  };
  sessionUuid: string;
  latencyMs: number;
}

const LIVE_COACH_SCHEMA = {
  type: 'object',
  properties: {
    heard_transcript: { type: 'string' },
    intended_english: { type: 'string' },
    better_native_variant: { type: 'string' },
    upgrade_reason_uz: { type: 'string' },
    intelligibility_pct: { type: 'number' },
    accent_influence: { type: 'string', enum: ['Past', "O'rta", 'Kuchli'] },
    estimated_cefr: { type: 'string', enum: ['A2', 'B1', 'B2', 'C1'] },
    words: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          word: { type: 'string' },
          score: { type: 'number' },
          color: { type: 'string', enum: ['green', 'yellow', 'red'] },
          uz_rule_id: { type: 'integer' },
          tip_localized: { type: 'string' },
        },
        required: ['word', 'score', 'color', 'uz_rule_id', 'tip_localized'],
      },
    },
    turn_status: {
      type: 'string',
      enum: ['needs_repair', 'fixed_and_continue', 'continue_chat'],
    },
    retry_target: { type: 'string' },
    ai_partner_reply: { type: 'string' },
    next_reply_ideas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label_localized: { type: 'string' },
          english: { type: 'string' },
          level: { type: 'string' },
        },
        required: ['label_localized', 'english', 'level'],
      },
    },
    spoken_feedback_localized: { type: 'string' },
    native_demo_phrase: { type: 'string' },
    followup_question_en: { type: 'string' },
  },
  required: [
    'heard_transcript',
    'intended_english',
    'better_native_variant',
    'upgrade_reason_uz',
    'intelligibility_pct',
    'accent_influence',
    'estimated_cefr',
    'words',
    'turn_status',
    'retry_target',
    'ai_partner_reply',
    'next_reply_ideas',
    'spoken_feedback_localized',
    'native_demo_phrase',
  ],
};

function parseJsonClean(raw: string): unknown {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned);
  return Array.isArray(parsed) && parsed.length === 1 ? parsed[0] : parsed;
}

const uzbekTtsRamCache = new Map<string, { buffer: Buffer; mimeType: string; provider: string }>();

/**
 * Synthesizes Northern Uzbek / Russian / English spoken coaching feedback
 * using Gemini 3.8 TTS (falls back cleanly from flash-lite-tts -> flash-tts on 429).
 */
export async function synthesizeLocalizedCoachVoice(params: {
  text: string;
  uiLang: UiLang;
  timeoutMs?: number;
}): Promise<{ buffer: Buffer; mimeType: string; provider: string }> {
  if (params.uiLang === 'en') {
    const res = await synthesizeWithFallback({
      text: params.text,
      targetAccent: 'US',
      timeoutMs: params.timeoutMs,
    });
    return { buffer: res.audioBuffer, mimeType: res.mimeType, provider: res.provider };
  }

  const cacheKey = `${params.uiLang}:${params.text.trim()}`;
  const hit = uzbekTtsRamCache.get(cacheKey);
  if (hit) {
    return { ...hit, provider: 'memory-cache' };
  }

  const { key } = getActiveGeminiKey(env);
  if (!key) {
    throw new Error('Gemini API key missing for Uzbek TTS');
  }

  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: { apiVersion: 'v1beta', timeout: params.timeoutMs ?? 20_000 },
  });

  const style =
    params.uiLang === 'ru'
      ? 'warm, clear Russian English pronunciation teacher'
      : 'warm, clear Northern Uzbek English teacher speaking natural Uzbek';

  const models = Array.from(
    new Set([env.GEMINI_TTS_MODEL, 'gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'].filter(Boolean)),
  );

  let lastErr: unknown;
  for (let i = 0; i < models.length; i += 1) {
    const model = models[i];
    try {
      const interaction = await ai.interactions.create({
        model,
        store: false,
        input: [
          {
            type: 'user_input',
            content: [
              {
                type: 'text',
                text: params.text,
                annotations: [{ type: 'speech_metadata', style }],
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ voice: 'Kore' }],
        },
      });

      const data = interaction.output_audio?.data;
      if (data) {
        const result = {
          buffer: Buffer.from(data, 'base64'),
          mimeType: interaction.output_audio?.mime_type ?? 'audio/wav',
          provider: model,
        };
        if (uzbekTtsRamCache.size >= 80) {
          const oldest = uzbekTtsRamCache.keys().next().value;
          if (oldest) uzbekTtsRamCache.delete(oldest);
        }
        uzbekTtsRamCache.set(cacheKey, result);
        return result;
      }
      lastErr = new Error(`Empty audio returned from ${model}`);
    } catch (err) {
      lastErr = err;
      const { eligible } = isFallbackEligibleError(err);
      if (!eligible || i === models.length - 1) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Uzbek TTS unavailable');
}

/**
 * Variant B Hybrid Real-Time Dual-Voice Coach Pipeline:
 * 1. Analyzes raw English audio using Calibrated Uzbek L1 Acoustic Prompt (#5)
 * 2. Synthesizes spoken Uzbek feedback + crisp native US/UK English pronunciation demo in parallel
 */
export async function runDualVoiceCoachTurn(params: {
  audioBuffer: Buffer;
  mimeType: string;
  expectedText?: string;
  conversationContext?: string;
  repairTarget?: string;
  history?: LiveCoachTurnMessage[];
  targetAccent: AccentTarget;
  uiLang: UiLang;
  sessionUuid?: string;
  analyzeAudioFn?: (input: {
    promptText: string;
    audioBuffer: Buffer;
    normalizedMime: string;
  }) => Promise<LiveVoiceAnalysis>;
  synthesizeFeedbackFn?: typeof synthesizeLocalizedCoachVoice;
  synthesizeEnglishFn?: typeof synthesizeWithFallback;
}): Promise<DualVoiceTurnResult> {
  const start = performance.now();
  const sessionUuid = params.sessionUuid ?? createAnonymousSessionUuid();

  const sanitizedExpected = params.expectedText
    ? sanitizeTextForFreeAi(params.expectedText, sessionUuid).sanitizedText
    : undefined;
  const sanitizedContext = params.conversationContext
    ? sanitizeTextForFreeAi(params.conversationContext, sessionUuid).sanitizedText
    : undefined;
  const sanitizedRepair = params.repairTarget
    ? sanitizeTextForFreeAi(params.repairTarget, sessionUuid).sanitizedText
    : undefined;
  const sanitizedHistory = (params.history ?? []).slice(-6).map((item) => ({
    role: item.role,
    text: sanitizeTextForFreeAi(item.text, sessionUuid).sanitizedText,
  }));

  const promptText = buildCalibratedLiveVoiceCoachPrompt({
    expectedText: sanitizedExpected,
    conversationContext: sanitizedContext,
    repairTarget: sanitizedRepair,
    history: sanitizedHistory,
    targetAccent: params.targetAccent,
    uiLang: params.uiLang,
  });

  const container = detectAudioContainer(params.audioBuffer, params.mimeType);
  const normalizedMime = (
    container !== 'unknown' ? `audio/${container}` : params.mimeType.split(';')[0].trim()
  ) as 'audio/wav' | 'audio/mp3' | 'audio/webm' | 'audio/ogg' | 'audio/mp4';

  let parsed: LiveVoiceAnalysis;
  if (params.analyzeAudioFn) {
    parsed = LiveVoiceAnalysisSchema.parse(
      await params.analyzeAudioFn({
        promptText,
        audioBuffer: params.audioBuffer,
        normalizedMime,
      }),
    );
  } else {
    const { key } = getActiveGeminiKey(env);
    if (!key) {
      throw new Error('Active Gemini API key is missing');
    }

    const ai = new GoogleGenAI({
      apiKey: key,
      httpOptions: { apiVersion: 'v1beta', timeout: 25_000 },
    });

    const interaction = await ai.interactions.create({
      model: env.GEMINI_FLASH_MODEL,
      store: false,
      input: [
        { type: 'text', text: promptText },
        {
          type: 'audio',
          data: params.audioBuffer.toString('base64'),
          mime_type: normalizedMime,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: LIVE_COACH_SCHEMA,
      },
      generation_config: {
        temperature: 0.2,
      },
    });

    const rawText = interaction.output_text;
    if (!rawText) {
      throw new Error('Live Voice Coach analyzer returned empty output');
    }

    parsed = LiveVoiceAnalysisSchema.parse(parseJsonClean(rawText));
  }
  const normalizedWords = parsed.words.map((w) => {
    const rule = w.uz_rule_id ? getRuleById(w.uz_rule_id) : undefined;
    return {
      ...w,
      color: scoreToColor(w.score),
      tip_localized: w.tip_localized || (rule ? rule.tip[params.uiLang] : ''),
    };
  });

  const analysis: LiveVoiceAnalysis = {
    ...parsed,
    better_native_variant: parsed.better_native_variant || parsed.intended_english,
    ai_partner_reply:
      parsed.ai_partner_reply || parsed.followup_question_en || parsed.native_demo_phrase,
    retry_target: parsed.turn_status === 'needs_repair' ? parsed.retry_target : '',
    words: normalizedWords,
  };

  const feedbackTtsFn = params.synthesizeFeedbackFn ?? synthesizeLocalizedCoachVoice;
  const englishTtsFn = params.synthesizeEnglishFn ?? synthesizeWithFallback;

  const englishSpeechText =
    analysis.turn_status === 'needs_repair'
      ? analysis.native_demo_phrase || analysis.retry_target || analysis.intended_english
      : analysis.ai_partner_reply || analysis.native_demo_phrase || analysis.intended_english;

  const hasSeparateEnglishTts = Boolean(env.KOKORO_TTS_URL.trim()) || isAzureF0Configured();

  const runUzbekTtsSafe = async (): Promise<{ buffer: Buffer; mimeType: string; provider: string }> => {
    try {
      return await feedbackTtsFn({
        text: analysis.spoken_feedback_localized,
        uiLang: params.uiLang,
      });
    } catch (err) {
      console.warn('[LiveVoiceCoach] Uzbek TTS band/xato, matn rejimida davom etiladi:', err instanceof Error ? err.message : err);
      return { buffer: Buffer.alloc(0), mimeType: 'audio/wav', provider: 'text-fallback' };
    }
  };

  const runEnglishTtsSafe = async () => {
    try {
      return await englishTtsFn({
        text: englishSpeechText,
        targetAccent: params.targetAccent,
        preferSecondaryGemini: !hasSeparateEnglishTts,
      });
    } catch (err) {
      console.warn('[LiveVoiceCoach] English TTS band/xato, brauzer ovoziga o‘tilmoqda:', err instanceof Error ? err.message : err);
      return {
        audioBuffer: Buffer.alloc(0),
        mimeType: 'audio/wav',
        provider: 'browser-tts' as const,
      };
    }
  };

  // Run in parallel only when a separate English TTS engine (Kokoro/Azure) is active;
  // otherwise run sequentially across primary + secondary Gemini TTS models to prevent free-tier 429 spikes.
  let uzFeedbackAudio: { buffer: Buffer; mimeType: string; provider: string };
  let enDemoAudio: { audioBuffer: Buffer; mimeType: string; provider: string };

  if (hasSeparateEnglishTts) {
    [uzFeedbackAudio, enDemoAudio] = await Promise.all([runUzbekTtsSafe(), runEnglishTtsSafe()]);
  } else {
    uzFeedbackAudio = await runUzbekTtsSafe();
    enDemoAudio = await runEnglishTtsSafe();
  }

  return {
    analysis,
    uzbekFeedbackAudioBase64: uzFeedbackAudio.buffer.toString('base64'),
    uzbekFeedbackMimeType: uzFeedbackAudio.mimeType,
    englishDemoAudioBase64: enDemoAudio.audioBuffer.toString('base64'),
    englishDemoMimeType: enDemoAudio.mimeType,
    providers: {
      analyzer: env.GEMINI_FLASH_MODEL,
      feedbackTts: uzFeedbackAudio.provider,
      englishDemoTts: enDemoAudio.provider,
    },
    sessionUuid,
    latencyMs: Math.round(performance.now() - start),
  };
}

import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  detectAudioContainer,
  transcodeToWavInRam,
  type RamTranscodeOptions,
} from '../audio/ramTranscoder.js';
import { env, getActiveGeminiKey } from '../config/env.js';
import { getRuleById, type AccentTarget, type UiLang } from '../domain/phonetics.js';
import {
  buildGeminiNativeAudioAccentPrompt,
  buildPhoneticCoachPrompt,
} from '../prompts/tiloraPrompts.js';
import {
  createAnonymousSessionUuid,
  restorePii,
  sanitizeTextForFreeAi,
} from '../security/piiFilter.js';
import {
  assessPronunciationWithAzureF0,
  azureQuotaTracker,
  isAzureF0Configured,
  type AzureF0QuotaTracker,
} from './azureF0.js';
import { parseJsonClean } from './jsonExtractor.js';
import { audioProviderCooldown } from './providerCooldown.js';
import { NoSpeechError, transcribeWithFallback } from './sttRouter.js';
import { generateWithFallback, isFallbackEligibleError } from './zeroBudgetRouter.js';

export type AccentColor = 'green' | 'yellow' | 'red';

const UzRuleIdSchema = z.preprocess((val) => {
  if (val === null || val === undefined || val === '' || val === 0 || val === '0' || val === 'correct') {
    return null;
  }
  const n = Number(val);
  if (Number.isInteger(n) && n >= 1 && n <= 12) {
    return n;
  }
  return null;
}, z.number().int().min(1).max(12).nullable());

export const WordAssessmentSchema = z.object({
  word: z.string(),
  score: z.number().min(0).max(100),
  color: z.enum(['green', 'yellow', 'red']),
  uz_rule_id: UzRuleIdSchema.optional().default(null),
  tip_localized: z.string().optional().default(''),
});

export const AccentAnalysisSchema = z.object({
  intelligibility_pct: z.number().min(0).max(100),
  accent_influence: z.string(),
  estimated_cefr: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']).catch('B1'),
  words: z.array(WordAssessmentSchema),
  summary_localized: z.string(),
});

export type AccentAnalysisResult = z.infer<typeof AccentAnalysisSchema> & {
  accentProvider: string;
  coachProvider?: string;
  sessionUuid: string;
  latencyMs: number;
};

export function scoreToColor(score: number): AccentColor {
  if (score >= 80) return 'green';
  if (score >= 60) return 'yellow';
  return 'red';
}

function normalizeJsonOutput(raw: string): unknown {
  return parseJsonClean(raw);
}

const GEMINI_ACCENT_JSON_SCHEMA = {
  type: 'object',
  properties: {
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
          uz_rule_id: {
            type: 'integer',
            description: 'Uzbek L1 rule ID 1..12 if mispronounced, or 0 if accurate',
          },
          tip_localized: { type: 'string' },
        },
        required: ['word', 'score', 'color', 'uz_rule_id', 'tip_localized'],
      },
    },
    summary_localized: { type: 'string' },
  },
  required: [
    'intelligibility_pct',
    'accent_influence',
    'estimated_cefr',
    'words',
    'summary_localized',
  ],
};

/**
 * Analyzes pronunciation using Prompt #4 (Gemini Flash Native Audio, $0 fallback).
 * Audio stays strictly in RAM and interactions are marked `store: false`.
 */
export async function analyzeAccentWithGeminiNativeAudio(params: {
  audioBuffer: Buffer;
  mimeType: string;
  expectedTextOrPrompt: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
  sessionUuid?: string;
}): Promise<AccentAnalysisResult> {
  const start = performance.now();
  const sessionUuid = params.sessionUuid ?? createAnonymousSessionUuid();
  const { key } = getActiveGeminiKey(env);
  const geminiModels = Array.from(
    new Set(
      [env.GEMINI_FLASH_MODEL, env.GEMINI_ANALYSIS_MODEL, env.GEMINI_FLASH_LITE_MODEL].filter(
        Boolean,
      ),
    ),
  ).filter((model) => !audioProviderCooldown.isCoolingDown(`accent:${model}`));

  const sanitizedExpected = sanitizeTextForFreeAi(
    params.expectedTextOrPrompt,
    sessionUuid,
  ).sanitizedText;

  const promptText = buildGeminiNativeAudioAccentPrompt({
    expectedTextOrPrompt: sanitizedExpected,
    targetAccent: params.targetAccent,
    uiLang: params.uiLang,
  });

  const container = detectAudioContainer(params.audioBuffer, params.mimeType);
  const normalizedMime = (
    container !== 'unknown'
      ? `audio/${container}`
      : params.mimeType.split(';')[0].trim()
  ) as 'audio/wav' | 'audio/mp3' | 'audio/webm' | 'audio/ogg' | 'audio/mp4';

  let parsed: z.infer<typeof AccentAnalysisSchema> | undefined;
  let accentProvider = 'gemini-native-audio';

  if (key && geminiModels.length > 0) {
    const ai = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        apiVersion: 'v1beta',
        timeout: 15_000,
        retryOptions: { attempts: 1 },
      },
    });

    for (const model of geminiModels) {
      const cooldownKey = `accent:${model}`;
      try {
        const interaction = await ai.interactions.create(
          {
            model,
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
              schema: GEMINI_ACCENT_JSON_SCHEMA,
            },
            generation_config: {
              temperature: 0.2,
            },
          },
          { maxRetries: 0 },
        );
        if (interaction.output_text) {
          parsed = AccentAnalysisSchema.parse(
            normalizeJsonOutput(restorePii(interaction.output_text, { insideJson: true })),
          );
          accentProvider =
            model === env.GEMINI_FLASH_MODEL ? 'gemini-native-audio' : `gemini-native-audio:${model}`;
          break;
        }
      } catch (err) {
        const { eligible, code } = isFallbackEligibleError(err);
        if (eligible) {
          audioProviderCooldown.markCooldown(
            cooldownKey,
            code === 401 || code === 403 ? 5 * 60_000 : 45_000,
            `HTTP ${code}`,
          );
          if (code === 401 || code === 403) break;
          continue;
        }
        // Malformed output or an unknown failure: try the next model, then the STT + LLM path below
        console.warn(`[AccentAnalyzer] ${model} yaroqsiz javob berdi (${code}), zaxiraga o'tilmoqda...`);
      }
    }
  }

  if (!parsed) {
    const stt = await transcribeWithFallback({
      audioBuffer: params.audioBuffer,
      mimeType: normalizedMime,
      timeoutMs: 12_000,
      sessionUuid,
    });
    if (!stt.transcript.trim()) throw new NoSpeechError();
    const cleanTranscript = sanitizeTextForFreeAi(stt.transcript, sessionUuid).sanitizedText;
    const llmPrompt = `${promptText}\n\nVERBATIM SPOKEN ENGLISH TRANSCRIPT (via ${stt.provider}): "${cleanTranscript}"\nCompare this against expected target "${sanitizedExpected}" for Uzbek L1 interference and return ONLY the JSON.`;
    const llmRes = await generateWithFallback(llmPrompt, 'long_context_analysis', {
      jsonMode: true,
      sessionUuid,
      timeoutMs: 12_000,
      validateOutput: (raw) => {
        try {
          AccentAnalysisSchema.parse(normalizeJsonOutput(raw));
          return true;
        } catch {
          return false;
        }
      },
    });
    parsed = AccentAnalysisSchema.parse(normalizeJsonOutput(llmRes.data));
    accentProvider = `${stt.provider}+${llmRes.provider}`;
  }

  // Enforce deterministic color scale and rule fallback tip enrichment
  const words = parsed.words.map((w) => {
    const rule = w.uz_rule_id ? getRuleById(w.uz_rule_id) : undefined;
    return {
      ...w,
      color: scoreToColor(w.score),
      tip_localized: w.tip_localized || (rule ? rule.tip[params.uiLang] : ''),
    };
  });

  return {
    ...parsed,
    words,
    accentProvider,
    sessionUuid,
    latencyMs: Math.round(performance.now() - start),
  };
}

/**
 * Primary Accent Assessment Orchestrator (Section 3.2, 3.4, 8.2 #4):
 * Uses Azure F0 while <85% monthly quota; seamlessly switches to Prompt #4 (Gemini Native Audio)
 * when Azure is unconfigured, near quota, or returns 429/5xx.
 */
export async function analyzeAccent(params: {
  audioBuffer: Buffer;
  mimeType: string;
  expectedTextOrPrompt: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
  sessionUuid?: string;
  quotaTracker?: AzureF0QuotaTracker;
  transcodeOptions?: RamTranscodeOptions;
}): Promise<AccentAnalysisResult> {
  const start = performance.now();
  const sessionUuid = params.sessionUuid ?? createAnonymousSessionUuid();
  const tracker = params.quotaTracker ?? azureQuotaTracker;

  const canUseAzure = isAzureF0Configured() && !tracker.isNearMonthlyLimit();

  if (canUseAzure) {
    let azureWav: Buffer | null = null;
    let shouldWipeAzureWav = false;
    try {
      const transcoded = await transcodeToWavInRam(
        params.audioBuffer,
        params.mimeType,
        params.transcodeOptions,
      );
      azureWav = transcoded.wavBuffer;
      shouldWipeAzureWav = transcoded.transcoded && azureWav !== params.audioBuffer;

      const azureJson = await assessPronunciationWithAzureF0({
        wavBuffer: azureWav,
        referenceText: params.expectedTextOrPrompt,
        targetAccent: params.targetAccent,
      });

      const nbest = azureJson.NBest?.[0];
      const overallPct = Math.round(
        nbest?.PronunciationAssessment?.PronScore ??
          nbest?.PronunciationAssessment?.AccuracyScore ??
          75,
      );

      const coachPrompt = buildPhoneticCoachPrompt({
        transcript: azureJson.DisplayText ?? params.expectedTextOrPrompt,
        azurePronunciationJson: azureJson,
        uiLang: params.uiLang,
      });

      const coachRes = await generateWithFallback(coachPrompt.userPrompt, 'uz_feedback', {
        systemInstruction: coachPrompt.systemInstruction,
        jsonMode: true,
        sessionUuid,
        allowUntrustedRelays: true,
      });

      const coachParsed = z
        .object({
          summary: z.string(),
          word_fixes: z.array(
            z.object({
              word: z.string(),
              score: z.number(),
              uz_rule_id: z.number().int().min(1).max(12),
              tip_localized: z.string(),
            }),
          ),
        })
        .parse(normalizeJsonOutput(coachRes.data));

      const fixMap = new Map(
        coachParsed.word_fixes.map((fix) => [fix.word.toLowerCase(), fix]),
      );

      const words = (nbest?.Words ?? []).map((w) => {
        const score = Math.round(w.PronunciationAssessment?.AccuracyScore ?? 75);
        const fix = fixMap.get(w.Word.toLowerCase());
        return {
          word: w.Word,
          score,
          color: scoreToColor(score),
          uz_rule_id: fix?.uz_rule_id ?? null,
          tip_localized: fix?.tip_localized ?? '',
        };
      });

      const estimatedCefr =
        overallPct >= 86 ? 'C1' : overallPct >= 72 ? 'B2' : overallPct >= 55 ? 'B1' : 'A2';

      return {
        intelligibility_pct: overallPct,
        accent_influence: overallPct >= 80 ? 'Past' : overallPct >= 60 ? "O'rta" : 'Kuchli',
        estimated_cefr: estimatedCefr,
        words,
        summary_localized: coachParsed.summary,
        accentProvider: 'azure-f0',
        coachProvider: coachRes.provider,
        sessionUuid,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      console.warn(
        `[AccentAnalyzer] Azure F0 ishlamadi (${err instanceof Error ? err.message : 'xato'}), Gemini Native Audio (#4) ga o'tilmoqda...`,
      );
    } finally {
      if (shouldWipeAzureWav && azureWav) {
        azureWav.fill(0);
      }
    }
  } else if (isAzureF0Configured() && tracker.isNearMonthlyLimit()) {
    console.warn(
      '[AccentAnalyzer] Azure F0 oylik limiti 85% ga yetdi — Gemini Native Audio (#4) ishga tushdi.',
    );
  }

  return analyzeAccentWithGeminiNativeAudio({
    audioBuffer: params.audioBuffer,
    mimeType: params.mimeType,
    expectedTextOrPrompt: params.expectedTextOrPrompt,
    targetAccent: params.targetAccent,
    uiLang: params.uiLang,
    sessionUuid,
  });
}

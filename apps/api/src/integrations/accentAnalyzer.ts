import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  detectAudioContainer,
  transcodeToWavInRam,
  type RamTranscodeOptions,
} from '../audio/ramTranscoder.js';
import { env, getActiveGeminiKey } from '../config/env.js';
import { getRuleById, type AccentTarget, type UiLang } from '../domain/phonetics.js';
import { slipOf, type RuleScore } from '../domain/sounds.js';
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
  AZURE_PRONUNCIATION_MAX_SEC,
  azureQuotaTracker,
  isAzureF0Configured,
  isAzureListeningUsedUp,
  type AzureF0QuotaTracker,
  type MeasuredPronunciation,
  type MeasuredWord,
} from './azureF0.js';
import { parseJsonClean } from './jsonExtractor.js';
import { audioProviderCooldown } from './providerCooldown.js';
import { NoSpeechError } from './sttRouter.js';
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

const CefrSchema = z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);

export const AccentAnalysisSchema = z.object({
  /** Empty when the model heard no speech. */
  heard_transcript: z.string().optional(),
  intelligibility_pct: z.number().min(0).max(100),
  accent_influence: z.string(),
  estimated_cefr: CefrSchema.optional().catch(undefined),
  words: z.array(WordAssessmentSchema),
  summary_localized: z.string(),
});

export type WordAssessment = z.infer<typeof WordAssessmentSchema> & {
  /** The sound that slipped and the one heard instead. Only when it was measured, not guessed. */
  sound?: { expected: string; heard: string };
};

export type AccentAnalysisResult = {
  intelligibility_pct: number;
  accent_influence: string;
  estimated_cefr: z.infer<typeof CefrSchema>;
  words: WordAssessment[];
  summary_localized: string;
  /** Every rated sound of the 12 rules, said well or badly, for the learner's statistics. */
  sounds: RuleScore[];
  accentProvider: string;
  coachProvider?: string;
  sessionUuid: string;
  latencyMs: number;
};

/** Nothing that can listen to the voice is available, and a score guessed from text would be false. */
export class PronunciationUnavailableError extends Error {
  public readonly statusCode = 503;
  public readonly publicCode = 'PRONUNCIATION_UNAVAILABLE';

  constructor() {
    super("Talaffuzni hozir baholab bo'lmadi. Birozdan keyin qayta urinib ko'ring.");
    this.name = 'PronunciationUnavailableError';
  }
}

/** Rough level of a sentence read aloud: it shows pronunciation only. */
function levelFromClarity(pct: number): AccentAnalysisResult['estimated_cefr'] {
  return pct >= 86 ? 'C1' : pct >= 72 ? 'B2' : pct >= 55 ? 'B1' : 'A2';
}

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
    heard_transcript: {
      type: 'string',
      description: 'Verbatim words heard, or an empty string when there is no speech in the clip',
    },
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
            description:
              'ID 1..12 of the Uzbek L1 rule whose sound this word contains, also when it was said well; 0 if it contains none',
          },
          tip_localized: { type: 'string' },
        },
        required: ['word', 'score', 'color', 'uz_rule_id', 'tip_localized'],
      },
    },
    summary_localized: { type: 'string' },
  },
  required: [
    'heard_transcript',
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
 * Models that only read a transcript are never asked: they cannot hear how it was said.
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
      [
        env.GEMINI_FLASH_MODEL,
        env.GEMINI_ANALYSIS_MODEL,
        env.GEMINI_FLASH_LITE_MODEL,
        env.GEMINI_SPARE_MODEL,
      ].filter(Boolean),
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
          const answer = AccentAnalysisSchema.parse(
            normalizeJsonOutput(restorePii(interaction.output_text, { insideJson: true })),
          );
          const heardNothing = answer.heard_transcript?.trim() === '';
          if (!heardNothing && answer.words.length === 0) throw new Error('no words were rated');
          parsed = answer;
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
        // Malformed output or an unknown failure: try the next model
        console.warn(`[AccentAnalyzer] ${model} yaroqsiz javob berdi (${code}), zaxiraga o'tilmoqda...`);
      }
    }
  }

  if (!parsed) throw new PronunciationUnavailableError();
  if (parsed.heard_transcript?.trim() === '') throw new NoSpeechError();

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
    intelligibility_pct: parsed.intelligibility_pct,
    accent_influence: parsed.accent_influence,
    estimated_cefr: parsed.estimated_cefr ?? levelFromClarity(parsed.intelligibility_pct),
    words,
    summary_localized: parsed.summary_localized,
    sounds: words.flatMap((w) => (w.uz_rule_id ? [{ ruleId: w.uz_rule_id, score: w.score }] : [])),
    accentProvider,
    sessionUuid,
    latencyMs: Math.round(performance.now() - start),
  };
}

const MEASURED_COPY: Record<
  UiLang,
  { clear: string; skipped: string; practise: (sounds: string) => string }
> = {
  uz_latn: {
    clear: 'Barcha so‘zlar aniq chiqdi.',
    skipped: 'Bu so‘z eshitilmadi.',
    practise: (sounds) => `Ustida ishlash kerak bo‘lgan tovushlar: ${sounds}.`,
  },
  uz_cyrl: {
    clear: 'Барча сўзлар аниқ чиқди.',
    skipped: 'Бу сўз эшитилмади.',
    practise: (sounds) => `Устида ишлаш керак бўлган товушлар: ${sounds}.`,
  },
  ru: {
    clear: 'Все слова прозвучали чётко.',
    skipped: 'Это слово не прозвучало.',
    practise: (sounds) => `Звуки, над которыми стоит поработать: ${sounds}.`,
  },
  en: {
    clear: 'Every word came out clearly.',
    skipped: 'This word was not heard.',
    practise: (sounds) => `Sounds to work on: ${sounds}.`,
  },
};

const CoachAnswerSchema = z.object({
  summary: z.string(),
  word_fixes: z.array(
    z.object({
      word: z.string(),
      uz_rule_id: UzRuleIdSchema,
      tip_localized: z.string(),
    }),
  ),
});

/**
 * Turns Azure's measurement into advice. American sounds come with names, so the rule and the tip
 * follow from the measurement. British ones do not: there a language model explains the weak words.
 */
async function explainMeasurement(
  measured: MeasuredPronunciation,
  params: { uiLang: UiLang; sessionUuid: string },
): Promise<Pick<AccentAnalysisResult, 'words' | 'summary_localized' | 'sounds' | 'coachProvider'>> {
  const copy = MEASURED_COPY[params.uiLang];
  const slips = measured.words.map(slipOf);
  const words: WordAssessment[] = measured.words.map((w, idx) => {
    const slip = slips[idx];
    const rule = slip?.ruleId ? getRuleById(slip.ruleId) : undefined;
    return {
      word: w.word,
      score: w.score,
      color: scoreToColor(w.score),
      uz_rule_id: rule?.id ?? null,
      tip_localized: w.skipped ? copy.skipped : (rule?.tip[params.uiLang] ?? ''),
      ...(slip?.heard ? { sound: { expected: slip.sound, heard: slip.heard } } : {}),
    };
  });
  const sounds: RuleScore[] = measured.words.flatMap((w) =>
    w.sounds.flatMap((s) => (s.ruleId ? [{ ruleId: s.ruleId, score: s.score }] : [])),
  );
  const weak = words.filter((w) => w.color !== 'green');
  if (weak.length === 0) return { words, summary_localized: copy.clear, sounds };

  if (measured.words.some((w) => w.sounds.length > 0)) {
    const toPractise = [...slips]
      .sort((a, b) => (a?.score ?? 100) - (b?.score ?? 100))
      .flatMap((slip) => (slip?.ruleId ? [`/${slip.sound}/`] : []));
    const listed = [...new Set(toPractise)].slice(0, 3).join(', ');
    return { words, summary_localized: listed ? copy.practise(listed) : '', sounds };
  }

  try {
    const prompt = buildPhoneticCoachPrompt({ words: weak, uiLang: params.uiLang });
    const res = await generateWithFallback(prompt.userPrompt, 'uz_feedback', {
      systemInstruction: prompt.systemInstruction,
      jsonMode: true,
      sessionUuid: params.sessionUuid,
      allowUntrustedRelays: true,
    });
    const advice = CoachAnswerSchema.parse(normalizeJsonOutput(res.data));
    const byWord = new Map(advice.word_fixes.map((fix) => [fix.word.toLowerCase(), fix]));
    return {
      words: words.map((w) => {
        const fix = w.color === 'green' ? undefined : byWord.get(w.word.toLowerCase());
        return fix && !w.tip_localized
          ? { ...w, uz_rule_id: fix.uz_rule_id, tip_localized: fix.tip_localized }
          : w;
      }),
      summary_localized: advice.summary,
      sounds,
      coachProvider: res.provider,
    };
  } catch (err) {
    // The scores are measured and stay true without the advice
    console.warn('[AccentAnalyzer] Izoh olinmadi:', err instanceof Error ? err.message : err);
    return { words, summary_localized: '', sounds };
  }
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
  /** The text is what was heard, not something to read: no word can be missing from it. */
  isTranscript?: boolean;
  targetAccent: AccentTarget;
  uiLang: UiLang;
  sessionUuid?: string;
  quotaTracker?: AzureF0QuotaTracker;
  transcodeOptions?: RamTranscodeOptions;
}): Promise<AccentAnalysisResult> {
  const start = performance.now();
  const sessionUuid = params.sessionUuid ?? createAnonymousSessionUuid();
  const tracker = params.quotaTracker ?? azureQuotaTracker;

  if (isAzureF0Configured() && !isAzureListeningUsedUp(tracker)) {
    try {
      const measured = await measureWithAzure(params);
      if (!measured) throw new NoSpeechError();
      return {
        intelligibility_pct: measured.score,
        accent_influence: measured.score >= 80 ? 'Past' : measured.score >= 60 ? "O'rta" : 'Kuchli',
        estimated_cefr: levelFromClarity(measured.score),
        ...(await explainMeasurement(measured, { uiLang: params.uiLang, sessionUuid })),
        accentProvider: 'azure-f0',
        sessionUuid,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      if (err instanceof NoSpeechError) throw err;
      console.warn(
        `[AccentAnalyzer] Azure F0 ishlamadi (${err instanceof Error ? err.message : 'xato'}), Gemini Native Audio (#4) ga o'tilmoqda...`,
      );
    }
  } else if (isAzureF0Configured()) {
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

export interface VoiceRating {
  /** 0-100: how clear the speech was. */
  score: number;
  sounds: RuleScore[];
  provider: string;
}

/**
 * Rates the pronunciation of a free answer of up to 30 seconds. Throws
 * `PronunciationUnavailableError` when nothing can listen to it.
 */
export async function rateVoice(params: {
  wav: Buffer;
  /** What was said in the clip, from speech recognition. */
  said: string;
  question: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
  sessionUuid: string;
}): Promise<VoiceRating> {
  if (isAzureF0Configured() && !isAzureListeningUsedUp()) {
    try {
      const measured = await assessPronunciationWithAzureF0({
        wavBuffer: params.wav,
        referenceText: params.said,
        isTranscript: true,
        targetAccent: params.targetAccent,
      });
      if (!measured) throw new NoSpeechError();
      return {
        score: measured.score,
        sounds: measured.words.flatMap((w) =>
          w.sounds.flatMap((s) => (s.ruleId ? [{ ruleId: s.ruleId, score: s.score }] : [])),
        ),
        provider: 'azure-f0',
      };
    } catch (err) {
      if (err instanceof NoSpeechError) throw err;
      console.warn('[AccentAnalyzer] Azure F0 ishlamadi:', err instanceof Error ? err.message : err);
    }
  }
  const heard = await analyzeAccentWithGeminiNativeAudio({
    audioBuffer: params.wav,
    mimeType: 'audio/wav',
    expectedTextOrPrompt: params.question,
    targetAccent: params.targetAccent,
    uiLang: params.uiLang,
    sessionUuid: params.sessionUuid,
  });
  return {
    score: Math.round(heard.intelligibility_pct),
    sounds: heard.sounds,
    provider: heard.accentProvider,
  };
}

export interface MeasuredSounds {
  words: MeasuredWord[];
  sounds: RuleScore[];
  provider: string;
}

/**
 * Listens to every sound of a clip of up to 30 seconds. It is always compared with American English,
 * because only there Azure names the sounds; the 12 sounds are the same in both accents.
 */
export async function measureSounds(params: {
  wav: Buffer;
  text: string;
  /** The text is what was heard, not something to read. */
  isTranscript: boolean;
  uiLang: UiLang;
  sessionUuid: string;
}): Promise<MeasuredSounds> {
  const ruled = (words: MeasuredWord[]): RuleScore[] =>
    words.flatMap((w) =>
      w.sounds.flatMap((s) => (s.ruleId ? [{ ruleId: s.ruleId, score: s.score }] : [])),
    );
  if (isAzureF0Configured() && !isAzureListeningUsedUp()) {
    try {
      const measured = await assessPronunciationWithAzureF0({
        wavBuffer: params.wav,
        referenceText: params.text,
        isTranscript: params.isTranscript,
        targetAccent: 'US',
      });
      if (!measured) throw new NoSpeechError();
      return { words: measured.words, sounds: ruled(measured.words), provider: 'azure-f0' };
    } catch (err) {
      if (err instanceof NoSpeechError) throw err;
      console.warn('[AccentAnalyzer] Azure F0 ishlamadi:', err instanceof Error ? err.message : err);
    }
  }
  const heard = await analyzeAccentWithGeminiNativeAudio({
    audioBuffer: params.wav,
    mimeType: 'audio/wav',
    expectedTextOrPrompt: params.text,
    targetAccent: 'US',
    uiLang: params.uiLang,
    sessionUuid: params.sessionUuid,
  });
  const words = heard.words.map((w) => ({
    word: w.word,
    score: Math.round(w.score),
    skipped: false,
    sounds: w.uz_rule_id
      ? [
          {
            sound: w.sound?.expected ?? '',
            score: Math.round(w.score),
            heard: w.sound?.heard ?? null,
            ruleId: w.uz_rule_id,
          },
        ]
      : [],
  }));
  return { words, sounds: ruled(words), provider: heard.accentProvider };
}

/** Sends the clip to Azure as WAV and wipes the converted copy right after. */
async function measureWithAzure(
  params: Parameters<typeof analyzeAccent>[0],
): Promise<MeasuredPronunciation | null> {
  const { wavBuffer, durationSec } = await transcodeToWavInRam(
    params.audioBuffer,
    params.mimeType,
    params.transcodeOptions,
  );
  try {
    if (durationSec > AZURE_PRONUNCIATION_MAX_SEC) {
      throw new Error(`yozuv ${Math.round(durationSec)} s, eng ko'pi ${AZURE_PRONUNCIATION_MAX_SEC} s`);
    }
    return await assessPronunciationWithAzureF0({
      wavBuffer,
      referenceText: params.expectedTextOrPrompt,
      isTranscript: params.isTranscript,
      targetAccent: params.targetAccent,
    });
  } finally {
    if (wavBuffer !== params.audioBuffer) wavBuffer.fill(0);
  }
}

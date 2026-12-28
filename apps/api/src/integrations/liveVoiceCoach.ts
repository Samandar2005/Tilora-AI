import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { detectAudioContainer } from '../audio/ramTranscoder.js';
import { env, getActiveGeminiKey } from '../config/env.js';
import { MistakeListSchema } from '../domain/mistakes.js';
import { isSameSpeech } from '../domain/learnerText.js';
import { givesAway } from '../domain/selfCorrection.js';
import { toLatin } from '../domain/uzbekScript.js';
import { getRuleById, type AccentTarget, type UiLang } from '../domain/phonetics.js';
import {
  buildCalibratedLiveVoiceCoachPrompt,
  type LiveCoachTurnMessage,
  type PromptLearnerMemoryContext,
  type PromptTargetVocabItem,
} from '../domain/uzbekAccentCalibration.js';
import {
  createAnonymousSessionUuid,
  restorePii,
  sanitizeTextForFreeAi,
} from '../security/piiFilter.js';
import { openGeminiLive } from './geminiLive.js';
import { clipAsTalking, type Actor } from './uzbekReader.js';
import { isAzureF0Configured } from './azureF0.js';
import { scoreToColor } from './accentAnalyzer.js';
import { parseJsonClean } from './jsonExtractor.js';
import { audioProviderCooldown } from './providerCooldown.js';
import { NoSpeechError, transcribeWithFallback } from './sttRouter.js';
import {
  prepareSpeechText,
  resolveKokoroServiceUrl,
  synthesizeGeminiTtsAudio,
  synthesizeLocalizedViaKokoro,
  synthesizeWithFallback,
} from './ttsRouter.js';
import { generateWithFallback, isFallbackEligibleError } from './zeroBudgetRouter.js';

export { parseJsonClean };

const UzRuleIdSchema = z.preprocess((val) => {
  if (
    val === null ||
    val === undefined ||
    val === '' ||
    val === 0 ||
    val === '0' ||
    val === 'correct'
  ) {
    return null;
  }
  const n = Number(val);
  return Number.isInteger(n) && n >= 1 && n <= 12 ? n : null;
}, z.number().int().min(1).max(12).nullable());

/** A score from 0 to 100. "82" and "82%" count too; anything else is no score at all. */
const PercentSchema = z.preprocess(
  (val) => (typeof val === 'string' ? Number.parseFloat(val) : val),
  z.number().min(0).max(100),
);

const RatedWordSchema = z.object({
  word: z.string(),
  score: PercentSchema,
  color: z.enum(['green', 'yellow', 'red']).catch('yellow'),
  uz_rule_id: UzRuleIdSchema.optional().default(null),
  tip_localized: z.string().optional().default('').catch(''),
});

export const LiveVoiceAnalysisSchema = z.object({
  heard_transcript: z.string().catch(''),
  intended_english: z.string().catch(''),
  better_native_variant: z.string().optional().default('').catch(''),
  upgrade_reason_uz: z.string().optional().default('').catch(''),
  alternative_variants: z
    .array(
      z.object({
        style: z.string().catch('Tabiiy'),
        english: z.string(),
      }),
    )
    .optional()
    .default([])
    .catch([]),
  pinpoint_fixes: z
    .array(
      z.object({
        word: z.string(),
        wrong_part: z.string(),
        how_to_fix_uz: z.string(),
      }),
    )
    .optional()
    .default([])
    .catch([]),
  mistakes: MistakeListSchema.default([]),
  /** Whether the learner used what the partner had asked for, see `rulePractice.ts`. */
  practised: z.enum(['right', 'wrong', 'none']).catch('none'),
  /** `null` when nobody listened to the voice: the turn was typed, or the AI only got its words. */
  intelligibility_pct: PercentSchema.nullable().catch(null),
  accent_influence: z.string().catch(''),
  estimated_cefr: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']).nullable().catch(null),
  words: z
    .array(z.unknown())
    .catch([])
    .transform((items) =>
      items.flatMap((item) => {
        const word = RatedWordSchema.safeParse(item);
        return word.success ? [word.data] : []; // a word without a score is left out, not guessed
      }),
    ),
  turn_status: z
    .enum(['needs_repair', 'fixed_and_continue', 'continue_chat'])
    .catch('continue_chat'),
  retry_target: z.string().optional().default('').catch(''),
  ai_partner_reply: z.string().optional().default('').catch(''),
  next_reply_ideas: z
    .array(
      z.object({
        label_localized: z.string().catch('Davom'),
        english: z.string(),
        level: z.string().optional().default('B1').catch('B1'),
      }),
    )
    .optional()
    .default([])
    .catch([]),
  spoken_feedback_localized: z.string().catch(''),
  native_demo_phrase: z.string().catch(''),
  followup_question_en: z.string().optional().default('').catch(''),
});

export type LiveVoiceAnalysis = z.infer<typeof LiveVoiceAnalysisSchema>;

/** Drops everything about the voice from an answer of a model that only read the words. */
function withoutPronunciation(analysis: LiveVoiceAnalysis): LiveVoiceAnalysis {
  return {
    ...analysis,
    intelligibility_pct: null,
    accent_influence: '',
    words: [],
    pinpoint_fixes: [],
  };
}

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

/**
 * Synthesizes Northern Uzbek / Russian / English spoken coaching feedback
 * using Gemini 3.8 TTS (reuses fail-fast helper with per-model 429 cooldown).
 */
export async function synthesizeLocalizedCoachVoice(params: {
  text: string;
  uiLang: UiLang;
  /** Only Uzbek has a man's voice too. */
  voice?: 'woman' | 'man';
  /** Percent faster and hertz higher than the voice is by itself. */
  pace?: number;
  pitch?: number;
  /** Somebody who is to sound like a person: asked first, before the simple free voices. */
  actor?: Actor;
  /** The actor's own voice before the model that reads: better known to the ear, and slower. */
  talksFirst?: boolean;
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

  const text = prepareSpeechText(params.text);
  const { actor } = params;
  if (actor) {
    const read = () =>
      synthesizeGeminiTtsAudio({
        text: toLatin(text),
        style: `A native speaker from Tashkent talking with a close friend; the voice is ${actor.manner}, and now ${actor.tone}. Living everyday Uzbek with real feeling, small pauses and breaths. Never read aloud, never like an announcer.`,
        voice: actor.voiceName,
        cacheKey: `mate:${actor.voiceName}:${actor.manner}:${actor.tone}:${text}`,
        timeoutMs: params.timeoutMs ?? 12_000,
        preferModels: ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'],
      });
    const talk = async () => ({
      buffer: await clipAsTalking(openGeminiLive, {
        text,
        voice: { ...actor, voiceName: actor.talkingVoice },
      }),
      mimeType: 'audio/wav',
      provider: 'gemini-live',
    });
    // Each has limits of its own; the simple voice below is for when neither can speak
    for (const say of params.talksFirst ? [talk, read] : [read, talk]) {
      try {
        return await say();
      } catch (err) {
        console.warn('[UzbekVoice]', err instanceof Error ? err.message.slice(0, 160) : err);
      }
    }
  }
  if (resolveKokoroServiceUrl()) {
    try {
      return await synthesizeLocalizedViaKokoro({
        text,
        uiLang: params.uiLang,
        voice: params.voice,
        pace: params.pace,
        pitch: params.pitch,
        timeoutMs: params.timeoutMs ?? 8_000,
      });
    } catch {
      // Fallback transparently to Gemini Kore TTS if local neural TTS service isn't started
    }
  }

  const isMan = params.voice === 'man' && params.uiLang !== 'ru';
  const style = isMan
    ? 'friendly Northern Uzbek man talking with a friend'
    : params.uiLang === 'ru'
      ? 'calm, clear Russian female English pronunciation coach'
      : 'calm, clear Northern Uzbek female English mentor speaking direct concise Uzbek';

  return synthesizeGeminiTtsAudio({
    text,
    style,
    voice: isMan ? 'Charon' : 'Kore',
    cacheKey: `coach:${params.uiLang}:${isMan ? 'man:' : ''}${text}`,
    timeoutMs: params.timeoutMs ?? 12_000,
    preferModels: ['gemini-3.8-flash-tts', env.GEMINI_TTS_MODEL, 'gemini-3.8-flash-lite-tts'],
  });
}

/**
 * Variant B Hybrid Real-Time Dual-Voice Coach Pipeline:
 * 1. Analyzes raw English audio using Calibrated Uzbek L1 Acoustic Prompt (#5)
 * 2. Synthesizes spoken Uzbek feedback + crisp native US/UK English pronunciation demo in parallel
 */
export async function runDualVoiceCoachTurn(params: {
  audioBuffer?: Buffer;
  mimeType?: string;
  textInput?: string;
  expectedText?: string;
  conversationContext?: string;
  repairTarget?: string;
  history?: LiveCoachTurnMessage[];
  /** What the learner said earlier in a long talk, before `history`. */
  earlier?: string[];
  cefrLevel?: string;
  learnerMemory?: PromptLearnerMemoryContext | null;
  targetVocab?: PromptTargetVocabItem[];
  targetAccent: AccentTarget;
  uiLang: UiLang;
  skipTts?: boolean;
  /** The partner answers elsewhere: only the language of this message is looked at. */
  analysisOnly?: boolean;
  /** What the partner's last question was meant to make the learner use. */
  practised?: string;
  sessionUuid?: string;
  analyzeAudioFn?: (input: {
    promptText: string;
    audioBuffer: Buffer;
    normalizedMime: string;
  }) => Promise<LiveVoiceAnalysis>;
  transcribeFallbackFn?: typeof transcribeWithFallback;
  llmFallbackFn?: typeof generateWithFallback;
  synthesizeFeedbackFn?: typeof synthesizeLocalizedCoachVoice;
  synthesizeEnglishFn?: typeof synthesizeWithFallback;
}): Promise<DualVoiceTurnResult> {
  const start = performance.now();
  const sessionUuid = params.sessionUuid ?? createAnonymousSessionUuid();

  const clean = (text: string) => sanitizeTextForFreeAi(text, sessionUuid).sanitizedText;
  const promptParams = {
    expectedText: params.expectedText && clean(params.expectedText),
    conversationContext: params.conversationContext && clean(params.conversationContext),
    repairTarget: params.repairTarget && clean(params.repairTarget),
    history: params.history?.map((item) => ({ role: item.role, text: clean(item.text) })),
    earlier: params.earlier?.map(clean),
    cefrLevel: params.cefrLevel ?? 'B1',
    learnerMemory: params.learnerMemory && {
      personaSummary: clean(params.learnerMemory.personaSummary),
      knownFacts: params.learnerMemory.knownFacts.slice(0, 6).map(clean),
      weaknesses: params.learnerMemory.weaknesses.slice(0, 4).map(clean),
      coachDirective: clean(params.learnerMemory.coachDirective),
    },
    targetVocab: params.targetVocab,
    targetAccent: params.targetAccent,
    uiLang: params.uiLang,
    analysisOnly: params.analysisOnly,
    practised: params.practised,
  };

  const rawTextInput = params.textInput?.trim() ?? '';
  const hasAudio = Boolean(params.audioBuffer && params.audioBuffer.byteLength > 0);
  const audioBuf = params.audioBuffer ?? Buffer.alloc(0);
  const rawMime = params.mimeType ?? 'audio/wav';
  const container = hasAudio ? detectAudioContainer(audioBuf, rawMime) : 'wav';
  const normalizedMime = (
    container !== 'unknown' ? `audio/${container}` : rawMime.split(';')[0].trim()
  ) as 'audio/wav' | 'audio/mp3' | 'audio/webm' | 'audio/ogg' | 'audio/mp4';

  let parsed: LiveVoiceAnalysis;
  let analyzerProvider: string = env.GEMINI_FLASH_MODEL;
  const runTextLlmTurn = async (
    utteranceText: string,
    providerPrefix: string,
  ): Promise<{ analysis: LiveVoiceAnalysis; provider: string }> => {
    const llmFn = params.llmFallbackFn ?? generateWithFallback;
    const textPrompt = `${buildCalibratedLiveVoiceCoachPrompt({ ...promptParams, textOnly: true })}\n\nLEARNER MESSAGE: "${clean(utteranceText)}"\nAnalyze this exact message according to all rules above and return ONLY the valid compact JSON object.`;
    const llm = await llmFn(textPrompt, 'talk_analysis', {
      jsonMode: true,
      sessionUuid,
      timeoutMs: 8_000,
      allowUntrustedRelays: !params.learnerMemory,
      validateOutput: (raw) => {
        try {
          LiveVoiceAnalysisSchema.parse(parseJsonClean(raw));
          return true;
        } catch {
          return false;
        }
      },
    });
    return {
      analysis: {
        ...withoutPronunciation(LiveVoiceAnalysisSchema.parse(parseJsonClean(llm.data))),
        heard_transcript: utteranceText.trim(),
      },
      provider: `${providerPrefix}+${llm.provider}`,
    };
  };

  const runSttLlmFallback = async (): Promise<{
    analysis: LiveVoiceAnalysis;
    provider: string;
  }> => {
    const sttFn = params.transcribeFallbackFn ?? transcribeWithFallback;
    const stt = await sttFn({
      audioBuffer: audioBuf,
      mimeType: normalizedMime,
      timeoutMs: 12_000,
      sessionUuid,
    });
    if (!stt.transcript.trim()) throw new NoSpeechError();
    return runTextLlmTurn(stt.transcript, stt.provider);
  };

  /**
   * Whether the model wrote down the clip and not a line of the talk. Its corrections and scores
   * would belong to that line.
   */
  const wasListening = async (heard: string): Promise<boolean> => {
    const isEarlierLine = (params.history ?? []).some(
      ({ role, text }) => role === 'user' && isSameSpeech(text, heard),
    );
    // Without a second listener at hand, one is asked only when there is a reason
    if (!params.transcribeFallbackFn && !isEarlierLine) return true;
    const words = await (params.transcribeFallbackFn ?? transcribeWithFallback)({
      audioBuffer: audioBuf,
      mimeType: normalizedMime,
      timeoutMs: 12_000,
      sessionUuid,
    }).then(
      ({ transcript }) => transcript,
      () => '',
    );
    if (!words.trim() || isSameSpeech(words, heard)) return true;
    console.warn('[LiveVoiceCoach] Tahlil boshqa gapga tegishli, matndan qayta olinadi.');
    return false;
  };

  if (rawTextInput && !hasAudio) {
    const textResult = await runTextLlmTurn(rawTextInput, 'text');
    parsed = textResult.analysis;
    analyzerProvider = textResult.provider;
  } else if (params.analyzeAudioFn) {
    parsed = LiveVoiceAnalysisSchema.parse(
      await params.analyzeAudioFn({
        promptText: buildCalibratedLiveVoiceCoachPrompt(promptParams),
        audioBuffer: audioBuf,
        normalizedMime,
      }),
    );
  } else {
    const promptText = buildCalibratedLiveVoiceCoachPrompt(promptParams);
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
    ).filter((model) => !audioProviderCooldown.isCoolingDown(`analyzer:${model}`));

    let geminiParsed: LiveVoiceAnalysis | null = null;
    if (key && geminiModels.length > 0) {
      const ai = new GoogleGenAI({
        apiKey: key,
        httpOptions: {
          apiVersion: 'v1beta',
          // Gemini API strictly enforces X-Server-Timeout >= 10s (HTTP 400 below 10s).
          timeout: 12_000,
          retryOptions: { attempts: 1 },
        },
      });

      const invokeGemini = async (
        model: string,
        useGenerateContentFallback: boolean,
      ): Promise<string> => {
        if (useGenerateContentFallback) {
          const gen = await ai.models.generateContent({
            model,
            contents: [
              { text: promptText },
              {
                inlineData: {
                  data: audioBuf.toString('base64'),
                  mimeType: normalizedMime,
                },
              },
            ],
            config: {
              temperature: 0.1,
              maxOutputTokens: 2048,
              responseMimeType: 'application/json',
            },
          });
          return gen.text ?? '';
        }

        const interaction = await ai.interactions.create(
          {
            model,
            store: false,
            input: [
              { type: 'text', text: promptText },
              {
                type: 'audio',
                data: audioBuf.toString('base64'),
                mime_type: normalizedMime,
              },
            ],
            response_format: {
              type: 'text',
              mime_type: 'application/json',
            },
            generation_config: {
              temperature: 0.2,
              max_output_tokens: 2048,
            },
          },
          { maxRetries: 0 },
        );
        return interaction.output_text ?? '';
      };

      for (const model of geminiModels) {
        const geminiKeyCooldown = `analyzer:${model}`;
        try {
          const rawText = await invokeGemini(model, false);
          if (!rawText) {
            throw new Error(`Live Voice Coach analyzer (${model}) returned empty output`);
          }
          geminiParsed = LiveVoiceAnalysisSchema.parse(
            parseJsonClean(restorePii(rawText, { insideJson: true })),
          );
          analyzerProvider = model;
          break;
        } catch (primaryErr) {
          const { eligible, code } = isFallbackEligibleError(primaryErr);
          if (eligible) {
            audioProviderCooldown.markCooldown(
              geminiKeyCooldown,
              code === 401 || code === 403 ? 5 * 60_000 : 45_000,
              `HTTP ${code}`,
            );
            if (code === 401 || code === 403) break;
            continue;
          }
          try {
            const fallbackRaw = await invokeGemini(model, true);
            if (fallbackRaw) {
              geminiParsed = LiveVoiceAnalysisSchema.parse(
                parseJsonClean(restorePii(fallbackRaw, { insideJson: true })),
              );
              analyzerProvider = model;
              break;
            }
          } catch (secondaryErr) {
            const sec = isFallbackEligibleError(secondaryErr);
            if (sec.eligible) {
              audioProviderCooldown.markCooldown(geminiKeyCooldown, 45_000, `HTTP ${sec.code}`);
            }
          }
        }
      }
    }

    if (geminiParsed && (await wasListening(geminiParsed.heard_transcript))) {
      parsed = geminiParsed;
    } else {
      const crossProvider = await runSttLlmFallback();
      parsed = crossProvider.analysis;
      analyzerProvider = crossProvider.provider;
    }
  }
  if (!`${parsed.heard_transcript}${parsed.intended_english}`.trim()) throw new NoSpeechError();

  const tells = (advice: string) => givesAway(advice, parsed.heard_transcript, parsed.mistakes);
  const normalizedWords = parsed.words.map((w) => {
    const rule = w.uz_rule_id ? getRuleById(w.uz_rule_id) : undefined;
    const tip = w.tip_localized && tells(w.tip_localized) ? '' : w.tip_localized;
    return {
      ...w,
      color: scoreToColor(w.score),
      tip_localized: tip || (rule && w.score < 80 ? rule.tip[params.uiLang] : ''),
    };
  });

  const analysis: LiveVoiceAnalysis = {
    ...parsed,
    better_native_variant: parsed.better_native_variant || parsed.intended_english,
    ai_partner_reply: params.analysisOnly
      ? ''
      : parsed.ai_partner_reply || parsed.followup_question_en || parsed.native_demo_phrase,
    retry_target: parsed.turn_status === 'needs_repair' ? parsed.retry_target : '',
    words: normalizedWords,
    pinpoint_fixes: parsed.pinpoint_fixes.filter(
      (fix) => !tells(`${fix.word} ${fix.how_to_fix_uz}`),
    ),
  };

  const feedbackTtsFn = params.synthesizeFeedbackFn ?? synthesizeLocalizedCoachVoice;
  const englishTtsFn = params.synthesizeEnglishFn ?? synthesizeWithFallback;

  const englishSpeechText =
    analysis.turn_status === 'needs_repair'
      ? analysis.native_demo_phrase || analysis.retry_target || analysis.intended_english
      : analysis.ai_partner_reply || analysis.native_demo_phrase || analysis.intended_english;

  const hasSeparateEnglishTts = Boolean(resolveKokoroServiceUrl()) || isAzureF0Configured();

  const runUzbekTtsSafe = async (): Promise<{
    buffer: Buffer;
    mimeType: string;
    provider: string;
  }> => {
    try {
      return await feedbackTtsFn({
        text: analysis.spoken_feedback_localized,
        uiLang: params.uiLang,
      });
    } catch (err) {
      console.warn(
        '[LiveVoiceCoach] Uzbek TTS band/xato, matn rejimida davom etiladi:',
        err instanceof Error ? err.message : err,
      );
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
      console.warn(
        '[LiveVoiceCoach] English TTS band/xato, brauzer ovoziga o‘tilmoqda:',
        err instanceof Error ? err.message : err,
      );
      return {
        audioBuffer: Buffer.alloc(0),
        mimeType: 'audio/wav',
        provider: 'browser-tts' as const,
      };
    }
  };

  // Run in parallel only when a separate English TTS engine (Kokoro/Azure) is active;
  // otherwise run sequentially across primary + secondary Gemini TTS models to prevent free-tier 429 spikes.
  if (params.skipTts) {
    return {
      analysis,
      uzbekFeedbackAudioBase64: '',
      uzbekFeedbackMimeType: 'audio/wav',
      englishDemoAudioBase64: '',
      englishDemoMimeType: 'audio/wav',
      providers: {
        analyzer: analyzerProvider,
        feedbackTts: 'deferred',
        englishDemoTts: 'browser-tts',
      },
      sessionUuid,
      latencyMs: Math.round(performance.now() - start),
    };
  }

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
      analyzer: analyzerProvider,
      feedbackTts: uzFeedbackAudio.provider,
      englishDemoTts: enDemoAudio.provider,
    },
    sessionUuid,
    latencyMs: Math.round(performance.now() - start),
  };
}

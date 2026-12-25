import { PassThrough } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { env } from '../config/env.js';
import { isOwnLanguageSample } from '../domain/learnerText.js';
import { realMistakes } from '../domain/mistakes.js';
import type { AccentTarget, UiLang } from '../domain/phonetics.js';
import { recallTalk, RECENT_TALK_LINES } from '../domain/talkMemory.js';
import type { LiveCoachTurnMessage } from '../domain/uzbekAccentCalibration.js';
import type { DualVoiceTurnResult } from '../integrations/liveVoiceCoach.js';
import { NoSpeechError } from '../integrations/sttRouter.js';
import {
  describePhrase,
  explainCorrection,
  replyAsPartner,
  summarizeTalk,
} from '../integrations/talkPartner.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import { appendLiveCoachTurnToThread, applyUserTurnProgression } from '../services/accountService.js';
import { noteMistakes } from '../services/mistakeNotebook.js';
import { getTashkentDateKey, type DailyQuotaState } from '../services/quotaGuard.js';
import { completeTurn, openTurn } from '../services/talkThread.js';
import type { ChatThreadRecord, UserRecord, UserVocabWordRecord } from '../store/tiloraStore.js';
import { saveOptInTrainingSample } from '../training/datasetCollector.js';
import { HistorySchema, httpError, parseHistoryField, type RouteKit } from './routeKit.js';

const ACCENTS = ['US', 'UK'] as const;
const LANGS = ['uz_latn', 'uz_cyrl', 'ru', 'en'] as const;
const IdParams = z.object({ id: z.string().min(1).max(80) });

/** One message of the learner, spoken or typed, as the clients send it. */
interface TurnRequest {
  audio: Buffer | null;
  mimeType: string;
  textInput: string;
  expectedText: string;
  threadId: string;
  context: string;
  repairTarget: string;
  history: LiveCoachTurnMessage[];
  claimedSec: number;
  targetAccent: AccentTarget;
  uiLang: UiLang;
  optInDataset: boolean;
  skipTts: boolean;
}

const JsonTurn = z.object({
  audioBase64: z.string().min(10).optional(),
  textInput: z.string().max(1000).optional().default(''),
  mimeType: z.string().default('audio/wav'),
  threadId: z.string().max(80).optional().default(''),
  expectedText: z.string().optional().default(''),
  conversationContext: z.string().max(500).optional().default(''),
  repairTarget: z.string().max(300).optional().default(''),
  history: HistorySchema.optional().default([]),
  activeSpeechSec: z.coerce.number().int().min(0).max(180).default(10),
  targetAccent: z.enum(ACCENTS).optional(),
  uiLang: z.enum(LANGS).optional(),
  optInDataset: z.boolean().optional().default(false),
  skipTts: z.boolean().optional().default(false),
});

async function readTurnRequest(req: FastifyRequest, user: UserRecord): Promise<TurnRequest> {
  let turn: TurnRequest;
  if (req.isMultipart()) {
    let audio: Buffer | null = null;
    let mimeType = 'audio/wav';
    const fields: Record<string, string> = {};
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        if (part.fieldname !== 'audio') continue;
        audio = await part.toBuffer(); // Held strictly in RAM
        mimeType = part.mimetype || mimeType;
      } else {
        fields[part.fieldname] = String(part.value);
      }
    }
    const pick = <T extends string>(list: readonly T[], value: string | undefined, or: T): T =>
      list.find((item) => item === value) ?? or;
    turn = {
      audio,
      mimeType,
      textInput: (fields.textInput ?? '').slice(0, 1000).trim(),
      expectedText: fields.expectedText ?? '',
      threadId: (fields.threadId ?? '').slice(0, 80),
      context: (fields.conversationContext ?? '').slice(0, 500),
      repairTarget: (fields.repairTarget ?? '').slice(0, 300),
      history: fields.historyJson ? parseHistoryField(fields.historyJson) : [],
      claimedSec: Math.max(0, Math.min(180, Number(fields.activeSpeechSec) || 0)),
      targetAccent: pick(ACCENTS, fields.targetAccent, user.targetAccent),
      uiLang: pick(LANGS, fields.uiLang, user.uiLang),
      optInDataset: fields.optInDataset === 'true',
      skipTts: fields.skipTts === 'true',
    };
  } else {
    const body = JsonTurn.parse(req.body);
    turn = {
      audio: body.audioBase64 ? Buffer.from(body.audioBase64, 'base64') : null,
      mimeType: body.mimeType,
      textInput: body.textInput.trim(),
      expectedText: body.expectedText,
      threadId: body.threadId,
      context: body.conversationContext,
      repairTarget: body.repairTarget,
      history: body.history,
      claimedSec: body.activeSpeechSec,
      targetAccent: body.targetAccent ?? user.targetAccent,
      uiLang: body.uiLang ?? user.uiLang,
      optInDataset: body.optInDataset,
      skipTts: body.skipTts,
    };
  }
  if (turn.audio?.byteLength === 0) turn.audio = null;
  if (!turn.audio && !turn.textInput) throw httpError(400, 'Audio fayl yoki matn topilmadi');
  return turn;
}

export function registerTalkRoutes(app: FastifyInstance, kit: RouteKit): void {
  const { store } = kit;

  /** Reads a message, finds its conversation and charges for it. */
  const prepareTurn = async (req: FastifyRequest) => {
    const user = await kit.requireUser(req);
    const turn = await readTurnRequest(req, user);
    const { audio } = turn;
    try {
      const thread = turn.threadId ? await store.getChatThread(user.id, turn.threadId) : null;
      let earlier: string[] = [];
      let history = turn.history.slice(-RECENT_TALK_LINES);
      let { context } = turn;
      if (thread) {
        // The saved talk is complete, while a client may send only its last lines
        ({ history, earlier } = recallTalk(thread));
        context ||= thread.customContext
          ? `${thread.contextPreset}: ${thread.customContext}`
          : thread.contextPreset;
      }
      // Typed turns stay outside the voice-seconds budget but still cost AI calls
      const seconds = audio ? await kit.measureTurnAudio(audio, turn.mimeType, turn.claimedSec) : 0;
      const quota: DailyQuotaState = audio
        ? await kit.quotaGuard.consumeVoiceSeconds(user.id, user.isPro, seconds)
        : await kit.quotaGuard.consume(user.id, user.isPro, 'textTurnsUsed');
      const charge = {
        quota,
        metric: audio ? ('voiceSecUsed' as const) : ('textTurnsUsed' as const),
        amount: audio ? seconds : 1,
      };
      const personal = await kit.loadPersonalization(user.id);
      const { memory } = personal;
      return {
        user,
        turn,
        thread,
        history,
        earlier,
        context,
        seconds,
        charge,
        personal,
        sessionUuid: createAnonymousSessionUuid(),
        memoryForPrompt: memory && {
          personaSummary: memory.personaSummary,
          knownFacts: memory.knownFacts,
          weaknesses: memory.weaknesses,
          coachDirective: memory.coachDirective,
        },
      };
    } catch (err) {
      audio?.fill(0);
      throw err;
    }
  };
  type Prepared = Awaited<ReturnType<typeof prepareTurn>>;

  const analyse = (
    p: Prepared,
    over: Partial<Parameters<RouteKit['coach']>[0]> = {},
  ): Promise<DualVoiceTurnResult> =>
    kit.coach({
      ...(p.turn.audio
        ? { audioBuffer: p.turn.audio, mimeType: p.turn.mimeType }
        : { textInput: p.turn.textInput }),
      expectedText: p.turn.expectedText || undefined,
      conversationContext: p.context || undefined,
      repairTarget: p.turn.repairTarget || undefined,
      history: p.history,
      earlier: p.earlier,
      cefrLevel: p.user.cefrLevel,
      learnerMemory: p.memoryForPrompt,
      targetVocab: p.personal.targetVocab.map((w) => ({
        word: w.word,
        meaningLocalized: w.meaningLocalized,
      })),
      targetAccent: p.turn.targetAccent,
      uiLang: p.turn.uiLang,
      skipTts: p.turn.skipTts,
      sessionUuid: p.sessionUuid,
      llmFallbackFn: kit.generate,
      ...over,
    });

  /** Keeps a clip for training when the learner agreed. Must run before the clip is wiped. */
  const keepForTraining = async (p: Prepared, { analysis }: DualVoiceTurnResult) => {
    // Without a rating there is nothing to learn from the clip
    if (!p.turn.optInDataset || !p.turn.audio || analysis.intelligibility_pct === null) return;
    const ruleIds = analysis.words
      .filter((w) => w.score < 80) // well said words carry their sound's rule too
      .map((w) => w.uz_rule_id)
      .filter((id): id is number => typeof id === 'number' && id >= 1 && id <= 12);
    await saveOptInTrainingSample({
      baseDir: env.TRAINING_DATA_DIR,
      sessionUuid: p.sessionUuid,
      audioBuffer: p.turn.audio,
      expectedText: p.turn.expectedText,
      heardTranscript: analysis.heard_transcript,
      intendedEnglish: analysis.intended_english,
      uzRuleIds: [...new Set(ruleIds)],
      intelligibilityPct: analysis.intelligibility_pct,
      spokenFeedbackUz: analysis.spoken_feedback_localized,
      nativeDemoPhrase: analysis.native_demo_phrase,
      targetAccent: p.turn.targetAccent,
      uiLang: p.turn.uiLang,
      region: p.user.region ?? undefined,
      cefrLevel: p.user.cefrLevel,
    });
  };

  /** Everything a finished analysis changes: sounds, words, mistakes, level and streak. */
  const recordTurn = async (p: Prepared, result: DualVoiceTurnResult) => {
    const { analysis } = result;
    const hasAudio = p.turn.audio !== null;
    const userId = p.user.id;
    // Typed text has no pronunciation to score
    if (hasAudio) {
      await kit.recordSounds(
        userId,
        analysis.words.flatMap((w) =>
          w.uz_rule_id ? [{ ruleId: w.uz_rule_id, score: w.score }] : [],
        ),
      );
    }

    // Drill sentences and phrases the app suggested are not the learner's own language
    const said = hasAudio ? analysis.heard_transcript : p.turn.textInput;
    const last = p.thread?.turnsJson.at(-1);
    const isOwnLanguage =
      !p.turn.expectedText &&
      isOwnLanguageSample(said, [
        p.turn.repairTarget,
        last?.betterVariant,
        last?.nativeDemoPhrase,
        ...(last?.alternativeVariants ?? []).map((v) => v.english),
        ...(last?.nextReplyIdeas ?? []).map((idea) => idea.english),
      ]);
    // Only what the learner really said is a mistake, and only in their own sentences
    analysis.mistakes = isOwnLanguage ? realMistakes(analysis.mistakes, said, 2) : [];
    await noteMistakes(store, userId, analysis.mistakes, 'talk');

    await store.createConversationSession({
      userId,
      mode: 'FREE_TALK',
      scenarioSlug: 'live-dual-voice-coach',
      llmProvider: result.providers.analyzer,
      accentProvider: `${result.providers.feedbackTts}+${result.providers.englishDemoTts}`,
      activeSpeechSec: p.seconds,
      overallScore: analysis.intelligibility_pct,
      examBandScore: analysis.estimated_cefr,
      feedbackJson: analysis,
    });
    const usedWords = await kit.recordVocabUsage(
      userId,
      `${analysis.heard_transcript} ${analysis.intended_english}`,
      p.personal.allWords,
    );
    const userProgress = await applyUserTurnProgression(store, userId, {
      estimatedCefr: (isOwnLanguage && analysis.estimated_cefr) || undefined,
      intelligibilityPct: (hasAudio ? analysis.intelligibility_pct : null) ?? undefined,
      activeSpeechSec: p.seconds,
      turnStatus: analysis.turn_status,
      vocabBonusCount: usedWords.length,
    });
    return {
      userProgress,
      usedLearnedWords: usedWords.map((w) => ({
        id: w.id,
        word: w.word,
        usageCountInChat: w.usageCountInChat,
      })),
    };
  };

  const threadInfo = (thread: ChatThreadRecord) => ({
    id: thread.id,
    title: thread.title,
    turnsCount: thread.turnsJson.length,
    updatedAt: thread.updatedAt,
  });

  // The whole turn in one answer: partner, corrections and both voices (mobile app)
  app.post('/api/v1/coach/live-voice-turn', async (req) => {
    const p = await prepareTurn(req);
    let result: DualVoiceTurnResult;
    try {
      result = await kit.refundOnFailure(p.user.id, p.charge, () => analyse(p));
      await keepForTraining(p, result);
    } finally {
      p.turn.audio?.fill(0);
    }
    const recorded = await recordTurn(p, result);
    const savedThread = await appendLiveCoachTurnToThread(store, {
      userId: p.user.id,
      threadId: p.turn.threadId || undefined,
      conversationContext: p.context || 'daily_life',
      targetAccent: p.turn.targetAccent,
      analysis: result.analysis,
      latencyMs: result.latencyMs,
      typed: !p.turn.audio,
    });
    return {
      ...result,
      quota: p.charge.quota,
      ...recorded,
      targetVocabWords: p.personal.targetVocab.map((w) => ({
        id: w.id,
        word: w.word,
        meaningLocalized: w.meaningLocalized,
        usageCountInChat: w.usageCountInChat,
      })),
      memorySummary: p.personal.memory?.personaSummary ?? '',
      thread: threadInfo(savedThread),
    };
  });

  /**
   * The same turn as a stream of lines, each sent as soon as it is known: what was heard, the
   * partner's answer, and later the corrections. The partner does not wait for the analysis.
   */
  app.post('/api/v1/coach/turn', async (req, reply) => {
    const p = await prepareTurn(req);
    const lines = new PassThrough();
    const tell = (event: object) => {
      if (!lines.destroyed) lines.write(`${JSON.stringify(event)}\n`);
    };

    const run = async () => {
      const start = performance.now();
      const { audio } = p.turn;
      const spoken = audio
        ? kit
            .transcribe({ audioBuffer: audio, mimeType: p.turn.mimeType, sessionUuid: p.sessionUuid })
            .then((stt) => stt.transcript.trim())
        : Promise.resolve(p.turn.textInput);
      const analysis = analyse(p, {
        analysisOnly: true,
        skipTts: true,
        // When the analyser cannot hear the clip itself, the words are on their way already
        transcribeFallbackFn: async () => ({
          provider: 'groq-whisper',
          transcript: await spoken,
          latencyMs: 0,
          sessionUuid: p.sessionUuid,
        }),
      }).then(
        (result) => ({ result }),
        (error: unknown) => ({ error }),
      );

      const { heard, answer } = await kit.refundOnFailure(p.user.id, p.charge, async () => {
        const words = await spoken.catch(async (err: unknown) => {
          const done = await analysis; // it listens with another service
          if ('result' in done) return done.result.analysis.heard_transcript;
          throw err;
        });
        if (!words) throw new NoSpeechError();
        tell({ type: 'heard', text: words });
        const answered = await replyAsPartner({
          heard: words,
          context: p.context || 'daily_life',
          history: p.history,
          earlier: p.earlier,
          cefrLevel: p.user.cefrLevel,
          targetAccent: p.turn.targetAccent,
          uiLang: p.turn.uiLang,
          memory: p.memoryForPrompt,
          targetWords: p.personal.targetVocab.map((w) => w.word),
          repairTarget: p.turn.repairTarget,
          sessionUuid: p.sessionUuid,
          generate: kit.generate,
        }).catch(async () => {
          // The slower way gives both at once
          const { analysis: full, providers } = await analyse(p, { skipTts: true });
          if (!full.ai_partner_reply) throw httpError(503, 'Suhbatdosh hozir javob bera olmadi.');
          return {
            reply: full.ai_partner_reply,
            ideas: full.next_reply_ideas,
            provider: providers.analyzer,
          };
        });
        return { heard: words, answer: answered };
      });

      const { thread, turnId } = await openTurn(store, {
        userId: p.user.id,
        threadId: p.thread?.id,
        context: p.context || 'daily_life',
        targetAccent: p.turn.targetAccent,
        heard,
        answer,
        typed: !audio,
      });
      tell({
        type: 'reply',
        turnId,
        text: answer.reply,
        ideas: answer.ideas,
        thread: threadInfo(thread),
        quota: p.charge.quota,
        latencyMs: Math.round(performance.now() - start),
      });

      const done = await analysis;
      if ('error' in done) {
        console.warn('[Talk] Tahlil olinmadi:', done.error instanceof Error ? done.error.message : done.error);
        // The learner did speak today, even if nobody could look at the language
        const userProgress = await applyUserTurnProgression(store, p.user.id, {
          activeSpeechSec: p.seconds,
        });
        tell({ type: 'analysis', turnId, analysis: null, userProgress, usedLearnedWords: [] });
        return;
      }
      await keepForTraining(p, done.result);
      const recorded = await recordTurn(p, done.result);
      await completeTurn(store, {
        userId: p.user.id,
        threadId: thread.id,
        turnId,
        analysis: done.result.analysis,
        latencyMs: Math.round(performance.now() - start),
      });
      tell({ type: 'analysis', turnId, analysis: done.result.analysis, ...recorded });
    };

    void run()
      .catch((err: Error & { statusCode?: number; publicCode?: string }) => {
        const status = err.statusCode ?? 500;
        tell({
          type: 'error',
          status,
          error: err.publicCode ?? (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR'),
          message: err.message,
        });
      })
      .finally(() => {
        p.turn.audio?.fill(0);
        lines.end();
      });
    return reply
      .type('application/x-ndjson; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .header('X-Accel-Buffering', 'no')
      .send(lines);
  });

  app.post('/api/v1/coach/explain', async (req) => {
    const user = await kit.requireUser(req);
    const body = z
      .object({
        said: z.string().trim().min(1).max(500),
        better: z.string().trim().min(1).max(500),
        question: z.string().trim().max(300).default(''),
      })
      .parse(req.body ?? {});
    const quota = await kit.quotaGuard.consume(user.id, user.isPro, 'textTurnsUsed');
    return kit.refundOnFailure(user.id, { quota, metric: 'textTurnsUsed', amount: 1 }, () =>
      explainCorrection({
        ...body,
        cefrLevel: user.cefrLevel,
        uiLang: user.uiLang,
        sessionUuid: createAnonymousSessionUuid(),
        generate: kit.generate,
      }),
    );
  });

  app.post('/api/v1/coach/conversations/:id/summary', async (req) => {
    const user = await kit.requireUser(req);
    const { id } = IdParams.parse(req.params);
    const thread = await store.getChatThread(user.id, id);
    if (!thread) throw httpError(404, 'Suhbat topilmadi.', 'THREAD_NOT_FOUND');
    const turnsCount = thread.turnsJson.length;
    if (thread.summary && thread.summary.turnsCount === turnsCount) {
      return { summary: thread.summary };
    }
    const lines = thread.turnsJson.flatMap((turn): LiveCoachTurnMessage[] => [
      ...(turn.heardText ? [{ role: 'user' as const, text: turn.heardText }] : []),
      ...(turn.aiReply ? [{ role: 'ai' as const, text: turn.aiReply }] : []),
    ]);
    if (lines.filter((line) => line.role === 'user').length < 2) {
      throw httpError(422, 'Xulosa uchun suhbat juda qisqa.', 'TALK_TOO_SHORT');
    }
    const quota = await kit.quotaGuard.consume(user.id, user.isPro, 'textTurnsUsed');
    const written = await kit.refundOnFailure(
      user.id,
      { quota, metric: 'textTurnsUsed', amount: 1 },
      () =>
        summarizeTalk({
          context: thread.customContext
            ? `${thread.contextPreset}: ${thread.customContext}`
            : thread.contextPreset,
          lines,
          cefrLevel: user.cefrLevel,
          uiLang: user.uiLang,
          sessionUuid: createAnonymousSessionUuid(),
          generate: kit.generate,
        }),
    );
    const summary = { ...written, turnsCount };
    await noteMistakes(store, user.id, summary.mistakes, 'talk');
    await store.upsertChatThread({ id, userId: user.id, summary });
    return { summary };
  });

  /** Keeps a word or phrase the learner chose. Its meaning is looked up unless it is given. */
  app.post('/api/v1/vocab/words', async (req) => {
    const user = await kit.requireUser(req);
    const body = z
      .object({
        text: z
          .string()
          .trim()
          .min(1)
          .max(120)
          .regex(/[a-z]/i, 'Inglizcha so‘z yozing'),
        meaning: z.string().trim().max(200).default(''),
        context: z.string().trim().max(400).default(''),
      })
      .parse(req.body ?? {});
    const text = body.text.replace(/\s+/g, ' ').replace(/^["'“‘(]+|["'”’).,!?;:]+$/g, '') || body.text;
    const known = (await store.listVocabWords(user.id)).find(
      (word) => word.word.toLowerCase() === text.toLowerCase(),
    );
    if (known) return { word: known, added: false };

    const described = body.meaning
      ? null
      : await kit.quotaGuard.consume(user.id, user.isPro, 'vocabAiUsed').then(() =>
          describePhrase({
            text,
            context: body.context,
            uiLang: user.uiLang,
            sessionUuid: createAnonymousSessionUuid(),
            generate: kit.generate,
          }),
        );
    const word: UserVocabWordRecord = await store.upsertVocabWord({
      userId: user.id,
      assignedDate: getTashkentDateKey(),
      word: text,
      source: 'own',
      ipa: described?.ipa ?? '',
      partOfSpeech: described?.part_of_speech ?? 'phrase',
      cefrLevel: described?.cefr ?? user.cefrLevel,
      topic: 'own',
      meaningLocalized: body.meaning || described?.meaning || '',
      examplesJson: described?.example
        ? [{ english: described.example.english, localized: described.example.meaning }]
        : body.context
          ? [{ english: body.context, localized: '' }]
          : [],
    });
    return { word, added: true };
  });
}

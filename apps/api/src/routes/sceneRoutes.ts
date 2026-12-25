import type { SessionMode } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { matchesSharedSecret } from '../auth/sharedSecret.js';
import { env } from '../config/env.js';
import { parseCefrEstimate, type CefrLevel } from '../domain/cefrProgress.js';
import { estimateSpeechSecFromText, isOwnLanguageSample } from '../domain/learnerText.js';
import type { AccentTarget, UiLang } from '../domain/phonetics.js';
import { reachedGoals, sceneOfCatalog, sceneOfOwn, type Scene } from '../domain/scenes.js';
import { parseJsonClean } from '../integrations/jsonExtractor.js';
import { makeScene } from '../integrations/sceneMaker.js';
import { selectLlmBufferPolicy, selectProAudioTier } from '../integrations/smartCostRouter.js';
import { NoSpeechError } from '../integrations/sttRouter.js';
import {
  buildExamExaminerPrompt,
  buildRoleplayPrompt,
  type DialogueLine,
} from '../prompts/tiloraPrompts.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import { applyUserTurnProgression } from '../services/accountService.js';
import { creditHomework, isGivenScene } from '../services/homework.js';
import type { DailyQuotaState } from '../services/quotaGuard.js';
import { findScene } from '../services/sceneBook.js';
import type { UserRecord, UserVocabWordRecord } from '../store/tiloraStore.js';
import {
  HistorySchema,
  httpError,
  parseHistoryField,
  readClip,
  sentClip,
  type RouteKit,
} from './routeKit.js';

const ACCENTS = ['US', 'UK'] as const;
const LANGS = ['uz_latn', 'uz_cyrl', 'ru', 'en'] as const;
const MODES = ['FREE_TALK', 'ROLEPLAY', 'DTM_CEFR', 'IELTS', 'DISPATCH', 'VISA'] as const;
const OWN_SCENES_KEPT = 20;

const TurnBody = z.object({
  scenarioSlug: z.string().min(1).max(80),
  userUtterance: z.string().min(1).max(2000),
  activeSpeechSec: z.coerce.number().int().min(0).max(600).default(15),
  targetAccent: z.enum(ACCENTS).optional(),
  uiLang: z.enum(LANGS).optional(),
  history: HistorySchema.optional().default([]),
  goalsDone: z.array(z.string().max(8)).max(10).optional().default([]),
});

const fieldOf = (llmJson: string, name: string): unknown => {
  try {
    return (parseJsonClean(llmJson) as Record<string, unknown> | null)?.[name];
  } catch {
    return undefined;
  }
};

/** Whether an answer can be shown; otherwise the next provider is asked. */
function isUsable(raw: string): boolean {
  const reply = fieldOf(raw, 'reply');
  return typeof reply === 'string' && reply.trim().length > 0;
}

/** Removes code fences and `<think>` blocks some models add, so clients can `JSON.parse` it. */
function cleanJson(raw: string): string {
  try {
    return JSON.stringify(parseJsonClean(raw));
  } catch {
    return raw;
  }
}

/** CEFR rating the AI gave a message, if the message is enough to rate at all. */
const readCefr = (llmJson: string, said: string): CefrLevel | undefined =>
  isOwnLanguageSample(said) ? parseCefrEstimate(fieldOf(llmJson, 'estimated_cefr')) : undefined;

/** Role-plays and exam parts: the catalogue, the learner's own scenes, and the turns of a scene. */
export function registerSceneRoutes(app: FastifyInstance, kit: RouteKit): void {
  const { store } = kit;

  const openScene = async (user: UserRecord, slug: string): Promise<Scene> => {
    const scene = await findScene(store, user.id, slug);
    if (!scene) throw httpError(404, `Ssenariy topilmadi: ${slug}`);
    const isOpen =
      user.isPro || scene.isFreeTier || (await isGivenScene(store, user.id, scene.slug));
    if (!isOpen) {
      throw httpError(403, 'Bu ssenariy Pro obunasida ochiladi.');
    }
    return scene;
  };

  interface Turn {
    user: UserRecord;
    scene: Scene;
    said: string;
    history: DialogueLine[];
    goalsDone: string[];
    targetAccent: AccentTarget;
    uiLang: UiLang;
    sessionUuid: string;
  }

  /** What the other person answers, and which goals the learner has reached by now. */
  const answer = async ({ user, scene, said, history, ...turn }: Turn) => {
    const { memory, allWords, targetVocab } = await kit.loadPersonalization(user.id);
    const isExam = scene.mode === 'IELTS' || scene.mode === 'DTM_CEFR';
    const title = scene.titleJson.en ?? scene.slug;
    const prompt = isExam
      ? buildExamExaminerPrompt({
          examType: scene.mode === 'IELTS' ? 'IELTS' : 'DTM_CEFR',
          title,
          description: scene.descriptionJson.en,
          tasks: scene.missionTasks,
          uiLang: turn.uiLang,
          personaPrompt: scene.personaPrompt,
          history,
          transcript: said,
        })
      : buildRoleplayPrompt({
          targetAccent: turn.targetAccent,
          cefrLevel: user.cefrLevel,
          scenarioTitle: title,
          scenarioTasks: scene.missionTasks,
          personaPrompt: scene.personaPrompt,
          goals: scene.goals,
          goalsDone: turn.goalsDone,
          history,
          userUtterance: said,
          learnerMemorySummary: memory?.personaSummary,
          targetVocabWords: targetVocab.map((w) => w.word),
        });
    const llm = await kit.generate(prompt.userPrompt, 'en_roleplay', {
      systemInstruction: prompt.systemInstruction,
      jsonMode: true,
      sessionUuid: turn.sessionUuid,
      allowUntrustedRelays: !memory,
      validateOutput: isUsable,
      preferTier: selectLlmBufferPolicy({
        isPro: user.isPro,
        workload: isExam ? 'exam' : 'roleplay',
      }),
    });
    const goalsDone = reachedGoals(scene, turn.goalsDone, fieldOf(llm.data, 'goals_done'));
    return { llm, allWords, goalsDone };
  };

  /** Counts the turn and puts together what the client needs. */
  const finish = async (params: {
    user: UserRecord;
    scene: Scene;
    said: string;
    seconds: number;
    quota: DailyQuotaState;
    accentProvider: string;
    feedbackJson: unknown;
    answered: Awaited<ReturnType<typeof answer>>;
  }) => {
    const { user, scene, said, seconds } = params;
    const { llm, goalsDone } = params.answered;
    const allWords: UserVocabWordRecord[] = params.answered.allWords;
    await store.createConversationSession({
      userId: user.id,
      mode: scene.mode,
      scenarioSlug: scene.slug,
      llmProvider: llm.provider,
      accentProvider: params.accentProvider,
      activeSpeechSec: seconds,
      feedbackJson: params.feedbackJson,
    });
    if (goalsDone.length > 0) {
      const score = (goalsDone.length / scene.goals.length) * 100;
      await creditHomework(store, user.id, { kind: 'scene', slug: scene.slug, score });
    }
    const usedWords = await kit.recordVocabUsage(user.id, said, allWords);
    const userProgress = await applyUserTurnProgression(store, user.id, {
      estimatedCefr: readCefr(llm.data, said),
      activeSpeechSec: seconds,
      turnStatus: 'continue_chat',
      vocabBonusCount: usedWords.length,
    });
    return {
      provider: llm.provider,
      latencyMs: llm.latencyMs,
      responseRaw: cleanJson(llm.data),
      goalsDone,
      quota: params.quota,
      userProgress,
      usedLearnedWords: usedWords.map((w) => ({
        id: w.id,
        word: w.word,
        usageCountInChat: w.usageCountInChat,
      })),
    };
  };

  app.get('/api/v1/scenarios', async (req) => {
    const { mode } = z.object({ mode: z.enum(MODES).optional() }).parse(req.query);
    const scenarios = await store.listScenarios(mode as SessionMode | undefined);
    const own = req.headers.authorization
      ? await store.listOwnScenes((await kit.requireAuth(req)).sub)
      : [];
    return { scenarios: scenarios.map(sceneOfCatalog), own: own.map(sceneOfOwn) };
  });

  /** Makes a role-play out of a conversation the learner is going to have. */
  app.post('/api/v1/scenes', async (req) => {
    const user = await kit.requireUser(req);
    const { request } = z
      .object({ request: z.string().trim().min(8).max(400) })
      .parse(req.body ?? {});
    const quota = await kit.quotaGuard.consume(user.id, user.isPro, 'textTurnsUsed');
    const made = await kit.refundOnFailure(
      user.id,
      { quota, metric: 'textTurnsUsed', amount: 1 },
      async () => {
        const scene = await makeScene({
          request,
          cefrLevel: user.cefrLevel,
          uiLang: user.uiLang,
          sessionUuid: createAnonymousSessionUuid(),
          generate: kit.generate,
        });
        if (!scene) {
          throw httpError(422, 'Bundan suhbat tuzib bo‘lmadi. Boshqacha yozing.', 'SCENE_REFUSED');
        }
        return scene;
      },
    );
    const saved = await store.createOwnScene(user.id, { request, scene: made });
    for (const old of (await store.listOwnScenes(user.id)).slice(OWN_SCENES_KEPT)) {
      await store.deleteOwnScene(user.id, old.id);
    }
    return { scene: sceneOfOwn(saved) };
  });

  app.delete('/api/v1/scenes/:id', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const { id } = z.object({ id: z.string().min(1).max(60) }).parse(req.params);
    if (!(await store.deleteOwnScene(sub, id))) {
      throw httpError(404, 'Vaziyat topilmadi.', 'SCENE_NOT_FOUND');
    }
    // Its conversation cannot be opened without it
    for (const thread of await store.listChatThreads(sub, 'roleplay', 100)) {
      if (thread.contextPreset === `own:${id}`) await store.deleteChatThread(sub, thread.id);
    }
    return { deleted: true };
  });

  app.post('/api/v1/chat/turn', async (req) => {
    const user = await kit.requireUser(req);
    const body = TurnBody.parse(req.body);
    const scene = await openScene(user, body.scenarioSlug);
    const said = body.userUtterance;
    const seconds = Math.max(body.activeSpeechSec, estimateSpeechSecFromText(said));
    const quota = await kit.quotaGuard.consumeVoiceSeconds(user.id, user.isPro, seconds);
    const answered = await kit.refundOnFailure(
      user.id,
      { quota, metric: 'voiceSecUsed', amount: seconds },
      () =>
        answer({
          user,
          scene,
          said,
          history: body.history,
          goalsDone: body.goalsDone,
          targetAccent: body.targetAccent ?? user.targetAccent,
          uiLang: body.uiLang ?? user.uiLang,
          sessionUuid: createAnonymousSessionUuid(),
        }),
    );
    const { tier } = selectProAudioTier({
      monthlyStandardSecUsed: 0,
      monthlyUltraLiveSecUsed: 0,
      mode: scene.mode,
      isPro: user.isPro,
    });
    const done = await finish({
      user,
      scene,
      said,
      seconds,
      quota,
      accentProvider: tier,
      feedbackJson: answered.llm.data,
      answered,
    });
    return { ...done, routingTier: tier };
  });

  app.post('/api/v1/chat/voice-turn', async (req) => {
    const user = await kit.requireUser(req);
    const { audio, mimeType, fields } = await readClip(req, (sent) =>
      sentClip(kit, user.id, sent),
    );
    try {
      const scene = await openScene(user, fields.scenarioSlug || 'dispatch-rate-negotiation');
      const claimed = Math.max(1, Math.min(300, Number(fields.activeSpeechSec) || 10));
      const seconds = await kit.measureTurnAudio(audio, mimeType, claimed);
      const quota = await kit.quotaGuard.consumeVoiceSeconds(user.id, user.isPro, seconds);
      const { stt, answered } = await kit.refundOnFailure(
        user.id,
        { quota, metric: 'voiceSecUsed', amount: seconds },
        async () => {
          const sessionUuid = createAnonymousSessionUuid();
          const stt = await kit.transcribe({ audioBuffer: audio, mimeType, sessionUuid });
          audio.fill(0);
          if (!stt.transcript.trim()) throw new NoSpeechError();
          const answered = await answer({
            user,
            scene,
            said: stt.transcript,
            history: fields.historyJson ? parseHistoryField(fields.historyJson) : [],
            goalsDone: (fields.goalsDone ?? '').split(',').filter(Boolean).slice(0, 10),
            targetAccent: ACCENTS.find((it) => it === fields.targetAccent) ?? user.targetAccent,
            uiLang: LANGS.find((it) => it === fields.uiLang) ?? user.uiLang,
            sessionUuid,
          });
          return { stt, answered };
        },
      );
      const done = await finish({
        user,
        scene,
        said: stt.transcript,
        seconds,
        quota,
        accentProvider: stt.provider,
        feedbackJson: { transcript: stt.transcript, reply: answered.llm.data },
        answered,
      });
      return { transcript: stt.transcript, sttProvider: stt.provider, ...done };
    } finally {
      audio.fill(0);
    }
  });

  /** The same for the Go voice gateway, which calls this over the private network. */
  app.post('/api/v1/internal/voice-turn', async (req, reply) => {
    if (
      !matchesSharedSecret(req.headers['x-internal-gateway-secret'], env.INTERNAL_GATEWAY_SECRET)
    ) {
      return reply.status(403).send({ error: 'FORBIDDEN_GATEWAY' });
    }
    const body = z
      .object({
        userId: z.string(),
        /** From the token the gateway checked: only its signature, not whether it was revoked. */
        sessionVersion: z.number().int().min(0).default(0),
        scenarioSlug: z.string().default('free-talk-daily'),
        audioBase64: z.string().min(10),
        mimeType: z.string().default('audio/wav'),
        activeSpeechSec: z.coerce.number().int().min(1).max(180).default(10),
        targetAccent: z.enum(ACCENTS).default('US'),
        history: HistorySchema.optional().default([]),
      })
      .parse(req.body);

    const user = await kit.loadUser(body.userId);
    if (!user || user.sessionVersion !== body.sessionVersion) {
      return reply
        .status(401)
        .send({ error: 'SESSION_ENDED', message: 'Sessiya tugagan, iltimos qayta kiring.' });
    }

    const sessionUuid = createAnonymousSessionUuid();
    const audio = Buffer.from(body.audioBase64, 'base64');
    let seconds = 0;
    let stt: Awaited<ReturnType<RouteKit['transcribe']>>;
    try {
      // The gateway only pre-checks a cached copy of the quota; the charge is made here
      seconds = await kit.measureTurnAudio(audio, body.mimeType, body.activeSpeechSec);
      const quota = await kit.quotaGuard.consumeVoiceSeconds(user.id, user.isPro, seconds);
      stt = await kit.refundOnFailure(
        user.id,
        { quota, metric: 'voiceSecUsed', amount: seconds },
        async () => {
          const res = await kit.transcribe({
            audioBuffer: audio,
            mimeType: body.mimeType,
            sessionUuid,
          });
          if (!res.transcript.trim()) throw new NoSpeechError();
          return res;
        },
      );
    } finally {
      audio.fill(0);
    }

    const scene =
      (await findScene(store, user.id, body.scenarioSlug)) ??
      (await findScene(store, user.id, 'free-talk-daily'));
    const prompt = buildRoleplayPrompt({
      targetAccent: body.targetAccent,
      cefrLevel: user.cefrLevel,
      scenarioTitle: scene?.titleJson.en ?? 'Everyday Conversation',
      scenarioTasks: scene?.missionTasks ?? 'Keep the conversation flowing naturally.',
      personaPrompt: scene?.personaPrompt,
      history: body.history,
      userUtterance: stt.transcript,
    });
    const llm = await kit.generate(prompt.userPrompt, 'en_roleplay', {
      systemInstruction: prompt.systemInstruction,
      jsonMode: true,
      sessionUuid,
      allowUntrustedRelays: true, // this prompt carries no learner memory
      preferTier: selectLlmBufferPolicy({ isPro: user.isPro, workload: 'live_voice' }),
    });
    const told = fieldOf(llm.data, 'reply');
    const replyText = typeof told === 'string' && told ? told : llm.data;
    const hints = fieldOf(llm.data, 'hints') ?? null;

    const tts = await kit.speakTo(user.id, {
      text: replyText,
      targetAccent: body.targetAccent,
      speaker: scene?.speaker,
    });
    await store.createConversationSession({
      userId: user.id,
      mode: scene?.mode ?? 'FREE_TALK',
      scenarioSlug: scene?.slug ?? 'free-talk-daily',
      llmProvider: llm.provider,
      accentProvider: stt.provider,
      activeSpeechSec: seconds,
      feedbackJson: { transcript: stt.transcript, replyText, hints },
    });
    return {
      transcript: stt.transcript,
      sttProvider: stt.provider,
      llmProvider: llm.provider,
      ttsProvider: tts.provider,
      replyText,
      hints,
      audioBase64: tts.audioBuffer.toString('base64'),
      audioMimeType: tts.mimeType,
    };
  });
}

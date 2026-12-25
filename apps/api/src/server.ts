import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import type { SessionMode } from '@prisma/client';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { normalizeEmail, parseLoginIdentifier, verifyPassword } from './auth/passwordAuth.js';
import {
  isPasswordResetTokenValid,
  readPasswordResetUserId,
  signPasswordResetToken,
} from './auth/passwordReset.js';
import { matchesSharedSecret } from './auth/sharedSecret.js';
import {
  verifyTelegramInitData,
  verifyTiloraToken,
  type TiloraTokenClaims,
} from './auth/telegramAuth.js';
import { isSilentWav, MAX_AUDIO_TURN_SEC, measureAudioSeconds } from './audio/ramTranscoder.js';
import {
  dispatchTelegramActions,
  handleTelegramUpdate,
  type TelegramUpdate,
} from './bot/telegramBot.js';
import { env, getActiveGeminiKey } from './config/env.js';
import { parseCefrEstimate, type CefrLevel } from './domain/cefrProgress.js';
import { isExamDate } from './domain/dailyPlan.js';
import { estimateSpeechSecFromText, isOwnLanguageSample } from './domain/learnerText.js';
import { realMistakes } from './domain/mistakes.js';
import {
  pickTestSentences,
  UZBEK_L1_RULES,
  type AccentTarget,
  type UiLang,
} from './domain/phonetics.js';
import { averageByRule, type RuleScore } from './domain/sounds.js';
import { recallTalk, RECENT_TALK_LINES } from './domain/talkMemory.js';
import {
  analyzeAccent,
  rateVoice,
  type AccentAnalysisResult,
} from './integrations/accentAnalyzer.js';
import { isAzureF0Configured } from './integrations/azureF0.js';
import { parseJsonClean } from './integrations/jsonExtractor.js';
import {
  computeSm2ReviewUpdate,
  detectLearnedWordsUsedInText,
  generateDailyVocabularyBatch,
  generateTenSentencesForWord,
  isVocabWordDueToday,
  selectActiveTargetVocabForChat,
} from './domain/vocabEngine.js';
import {
  analyzeAndUpdateLearnerMemory,
  triggerBackgroundMemoryAnalysis,
} from './integrations/learnerMemoryAi.js';
import {
  runDualVoiceCoachTurn,
  synthesizeLocalizedCoachVoice,
  type DualVoiceTurnResult,
} from './integrations/liveVoiceCoach.js';
import { selectLlmBufferPolicy, selectProAudioTier } from './integrations/smartCostRouter.js';
import { NoSpeechError, transcribeWithFallback } from './integrations/sttRouter.js';
import { synthesizeWithFallback } from './integrations/ttsRouter.js';
import {
  generateWithFallback,
  getLlmProvidersStatusSnapshot,
} from './integrations/zeroBudgetRouter.js';
import { audioProviderCooldown, llmProviderCooldown } from './integrations/providerCooldown.js';
import { buildExamExaminerPrompt, buildRoleplayPrompt } from './prompts/tiloraPrompts.js';
import { registerCoachRoutes } from './routes/coachRoutes.js';
import { registerExamRoutes } from './routes/examRoutes.js';
import type { RouteKit } from './routes/routeKit.js';
import {
  createAnonymousSessionUuid,
  registerPiiIdentity,
  runWithPiiVault,
} from './security/piiFilter.js';
import {
  appendLiveCoachTurnToThread,
  applyUserTurnProgression,
  buildAuthSessionResponse,
  serializePublicUser,
} from './services/accountService.js';
import { AttemptLimiter } from './services/attemptLimiter.js';
import { buildB2BStudentsCsv, type StudentSpeakingRow } from './services/b2bTeachers.js';
import { buildPasswordResetMail, createMailer, type SendMail } from './services/mailer.js';
import { noteMistakes } from './services/mistakeNotebook.js';
import {
  getTashkentDateKey,
  QuotaExceededError,
  type DailyQuotaState,
  type QuotaGuard,
} from './services/quotaGuard.js';
import type {
  AccountAuthState,
  TiloraStore,
  UserRecord,
  UserVocabWordRecord,
} from './store/tiloraStore.js';
import { saveOptInTrainingSample } from './training/datasetCollector.js';

export interface ServerDeps {
  store: TiloraStore;
  quotaGuard: QuotaGuard;
  attemptLimiter?: AttemptLimiter;
  analyzeAccentFn?: typeof analyzeAccent;
  runDualVoiceCoachFn?: typeof runDualVoiceCoachTurn;
  synthesizeUzFn?: typeof synthesizeLocalizedCoachVoice;
  transcribeFn?: typeof transcribeWithFallback;
  synthesizeFn?: typeof synthesizeWithFallback;
  generateLlmFn?: typeof generateWithFallback;
  analyzeMemoryFn?: typeof analyzeAndUpdateLearnerMemory;
  measureAudioFn?: typeof measureAudioSeconds;
  rateVoiceFn?: typeof rateVoice;
  /** `null` turns password recovery by email off. */
  sendMail?: SendMail | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    authClaims?: TiloraTokenClaims;
  }
}

const AuthTelegramBody = z.object({
  initData: z.string().min(10),
});

/** Earlier dialogue lines sent by the client; long lines are shortened instead of rejected. */
const HistorySchema = z.array(
  z.object({
    role: z.enum(['user', 'ai']),
    text: z.string().transform((text) => text.slice(0, 1000)),
  }),
);

function parseHistoryField(raw: unknown): z.infer<typeof HistorySchema> {
  try {
    return HistorySchema.parse(JSON.parse(String(raw)));
  } catch {
    return [];
  }
}

const ChatTurnBody = z.object({
  scenarioSlug: z.string().min(1),
  userUtterance: z.string().min(1).max(2000),
  activeSpeechSec: z.coerce.number().int().min(0).max(600).default(15),
  targetAccent: z.enum(['US', 'UK']).optional(),
  uiLang: z.enum(['uz_latn', 'uz_cyrl', 'ru', 'en']).optional(),
  history: HistorySchema.optional().default([]),
});

const TtsSpeakBody = z.object({
  text: z.string().min(1).max(500),
  targetAccent: z.enum(['US', 'UK']).default('US'),
  speed: z.coerce.number().min(0.6).max(1.6).default(1.0),
  cacheStatic: z.boolean().default(true),
});

const WaitlistBody = z.object({
  desiredPlan: z.enum(['UZ_WEEKLY', 'UZ_MONTHLY', 'UZ_3M', 'UZ_YEARLY']).default('UZ_MONTHLY'),
  note: z.string().max(240).optional(),
});

const AvatarUrlSchema = z
  .string()
  .max(350_000)
  .refine(
    (v) =>
      v.startsWith('data:image/png;base64,') ||
      v.startsWith('data:image/jpeg;base64,') ||
      v.startsWith('data:image/webp;base64,') ||
      v.startsWith('data:image/gif;base64,') ||
      v.startsWith('https://') ||
      v.startsWith('http://'),
    'Rasm formati PNG, JPEG, WebP yoki HTTPS havola bo‘lishi kerak',
  );

const NewPasswordSchema = z.string().min(6).max(100);

const RegisterBody = z.object({
  username: z.string().min(3).max(32),
  email: z.string().email().optional().or(z.literal('')),
  displayName: z.string().min(1).max(60),
  password: NewPasswordSchema,
  uiLang: z.enum(['uz_latn', 'uz_cyrl', 'ru', 'en']).default('uz_latn'),
  targetAccent: z.enum(['US', 'UK']).default('US'),
  learningGoal: z.string().min(1).max(32).default('IELTS'),
  avatarUrl: AvatarUrlSchema.nullable().optional(),
  enablePro: z.boolean().optional(),
});

const LOGIN_LIMITS = {
  accountFromOneIp: { max: 5, windowSec: 15 * 60 },
  accountFromAnywhere: { max: 30, windowSec: 60 * 60 },
  anyAccountFromOneIp: { max: 100, windowSec: 15 * 60 },
};
/** High enough for a whole class registering from one school network. */
const REGISTER_LIMIT = { maxPerIp: 60, windowSec: 60 * 60 };

/** Letters are sent to addresses strangers type in, so both sides are limited. */
const FORGOT_PASSWORD_LIMITS = {
  oneIp: { max: 20, windowSec: 60 * 60 },
  oneEmail: { max: 3, windowSec: 60 * 60 },
};
const RESET_PASSWORD_LIMIT = { maxPerIp: 30, windowSec: 15 * 60 };
/** Wrong passwords typed inside an open session, e.g. on a phone somebody left unlocked. */
const CONFIRM_PASSWORD_LIMIT = { max: 5, windowSec: 15 * 60 };

const LoginBody = z.object({
  identifier: z.string().min(2).max(120),
  password: z.string().min(1).max(100),
});

const UpdateProfileBody = z.object({
  displayName: z.string().min(1).max(60).optional(),
  avatarUrl: AvatarUrlSchema.nullable().optional(),
  uiLang: z.enum(['uz_latn', 'uz_cyrl', 'ru', 'en']).optional(),
  targetAccent: z.enum(['US', 'UK']).optional(),
  learningGoal: z.string().min(1).max(32).optional(),
  examDate: z
    .string()
    .refine((date) => isExamDate(date, getTashkentDateKey()), 'Sana noto‘g‘ri')
    .nullable()
    .optional(),
});

const UpsertThreadBody = z.object({
  id: z.string().min(1).max(80).optional(),
  kind: z.enum(['live_coach', 'roleplay']).default('live_coach'),
  title: z.string().min(1).max(120),
  contextPreset: z.string().min(1).max(80).default('daily_life'),
  customContext: z.string().max(400).default(''),
  targetAccent: z.enum(['US', 'UK']).default('US'),
  pendingRepair: z.string().max(300).default(''),
  upgradesCount: z.coerce.number().int().min(0).default(0),
  repairsFixedCount: z.coerce.number().int().min(0).default(0),
  avgIntelligibility: z.coerce.number().min(0).max(100).default(0),
  latestCefr: z.string().min(2).max(4).default('A2'),
  turnsJson: z.array(z.any()).max(40).default([]),
  historyJson: z
    .array(
      z.object({
        role: z.enum(['user', 'ai']),
        text: z.string().max(1500),
      }),
    )
    .max(30)
    .default([]),
});

/** Whether a roleplay/exam answer can be shown; otherwise the next provider is asked. */
function isUsableRoleplayJson(raw: string): boolean {
  try {
    const { reply } = parseJsonClean(raw) as { reply?: unknown };
    return typeof reply === 'string' && reply.trim().length > 0;
  } catch {
    return false;
  }
}

/** Removes code fences and `<think>` blocks some models add, so clients can `JSON.parse` it. */
function normalizeLlmJson(raw: string): string {
  try {
    return JSON.stringify(parseJsonClean(raw));
  } catch {
    return raw;
  }
}

/** CEFR rating the AI gave a roleplay/exam message, if the message is enough to rate at all. */
function readRoleplayCefr(llmJson: string, learnerText: string): CefrLevel | undefined {
  if (!isOwnLanguageSample(learnerText)) return undefined;
  try {
    return parseCefrEstimate(
      (parseJsonClean(llmJson) as { estimated_cefr?: unknown } | null)?.estimated_cefr,
    );
  } catch {
    return undefined;
  }
}

function extractBearer(req: FastifyRequest): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim();
}

export async function buildApp(deps: ServerDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: env.APP_ENV !== 'development' ? true : false,
    bodyLimit: 6 * 1024 * 1024, // 6MB max RAM payload for compressed audio
    trustProxy: (_address: string, hop: number) => hop < env.TRUST_PROXY_HOPS,
  });

  await app.register(cors, {
    origin: env.TMA_ALLOWED_ORIGIN === '*' ? true : env.TMA_ALLOWED_ORIGIN.split(','),
    exposedHeaders: ['X-TTS-Provider', 'X-TTS-Latency-Ms', 'X-TTS-Speed-Applied'],
  });
  await app.register(multipart, {
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  });

  // Everything a request sends to an AI provider shares one set of PII tokens
  app.addHook('preHandler', (_req, _reply, done) => runWithPiiVault(done));

  /** Loads the learner and tells the PII filter whose name must not leave the server. */
  const loadUser = async (userId: string): Promise<UserRecord | null> => {
    const user = await deps.store.getUserById(userId);
    if (user) registerPiiIdentity(user);
    return user;
  };

  const attempts = deps.attemptLimiter ?? new AttemptLimiter();
  const sendMail = deps.sendMail === undefined ? createMailer() : deps.sendMail;

  /** The caller's address, or `null` when it is only the address of a proxy we do not know about. */
  const clientIp = (req: FastifyRequest): string | null => {
    const forwarded = req.headers['x-forwarded-for'] ?? req.headers['cf-connecting-ip'];
    return forwarded && !env.TRUST_PROXY_HOPS ? null : req.ip;
  };

  const tooManyAttempts = (reply: FastifyReply, retryAfterSec: number) =>
    reply
      .header('Retry-After', String(retryAfterSec))
      .status(429)
      .send({
        error: 'TOO_MANY_ATTEMPTS',
        message: `Urinishlar juda ko'p. ${Math.ceil(retryAfterSec / 60)} daqiqadan keyin qayta urinib ko'ring.`,
        retryAfterSec,
      });

  const analyzeFn = deps.analyzeAccentFn ?? analyzeAccent;
  const dualCoachFn = deps.runDualVoiceCoachFn ?? runDualVoiceCoachTurn;
  const uzVoiceFn = deps.synthesizeUzFn ?? synthesizeLocalizedCoachVoice;
  const sttFn = deps.transcribeFn ?? transcribeWithFallback;
  const ttsFn = deps.synthesizeFn ?? synthesizeWithFallback;
  const llmFn = deps.generateLlmFn ?? generateWithFallback;
  const memoryFn = deps.analyzeMemoryFn ?? analyzeAndUpdateLearnerMemory;

  const measureFn = deps.measureAudioFn ?? measureAudioSeconds;

  /** Seconds to charge for an upload. Never trusts the client's own number when audio is readable. */
  const measureTurnAudio = async (audio: Buffer, mimeType: string, claimedSec: number) => {
    const seconds = await measureFn(audio, mimeType, claimedSec);
    if (seconds > MAX_AUDIO_TURN_SEC) {
      const err = new Error(
        `Audio juda uzun (eng ko'pi ${MAX_AUDIO_TURN_SEC} soniya). Qisqaroq gapirib ko'ring.`,
      ) as Error & { statusCode?: number };
      err.statusCode = 413;
      throw err;
    }
    return seconds;
  };

  /** Runs AI work that was already charged, and gives the charge back when it fails. */
  const refundOnFailure = async <T>(
    userId: string,
    charge: {
      quota: DailyQuotaState;
      metric: 'accentTestsUsed' | 'voiceSecUsed' | 'textTurnsUsed';
      amount: number;
    },
    work: () => Promise<T>,
  ): Promise<T> => {
    try {
      return await work();
    } catch (err) {
      await deps.quotaGuard
        .refund(userId, charge.quota.dateKey, charge.metric, charge.amount)
        .catch(() => undefined);
      throw err;
    }
  };

  const scheduleMemoryRefresh = (userId: string) => {
    if (deps.analyzeMemoryFn) {
      void deps.analyzeMemoryFn(deps.store, userId).catch(() => null);
      return;
    }
    if (process.env.VITEST !== 'true') {
      triggerBackgroundMemoryAnalysis(deps.store, userId);
    }
  };

  const loadChatPersonalization = async (userId: string) => {
    const [memory, allWords] = await Promise.all([
      deps.store.getLearnerMemoryProfile(userId),
      deps.store.listVocabWords(userId),
    ]);
    const targetVocab = selectActiveTargetVocabForChat(allWords, 5);
    return { memory, allWords, targetVocab };
  };

  const recordChatVocabUsage = async (
    userId: string,
    spokenText: string,
    allWords: UserVocabWordRecord[],
  ) => {
    const matched = detectLearnedWordsUsedInText(spokenText, allWords);
    const updated =
      matched.length > 0
        ? await deps.store.incrementVocabUsageInChat(
            userId,
            matched.map((w) => w.id),
          )
        : [];
    scheduleMemoryRefresh(userId);
    return updated;
  };

  /** Adds the rated sounds of one clip to the learner's statistics. */
  const recordSounds = async (userId: string, sounds: RuleScore[]) => {
    for (const { ruleId, score } of averageByRule(sounds)) {
      await deps.store.upsertPhonemeStat(userId, ruleId, score);
    }
  };

  const buildDailyVocabPayload = async (userId: string) => {
    const todayKey = getTashkentDateKey();
    const allWords = await deps.store.listVocabWords(userId);
    const todayWords = allWords.filter((w) => w.assignedDate === todayKey);
    const dueWords = allWords.filter((w) => isVocabWordDueToday(w, todayKey));
    const targetForChat = selectActiveTargetVocabForChat(allWords, 5, todayKey);
    return {
      dateKey: todayKey,
      todayWords,
      dueWords,
      allWords: allWords.slice(0, 60),
      targetForChat,
      stats: {
        todayCount: todayWords.length,
        dueTodayCount: dueWords.length,
        dailyTarget: 10,
        learnedCount: allWords.filter((w) => w.status === 'learning' || w.status === 'mastered').length,
        masteredCount: allWords.filter((w) => w.status === 'mastered').length,
        totalChatReuses: allWords.reduce((sum, w) => sum + w.usageCountInChat, 0),
      },
    };
  };

  const unauthorized = (message: string): Error & { statusCode: number } =>
    Object.assign(new Error(message), { statusCode: 401 });

  /** Accepts a token only while its account exists and its session has not been ended. */
  const requireAuth = async (req: FastifyRequest): Promise<TiloraTokenClaims> => {
    const token = extractBearer(req);
    if (!token) throw unauthorized('Authorization Bearer token talab qilinadi');
    let claims: TiloraTokenClaims;
    try {
      claims = verifyTiloraToken(token, env.JWT_SECRET);
    } catch (e) {
      throw unauthorized(e instanceof Error ? e.message : 'Invalid token');
    }
    const account = await deps.store.getAuthState(claims.sub);
    if (!account || account.sessionVersion !== (claims.sv ?? 0)) {
      throw unauthorized('Sessiya tugagan, iltimos qayta kiring.');
    }
    req.authClaims = claims;
    return claims;
  };

  const consumeForUser = async (
    claims: TiloraTokenClaims,
    metric: 'ttsRequestsUsed' | 'vocabAiUsed' | 'memoryAnalysesUsed',
  ): Promise<DailyQuotaState> => {
    const user = await loadUser(claims.sub);
    return deps.quotaGuard.consume(claims.sub, user?.isPro ?? claims.isPro, metric);
  };

  app.setErrorHandler((err: Error & { statusCode?: number; publicCode?: string }, _req, reply) => {
    if (err instanceof QuotaExceededError) {
      return reply.status(429).send({
        error: 'QUOTA_EXCEEDED',
        quotaType: err.quotaType,
        message: err.message,
      });
    }
    if (err instanceof z.ZodError) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        details: err.issues,
      });
    }
    const status = err.statusCode ?? 500;
    return reply.status(status).send({
      error: err.publicCode ?? (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR'),
      message: err.message,
    });
  });

  // 1) Health Check
  app.get('/health', async () => {
    const activeGemini = getActiveGeminiKey(env);
    const llmSnapshot = getLlmProvidersStatusSnapshot();
    const configuredLlm = llmSnapshot.filter((p) => p.status !== 'unconfigured');
    return {
      status: 'ok',
      service: 'tilora-api',
      env: env.APP_ENV,
      bot: `@${env.TELEGRAM_BOT_USERNAME}`,
      providers: {
        gemini: Boolean(activeGemini.key),
        groq: Boolean(env.GROQ_API_KEY),
        cerebras: Boolean(env.CEREBRAS_API_KEY),
        openrouter: Boolean(env.OPENROUTER_API_KEY),
        deepgram: Boolean(env.DEEPGRAM_API_KEY),
        azureF0: isAzureF0Configured(),
        kokoroTts: Boolean(env.KOKORO_TTS_URL),
      },
      llmSummary: {
        totalSupported: llmSnapshot.length,
        configuredCount: configuredLlm.length,
        readyCount: configuredLlm.filter((p) => p.status === 'ready').length,
        coolingDownCount: configuredLlm.filter(
          (p) =>
            p.status === 'cooldown_rpm' ||
            p.status === 'daily_exhausted' ||
            p.status === 'weekly_exhausted',
        ).length,
        creditExhaustedCount: configuredLlm.filter((p) => p.status === 'credit_exhausted').length,
      },
    };
  });

  // 1b) Internal AI Provider Telemetry (secret-free status for all 18 providers)
  app.get('/api/v1/internal/providers/status', async (req, reply) => {
    if (!matchesSharedSecret(req.headers['x-internal-gateway-secret'], env.INTERNAL_GATEWAY_SECRET)) {
      return reply.status(403).send({ error: 'FORBIDDEN_GATEWAY' });
    }

    const llm = getLlmProvidersStatusSnapshot();
    return {
      env: env.APP_ENV,
      llm,
      audioCooldowns: audioProviderCooldown.getAllEntries(),
    };
  });

  // 1c) Reset Cooldown/Exhausted Lock After Credit Top-Up or Key Refresh
  app.post('/api/v1/internal/providers/reset', async (req, reply) => {
    if (!matchesSharedSecret(req.headers['x-internal-gateway-secret'], env.INTERNAL_GATEWAY_SECRET)) {
      return reply.status(403).send({ error: 'FORBIDDEN_GATEWAY' });
    }

    const body = z
      .object({
        provider: z.string().min(1).max(64).optional(),
        scope: z.enum(['llm', 'audio', 'all']).default('all'),
      })
      .parse(req.body ?? {});

    if (body.scope === 'llm' || body.scope === 'all') {
      llmProviderCooldown.clear(body.provider);
    }
    if (body.scope === 'audio' || body.scope === 'all') {
      audioProviderCooldown.clear(body.provider);
    }

    return {
      ok: true,
      cleared: body.provider ?? 'all',
      scope: body.scope,
    };
  });

  // 2) Telegram Mini App Auth (0 so'm SMS Login)
  app.post('/api/v1/auth/telegram', async (req) => {
    const body = AuthTelegramBody.parse(req.body);
    const verified = verifyTelegramInitData(body.initData, env.TELEGRAM_BOT_TOKEN);

    const user = await deps.store.upsertTelegramUser({
      telegramId: verified.telegramId,
      uiLang: verified.inferredUiLang,
      displayName: [verified.user.first_name, verified.user.last_name]
        .filter(Boolean)
        .join(' ')
        .trim(),
      username: verified.user.username,
    });
    return buildAuthSessionResponse(deps.quotaGuard, user);
  });

  // 2b) Development-only browser preview auth (strictly disabled in staging/production)
  app.post('/api/v1/auth/dev', async (req, reply) => {
    if (env.APP_ENV !== 'development') {
      return reply.status(404).send({ error: 'NOT_FOUND' });
    }
    const body = z
      .object({
        uiLang: z.enum(['uz_latn', 'uz_cyrl', 'ru', 'en']).default('uz_latn'),
        demoUserNumber: z.coerce.number().int().min(1).max(999999).default(1001),
        isPro: z.boolean().optional(),
      })
      .parse(req.body ?? {});

    const tgId = BigInt(999_000_000 + body.demoUserNumber);
    let user = await deps.store.upsertTelegramUser({
      telegramId: tgId,
      uiLang: body.uiLang,
      displayName: body.demoUserNumber === 7777 ? 'Samandar PRO QA' : `Learner ${body.demoUserNumber}`,
    });
    const targetPro = body.isPro ?? body.demoUserNumber === 7777;
    if (body.isPro !== undefined || body.demoUserNumber === 7777) {
      await deps.store.setUserPro?.(user.id, targetPro);
      user = (await deps.store.getUserById(user.id)) ?? { ...user, isPro: targetPro };
    }

    return buildAuthSessionResponse(deps.quotaGuard, user);
  });

  // 2c) Account Registration & Login + Persistent Profile & CEFR Progress
  app.post('/api/v1/auth/register', async (req, reply) => {
    const body = RegisterBody.parse(req.body ?? {});
    const ip = clientIp(req);
    if (ip) {
      const { maxPerIp, windowSec } = REGISTER_LIMIT;
      const res = await attempts.hit(`register:ip:${ip}`, maxPerIp, windowSec);
      if (!res.allowed) return tooManyAttempts(reply, res.retryAfterSec);
    }
    const user = await deps.store.createLocalAccount({
      username: body.username,
      email: body.email?.trim() ? body.email : null,
      displayName: body.displayName,
      password: body.password,
      uiLang: body.uiLang,
      targetAccent: body.targetAccent,
      learningGoal: body.learningGoal,
      avatarUrl: body.avatarUrl ?? null,
      isPro: env.APP_ENV === 'development' ? Boolean(body.enablePro) : false,
    });
    return buildAuthSessionResponse(deps.quotaGuard, user);
  });

  app.post('/api/v1/auth/login', async (req, reply) => {
    const body = LoginBody.parse(req.body ?? {});
    const ip = clientIp(req);
    const login = parseLoginIdentifier(body.identifier);
    const account = 'email' in login ? `email:${login.email}` : `user:${login.username}`;
    const fromHereKey = `login:${account}:ip:${ip ?? 'unknown'}`;
    const accountKey = `login:${account}`;

    // Checked one by one: attempts blocked at one address must not use up the account-wide limit,
    // or a single attacker could lock the owner out everywhere
    for (const [key, limit] of [
      [fromHereKey, LOGIN_LIMITS.accountFromOneIp],
      [accountKey, LOGIN_LIMITS.accountFromAnywhere],
      ...(ip ? ([[`login:ip:${ip}`, LOGIN_LIMITS.anyAccountFromOneIp]] as const) : []),
    ] as const) {
      const res = await attempts.hit(key, limit.max, limit.windowSec);
      if (!res.allowed) return tooManyAttempts(reply, res.retryAfterSec);
    }

    const user = await deps.store.authenticateLocalAccount(body.identifier, body.password);
    if (!user) {
      return reply.status(401).send({
        error: 'INVALID_CREDENTIALS',
        message: 'Foydalanuvchi nomi/email yoki parol noto‘g‘ri.',
      });
    }
    await Promise.all([attempts.clear(fromHereKey), attempts.clear(accountKey)]);
    return buildAuthSessionResponse(deps.quotaGuard, user);
  });

  // Password recovery. The answer never tells whether the address belongs to an account.
  app.post('/api/v1/auth/password/forgot', async (req, reply) => {
    const { email } = z.object({ email: z.string().max(120).email() }).parse(req.body ?? {});
    if (!sendMail || !env.TMA_WEB_URL.trim()) {
      return reply.status(503).send({
        error: 'MAIL_NOT_CONFIGURED',
        message: 'Parolni email orqali tiklash hozircha ishlamaydi.',
      });
    }
    const ip = clientIp(req);
    if (ip) {
      const { max, windowSec } = FORGOT_PASSWORD_LIMITS.oneIp;
      const res = await attempts.hit(`forgot:ip:${ip}`, max, windowSec);
      if (!res.allowed) return tooManyAttempts(reply, res.retryAfterSec);
    }

    const sendResetLink = async () => {
      const address = normalizeEmail(email);
      const { max, windowSec } = FORGOT_PASSWORD_LIMITS.oneEmail;
      if (!(await attempts.hit(`forgot:email:${address}`, max, windowSec)).allowed) return;
      const user = await deps.store.findUserByEmail(address);
      if (!user) return;
      const account = await deps.store.getAuthState(user.id);
      if (!account?.passwordHash) return;
      const token = signPasswordResetToken(
        {
          userId: user.id,
          passwordHash: account.passwordHash,
          sessionVersion: account.sessionVersion,
        },
        env.JWT_SECRET,
      );
      await sendMail(buildPasswordResetMail(address, user.uiLang, env.TMA_WEB_URL.trim(), token));
    };
    // Not awaited: the time a letter takes would give away that the account exists
    void sendResetLink().catch((err: unknown) => {
      console.error('[Mailer] Tiklash xati yuborilmadi:', err instanceof Error ? err.message : err);
    });
    return { ok: true };
  });

  app.post('/api/v1/auth/password/reset', async (req, reply) => {
    const body = z
      .object({ token: z.string().min(10).max(600), password: NewPasswordSchema })
      .parse(req.body ?? {});
    const ip = clientIp(req);
    if (ip) {
      const { maxPerIp, windowSec } = RESET_PASSWORD_LIMIT;
      const res = await attempts.hit(`reset:ip:${ip}`, maxPerIp, windowSec);
      if (!res.allowed) return tooManyAttempts(reply, res.retryAfterSec);
    }
    const userId = readPasswordResetUserId(body.token);
    const account = userId ? await deps.store.getAuthState(userId) : null;
    const valid =
      userId !== null &&
      Boolean(account?.passwordHash) &&
      isPasswordResetTokenValid(
        body.token,
        {
          userId,
          passwordHash: account?.passwordHash ?? '',
          sessionVersion: account?.sessionVersion ?? 0,
        },
        env.JWT_SECRET,
      );
    const user =
      valid && account
        ? await deps.store.setPassword(userId, body.password, account.sessionVersion)
        : null;
    if (!user) {
      return reply.status(400).send({
        error: 'RESET_LINK_INVALID',
        message: 'Havola eskirgan yoki ishlatib bo‘lingan. Yangisini so‘rang.',
      });
    }
    return buildAuthSessionResponse(deps.quotaGuard, user);
  });

  /**
   * Asks for the password again before a change that would lock the owner out or cannot be undone.
   * Returns the account, or `null` after it has sent the refusal itself.
   */
  const confirmPassword = async (
    reply: FastifyReply,
    userId: string,
    password: string | undefined,
  ): Promise<AccountAuthState | null> => {
    const account = await deps.store.getAuthState(userId);
    if (!account) throw unauthorized('Akkaunt topilmadi, iltimos qayta kiring.');
    if (!account.passwordHash) return account; // Telegram-only: Telegram itself is the sign-in
    const key = `confirm:${userId}`;
    const { max, windowSec } = CONFIRM_PASSWORD_LIMIT;
    const attempt = await attempts.hit(key, max, windowSec);
    if (!attempt.allowed) {
      await tooManyAttempts(reply, attempt.retryAfterSec);
      return null;
    }
    if (!(await verifyPassword(password ?? '', account.passwordHash))) {
      await reply.status(403).send({ error: 'INVALID_PASSWORD', message: 'Parol noto‘g‘ri.' });
      return null;
    }
    await attempts.clear(key);
    return account;
  };

  const refuseWithoutPassword = (reply: FastifyReply) =>
    reply.status(400).send({
      error: 'NO_PASSWORD_LOGIN',
      message: 'Bu akkauntga faqat Telegram orqali kiriladi.',
    });

  app.post('/api/v1/account/password', async (req, reply) => {
    const claims = await requireAuth(req);
    const body = z
      .object({ currentPassword: z.string().max(100).optional(), newPassword: NewPasswordSchema })
      .parse(req.body ?? {});
    const account = await confirmPassword(reply, claims.sub, body.currentPassword);
    if (!account) return reply;
    if (!account.passwordHash) return refuseWithoutPassword(reply);
    const user = await deps.store.setPassword(
      claims.sub,
      body.newPassword,
      account.sessionVersion,
    );
    if (!user) throw unauthorized('Sessiya tugagan, iltimos qayta kiring.');
    return buildAuthSessionResponse(deps.quotaGuard, user);
  });

  app.post('/api/v1/account/email', async (req, reply) => {
    const claims = await requireAuth(req);
    const body = z
      .object({ email: z.string().max(120).email(), password: z.string().max(100) })
      .parse(req.body ?? {});
    const account = await confirmPassword(reply, claims.sub, body.password);
    if (!account) return reply;
    if (!account.passwordHash) return refuseWithoutPassword(reply);
    const user = await deps.store.setEmail(claims.sub, body.email);
    if (!user) throw unauthorized('Akkaunt topilmadi, iltimos qayta kiring.');
    return {
      user: serializePublicUser(user),
      quota: await deps.quotaGuard.getQuotaState(user.id, user.isPro),
    };
  });

  app.delete('/api/v1/account', async (req, reply) => {
    const claims = await requireAuth(req);
    const body = z.object({ password: z.string().max(100).optional() }).parse(req.body ?? {});
    if (!(await confirmPassword(reply, claims.sub, body.password))) return reply;
    await deps.store.deleteUser(claims.sub);
    return { deleted: true };
  });

  app.get('/api/v1/account/me', async (req, reply) => {
    const claims = await requireAuth(req);
    const user = await loadUser(claims.sub);
    if (!user) {
      return reply.status(401).send({
        error: 'ACCOUNT_NOT_FOUND',
        message: 'Akkaunt topilmadi, iltimos qayta kiring.',
      });
    }
    const [quota, phonemeStats, threads] = await Promise.all([
      deps.quotaGuard.getQuotaState(user.id, user.isPro),
      deps.store.listPhonemeStats(user.id),
      deps.store.listChatThreads(user.id, undefined, 50),
    ]);
    return {
      user: serializePublicUser(user),
      quota,
      phonemeStats,
      threadsCount: threads.length,
    };
  });

  app.patch('/api/v1/account/profile', async (req, reply) => {
    const claims = await requireAuth(req);
    const body = UpdateProfileBody.parse(req.body ?? {});
    const updated = await deps.store.updateUserProfile(claims.sub, body);
    if (!updated) {
      return reply.status(404).send({ error: 'ACCOUNT_NOT_FOUND', message: 'Akkaunt topilmadi.' });
    }
    const quota = await deps.quotaGuard.getQuotaState(updated.id, updated.isPro);
    return {
      user: serializePublicUser(updated),
      quota,
    };
  });

  // 2d) Persistent Chat Threads History & Continue Chat
  app.get('/api/v1/coach/conversations', async (req) => {
    const claims = await requireAuth(req);
    const query = z
      .object({
        kind: z.enum(['live_coach', 'roleplay']).optional(),
        limit: z.coerce.number().int().min(1).max(50).default(30),
      })
      .parse(req.query ?? {});

    const rows = await deps.store.listChatThreads(claims.sub, query.kind, query.limit);
    return {
      threads: rows.map((t) => {
        const lastTurn = t.turnsJson[t.turnsJson.length - 1];
        return {
          id: t.id,
          kind: t.kind,
          title: t.title,
          contextPreset: t.contextPreset,
          customContext: t.customContext,
          targetAccent: t.targetAccent,
          pendingRepair: t.pendingRepair,
          upgradesCount: t.upgradesCount,
          repairsFixedCount: t.repairsFixedCount,
          avgIntelligibility: t.avgIntelligibility,
          latestCefr: t.latestCefr,
          turnsCount: t.turnsJson.length,
          lastMessagePreview:
            lastTurn?.aiReply || lastTurn?.intendedEnglish || lastTurn?.heardText || '',
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
        };
      }),
    };
  });

  app.get('/api/v1/coach/conversations/:id', async (req, reply) => {
    const claims = await requireAuth(req);
    const { id } = z.object({ id: z.string().min(1) }).parse(req.params);
    const thread = await deps.store.getChatThread(claims.sub, id);
    if (!thread) {
      return reply.status(404).send({ error: 'THREAD_NOT_FOUND', message: 'Suhbat topilmadi.' });
    }
    return { thread };
  });

  app.post('/api/v1/coach/conversations', async (req) => {
    const claims = await requireAuth(req);
    const body = UpsertThreadBody.parse(req.body ?? {});
    const thread = await deps.store.upsertChatThread({
      id: body.id,
      userId: claims.sub,
      kind: body.kind,
      title: body.title,
      contextPreset: body.contextPreset,
      customContext: body.customContext,
      targetAccent: body.targetAccent,
      pendingRepair: body.pendingRepair,
      upgradesCount: body.upgradesCount,
      repairsFixedCount: body.repairsFixedCount,
      avgIntelligibility: body.avgIntelligibility,
      latestCefr: body.latestCefr,
      turnsJson: body.turnsJson,
      historyJson: body.historyJson,
    });
    return { thread };
  });

  app.delete('/api/v1/coach/conversations/:id', async (req, reply) => {
    const claims = await requireAuth(req);
    const { id } = z.object({ id: z.string().min(1) }).parse(req.params);
    const deleted = await deps.store.deleteChatThread(claims.sub, id);
    if (!deleted) {
      return reply.status(404).send({ error: 'THREAD_NOT_FOUND', message: 'Suhbat topilmadi.' });
    }
    return { deleted: true };
  });

  // 3) Top-12 Phonetic Rules & User Mastery
  app.get('/api/v1/phonetics/rules', async (req) => {
    const token = extractBearer(req);
    let userStats: Awaited<ReturnType<TiloraStore['listPhonemeStats']>> = [];
    if (token) {
      const claims = await requireAuth(req);
      userStats = await deps.store.listPhonemeStats(claims.sub);
    }

    return {
      rules: UZBEK_L1_RULES,
      diagnosticSentences: pickTestSentences(userStats, getTashkentDateKey()),
      stats: userStats,
    };
  });

  // 4) Localized Scenarios Catalog
  app.get('/api/v1/scenarios', async (req) => {
    const query = z
      .object({
        mode: z
          .enum(['FREE_TALK', 'ROLEPLAY', 'DTM_CEFR', 'IELTS', 'DISPATCH', 'VISA'])
          .optional(),
      })
      .parse(req.query);

    const scenarios = await deps.store.listScenarios(query.mode as SessionMode | undefined);
    return { scenarios };
  });

  // 5) RAM-Only 60s Accent X-Ray Endpoint (Never writes audio to disk)
  app.post('/api/v1/accent/analyze', async (req) => {
    const claims = await requireAuth(req);
    const user = await loadUser(claims.sub);
    const isPro = user?.isPro ?? claims.isPro;

    let audioBuffer: Buffer | null = null;
    let mimeType = 'audio/wav';
    let expectedText = '';
    let targetAccent: AccentTarget = user?.targetAccent ?? 'US';
    let uiLang: UiLang = user?.uiLang ?? claims.uiLang;

    if (req.isMultipart()) {
      const parts = req.parts();
      for await (const part of parts) {
        if (part.type === 'file' && part.fieldname === 'audio') {
          audioBuffer = await part.toBuffer(); // Held strictly in RAM
          mimeType = part.mimetype || 'audio/wav';
        } else if (part.type === 'field') {
          if (part.fieldname === 'expectedText') expectedText = String(part.value);
          if (part.fieldname === 'targetAccent' && (part.value === 'US' || part.value === 'UK')) {
            targetAccent = part.value;
          }
          if (
            part.fieldname === 'uiLang' &&
            ['uz_latn', 'uz_cyrl', 'ru', 'en'].includes(String(part.value))
          ) {
            uiLang = part.value as UiLang;
          }
        }
      }
    } else {
      const jsonBody = z
        .object({
          audioBase64: z.string().min(10),
          mimeType: z.string().default('audio/wav'),
          expectedText: z.string().min(1),
          targetAccent: z.enum(['US', 'UK']).optional(),
          uiLang: z.enum(['uz_latn', 'uz_cyrl', 'ru', 'en']).optional(),
        })
        .parse(req.body);

      audioBuffer = Buffer.from(jsonBody.audioBase64, 'base64');
      mimeType = jsonBody.mimeType;
      expectedText = jsonBody.expectedText;
      if (jsonBody.targetAccent) targetAccent = jsonBody.targetAccent;
      if (jsonBody.uiLang) uiLang = jsonBody.uiLang;
    }

    if (!audioBuffer || audioBuffer.byteLength === 0 || !expectedText.trim()) {
      const err = new Error("Audio fayl yoki o'qilgan gap topilmadi") as Error & {
        statusCode?: number;
      };
      err.statusCode = 400;
      throw err;
    }

    const sessionUuid = createAnonymousSessionUuid();
    const audio = audioBuffer;
    let quota: DailyQuotaState;
    let speechSec: number;
    let result: AccentAnalysisResult;
    try {
      speechSec = await measureTurnAudio(audio, mimeType, 0);
      if (isSilentWav(audio)) throw new NoSpeechError(); // a muted microphone costs no test
      // Consume quota before invoking paid/free-tier AI APIs
      quota = await deps.quotaGuard.consumeAccentTest(claims.sub, isPro);
      result = await refundOnFailure(
        claims.sub,
        { quota, metric: 'accentTestsUsed', amount: 1 },
        () =>
          analyzeFn({
            audioBuffer: audio,
            mimeType,
            expectedTextOrPrompt: expectedText,
            targetAccent,
            uiLang,
            sessionUuid,
          }),
      );
    } finally {
      // Explicit RAM buffer zeroing right after processing (Section 4.3)
      audio.fill(0);
    }

    // Update user phoneme mastery & store lightweight JSON summary
    await recordSounds(claims.sub, result.sounds);

    await deps.store.createConversationSession({
      userId: claims.sub,
      mode: 'FREE_TALK',
      scenarioSlug: 'accent-xray-60s',
      llmProvider: result.coachProvider ?? 'gemini-native-audio',
      accentProvider: result.accentProvider,
      activeSpeechSec: speechSec,
      overallScore: result.intelligibility_pct,
      examBandScore: result.estimated_cefr,
      feedbackJson: result,
    });

    // Reading a given sentence aloud shows pronunciation, not a CEFR level
    const userProgress = await applyUserTurnProgression(deps.store, claims.sub, {
      intelligibilityPct: result.intelligibility_pct,
      activeSpeechSec: speechSec,
    });

    return { result, quota, userProgress };
  });

  // 6) Roleplay / Exam Turn Endpoint (Prompt #1 & #2)
  app.post('/api/v1/chat/turn', async (req) => {
    const claims = await requireAuth(req);
    const body = ChatTurnBody.parse(req.body);
    const user = await loadUser(claims.sub);
    const isPro = user?.isPro ?? claims.isPro;

    const scenario = await deps.store.getScenarioBySlug(body.scenarioSlug);
    if (!scenario) {
      const err = new Error(`Ssenariy topilmadi: ${body.scenarioSlug}`) as Error & {
        statusCode?: number;
      };
      err.statusCode = 404;
      throw err;
    }

    if (!isPro && !scenario.isFreeTier) {
      const err = new Error("Bu ssenariy Pro obunasida ochiladi.") as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }

    const speechSec = Math.max(body.activeSpeechSec, estimateSpeechSecFromText(body.userUtterance));
    const quota = await deps.quotaGuard.consumeVoiceSeconds(claims.sub, isPro, speechSec);

    const targetAccent = body.targetAccent ?? user?.targetAccent ?? 'US';
    const uiLang = body.uiLang ?? user?.uiLang ?? claims.uiLang;
    const sessionUuid = createAnonymousSessionUuid();
    const { memory, allWords, targetVocab } = await loadChatPersonalization(claims.sub);

    const isExam = scenario.mode === 'IELTS' || scenario.mode === 'DTM_CEFR';
    const promptPair = isExam
      ? buildExamExaminerPrompt({
          examType: scenario.mode === 'IELTS' ? 'IELTS' : 'DTM_CEFR',
          title: scenario.titleJson.en ?? scenario.slug,
          description: scenario.descriptionJson.en,
          tasks: scenario.missionTasks,
          uiLang,
          personaPrompt: scenario.personaPrompt,
          history: body.history,
          transcript: body.userUtterance,
        })
      : buildRoleplayPrompt({
          targetAccent,
          cefrLevel: user?.cefrLevel ?? scenario.cefrTarget,
          scenarioTitle: scenario.titleJson.en ?? scenario.slug,
          scenarioTasks: scenario.missionTasks,
          personaPrompt: scenario.personaPrompt,
          history: body.history,
          userUtterance: body.userUtterance,
          learnerMemorySummary: memory?.personaSummary,
          targetVocabWords: targetVocab.map((w) => w.word),
        });

    const routingDecision = selectProAudioTier({
      monthlyStandardSecUsed: 0,
      monthlyUltraLiveSecUsed: 0,
      mode: scenario.mode,
      isPro,
    });

    const llmRes = await refundOnFailure(
      claims.sub,
      { quota, metric: 'voiceSecUsed', amount: speechSec },
      () =>
        llmFn(promptPair.userPrompt, 'en_roleplay', {
          systemInstruction: promptPair.systemInstruction,
          jsonMode: true,
          sessionUuid,
          allowUntrustedRelays: !memory,
          validateOutput: isUsableRoleplayJson,
          preferTier: selectLlmBufferPolicy({ isPro, workload: isExam ? 'exam' : 'roleplay' }),
        }),
    );

    await deps.store.createConversationSession({
      userId: claims.sub,
      mode: scenario.mode,
      scenarioSlug: scenario.slug,
      llmProvider: llmRes.provider,
      accentProvider: routingDecision.tier,
      activeSpeechSec: speechSec,
      feedbackJson: llmRes.data,
    });

    const usedWords = await recordChatVocabUsage(claims.sub, body.userUtterance, allWords);
    const userProgress = await applyUserTurnProgression(deps.store, claims.sub, {
      estimatedCefr: readRoleplayCefr(llmRes.data, body.userUtterance),
      activeSpeechSec: speechSec,
      turnStatus: 'continue_chat',
      vocabBonusCount: usedWords.length,
    });

    return {
      provider: llmRes.provider,
      routingTier: routingDecision.tier,
      latencyMs: llmRes.latencyMs,
      responseRaw: normalizeLlmJson(llmRes.data),
      quota,
      userProgress,
      usedLearnedWords: usedWords.map((w) => ({
        id: w.id,
        word: w.word,
        usageCountInChat: w.usageCountInChat,
      })),
    };
  });

  // 6b) Voice Roleplay / Exam Turn Endpoint (RAM-Only Audio STT -> Prompt #1/#2)
  app.post('/api/v1/chat/voice-turn', async (req) => {
    const claims = await requireAuth(req);
    const user = await loadUser(claims.sub);
    const isPro = user?.isPro ?? claims.isPro;

    let audioBuffer: Buffer | null = null;
    let mimeType = 'audio/wav';
    let scenarioSlug = 'dispatch-rate-negotiation';
    let activeSpeechSec = 10;
    let targetAccent: AccentTarget = user?.targetAccent ?? 'US';
    let uiLang: UiLang = user?.uiLang ?? claims.uiLang;
    let history: z.infer<typeof HistorySchema> = [];

    if (req.isMultipart()) {
      for await (const part of req.parts()) {
        if (part.type === 'file' && part.fieldname === 'audio') {
          audioBuffer = await part.toBuffer();
          mimeType = part.mimetype || 'audio/wav';
        } else if (part.type === 'field') {
          if (part.fieldname === 'scenarioSlug') scenarioSlug = String(part.value);
          if (part.fieldname === 'activeSpeechSec') {
            activeSpeechSec = Math.max(1, Math.min(300, Number(part.value) || 10));
          }
          if (part.fieldname === 'targetAccent' && (part.value === 'US' || part.value === 'UK')) {
            targetAccent = part.value;
          }
          if (
            part.fieldname === 'uiLang' &&
            ['uz_latn', 'uz_cyrl', 'ru', 'en'].includes(String(part.value))
          ) {
            uiLang = part.value as UiLang;
          }
          if (part.fieldname === 'historyJson') history = parseHistoryField(part.value);
        }
      }
    }

    if (!audioBuffer || audioBuffer.byteLength === 0) {
      const err = new Error('Audio fayl topilmadi') as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }

    const scenario = await deps.store.getScenarioBySlug(scenarioSlug);
    if (!scenario) {
      audioBuffer.fill(0);
      const err = new Error(`Ssenariy topilmadi: ${scenarioSlug}`) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }

    if (!isPro && !scenario.isFreeTier) {
      audioBuffer.fill(0);
      const err = new Error('Bu ssenariy Pro obunasida ochiladi.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }

    const audio = audioBuffer;
    const { quota, transcript, sttProvider, llmRes, allWords } = await (async () => {
      activeSpeechSec = await measureTurnAudio(audio, mimeType, activeSpeechSec);
      const charged = await deps.quotaGuard.consumeVoiceSeconds(claims.sub, isPro, activeSpeechSec);
      const charge = { quota: charged, metric: 'voiceSecUsed', amount: activeSpeechSec } as const;

      return refundOnFailure(claims.sub, charge, async () => {
        const sessionUuid = createAnonymousSessionUuid();
        const stt = await sttFn({ audioBuffer: audio, mimeType, sessionUuid });
        audio.fill(0);
        if (!stt.transcript.trim()) throw new NoSpeechError();

        const personalization = await loadChatPersonalization(claims.sub);
        const isExam = scenario.mode === 'IELTS' || scenario.mode === 'DTM_CEFR';
        const promptPair = isExam
          ? buildExamExaminerPrompt({
              examType: scenario.mode === 'IELTS' ? 'IELTS' : 'DTM_CEFR',
              title: scenario.titleJson.en ?? scenario.slug,
              description: scenario.descriptionJson.en,
              tasks: scenario.missionTasks,
              uiLang,
              personaPrompt: scenario.personaPrompt,
              history,
              transcript: stt.transcript,
            })
          : buildRoleplayPrompt({
              targetAccent,
              cefrLevel: user?.cefrLevel ?? scenario.cefrTarget,
              scenarioTitle: scenario.titleJson.en ?? scenario.slug,
              scenarioTasks: scenario.missionTasks,
              personaPrompt: scenario.personaPrompt,
              history,
              userUtterance: stt.transcript,
              learnerMemorySummary: personalization.memory?.personaSummary,
              targetVocabWords: personalization.targetVocab.map((w) => w.word),
            });

        const llm = await llmFn(promptPair.userPrompt, 'en_roleplay', {
          systemInstruction: promptPair.systemInstruction,
          jsonMode: true,
          sessionUuid,
          allowUntrustedRelays: !personalization.memory,
          validateOutput: isUsableRoleplayJson,
          preferTier: selectLlmBufferPolicy({ isPro, workload: isExam ? 'exam' : 'roleplay' }),
        });
        return {
          quota: charged,
          transcript: stt.transcript,
          sttProvider: stt.provider,
          llmRes: llm,
          allWords: personalization.allWords,
        };
      });
    })().finally(() => audio.fill(0));

    await deps.store.createConversationSession({
      userId: claims.sub,
      mode: scenario.mode,
      scenarioSlug: scenario.slug,
      llmProvider: llmRes.provider,
      accentProvider: sttProvider,
      activeSpeechSec,
      feedbackJson: { transcript, reply: llmRes.data },
    });

    const usedWords = await recordChatVocabUsage(claims.sub, transcript, allWords);
    const userProgress = await applyUserTurnProgression(deps.store, claims.sub, {
      estimatedCefr: readRoleplayCefr(llmRes.data, transcript),
      activeSpeechSec,
      turnStatus: 'continue_chat',
      vocabBonusCount: usedWords.length,
    });

    return {
      transcript,
      sttProvider,
      provider: llmRes.provider,
      latencyMs: llmRes.latencyMs,
      responseRaw: normalizeLlmJson(llmRes.data),
      quota,
      userProgress,
      usedLearnedWords: usedWords.map((w) => ({
        id: w.id,
        word: w.word,
        usageCountInChat: w.usageCountInChat,
      })),
    };
  });

  // 6c) Variant B Real-Time Dual-Voice Coach Turn (English Input -> Uzbek Spoken Analysis + English Native Demo)
  app.post('/api/v1/coach/live-voice-turn', async (req) => {
    const claims = await requireAuth(req);
    const user = await loadUser(claims.sub);
    const isPro = user?.isPro ?? claims.isPro;

    let audioBuffer: Buffer | null = null;
    let textInput = '';
    let mimeType = 'audio/wav';
    let expectedText = '';
    let threadId = '';
    let conversationContext = '';
    let repairTarget = '';
    let history: Array<{ role: 'user' | 'ai'; text: string }> = [];
    let earlier: string[] = [];
    let activeSpeechSec = 10;
    let targetAccent: AccentTarget = user?.targetAccent ?? 'US';
    let uiLang: UiLang = user?.uiLang ?? claims.uiLang;
    let optInDataset = false;
    let skipTts = false;

    if (req.isMultipart()) {
      for await (const part of req.parts()) {
        if (part.type === 'file' && part.fieldname === 'audio') {
          audioBuffer = await part.toBuffer();
          mimeType = part.mimetype || 'audio/wav';
        } else if (part.type === 'field') {
          if (part.fieldname === 'textInput') textInput = String(part.value).slice(0, 1000);
          if (part.fieldname === 'expectedText') expectedText = String(part.value);
          if (part.fieldname === 'threadId') threadId = String(part.value).slice(0, 80);
          if (part.fieldname === 'conversationContext') {
            conversationContext = String(part.value).slice(0, 500);
          }
          if (part.fieldname === 'repairTarget') repairTarget = String(part.value).slice(0, 300);
          if (part.fieldname === 'historyJson') history = parseHistoryField(part.value);
          if (part.fieldname === 'activeSpeechSec') {
            activeSpeechSec = Math.max(0, Math.min(180, Number(part.value) || 0));
          }
          if (part.fieldname === 'targetAccent' && (part.value === 'US' || part.value === 'UK')) {
            targetAccent = part.value;
          }
          if (
            part.fieldname === 'uiLang' &&
            ['uz_latn', 'uz_cyrl', 'ru', 'en'].includes(String(part.value))
          ) {
            uiLang = part.value as UiLang;
          }
          if (part.fieldname === 'optInDataset') {
            optInDataset = String(part.value) === 'true';
          }
          if (part.fieldname === 'skipTts') {
            skipTts = String(part.value) === 'true';
          }
        }
      }
    } else {
      const jsonBody = z
        .object({
          audioBase64: z.string().min(10).optional(),
          textInput: z.string().max(1000).optional().default(''),
          mimeType: z.string().default('audio/wav'),
          threadId: z.string().max(80).optional().default(''),
          expectedText: z.string().optional().default(''),
          conversationContext: z.string().max(500).optional().default(''),
          repairTarget: z.string().max(300).optional().default(''),
          history: HistorySchema.optional().default([]),
          activeSpeechSec: z.coerce.number().int().min(0).max(180).default(10),
          targetAccent: z.enum(['US', 'UK']).optional(),
          uiLang: z.enum(['uz_latn', 'uz_cyrl', 'ru', 'en']).optional(),
          optInDataset: z.boolean().optional().default(false),
          skipTts: z.boolean().optional().default(false),
        })
        .parse(req.body);

      audioBuffer = jsonBody.audioBase64 ? Buffer.from(jsonBody.audioBase64, 'base64') : null;
      textInput = jsonBody.textInput.trim();
      mimeType = jsonBody.mimeType;
      threadId = jsonBody.threadId;
      expectedText = jsonBody.expectedText;
      conversationContext = jsonBody.conversationContext;
      repairTarget = jsonBody.repairTarget;
      history = jsonBody.history;
      activeSpeechSec = jsonBody.activeSpeechSec;
      if (jsonBody.targetAccent) targetAccent = jsonBody.targetAccent;
      if (jsonBody.uiLang) uiLang = jsonBody.uiLang;
      optInDataset = jsonBody.optInDataset;
      skipTts = jsonBody.skipTts;
    }

    const hasAudio = Boolean(audioBuffer && audioBuffer.byteLength > 0);
    if (!hasAudio && !textInput) {
      const err = new Error('Audio fayl yoki matn topilmadi') as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }

    const existingThread = threadId ? await deps.store.getChatThread(claims.sub, threadId) : null;
    if (existingThread) {
      // The saved talk is complete, while a client may send only its last lines
      ({ history, earlier } = recallTalk(existingThread));
      if (!conversationContext) {
        conversationContext = existingThread.customContext
          ? `${existingThread.contextPreset}: ${existingThread.customContext}`
          : existingThread.contextPreset;
      }
    } else {
      history = history.slice(-RECENT_TALK_LINES);
    }

    let quota: DailyQuotaState;
    try {
      if (hasAudio && audioBuffer) {
        activeSpeechSec = await measureTurnAudio(audioBuffer, mimeType, activeSpeechSec);
        quota = await deps.quotaGuard.consumeVoiceSeconds(claims.sub, isPro, activeSpeechSec);
      } else {
        // Typed turns stay outside the voice-seconds budget but still cost AI calls
        activeSpeechSec = 0;
        quota = await deps.quotaGuard.consume(claims.sub, isPro, 'textTurnsUsed');
      }
    } catch (e) {
      audioBuffer?.fill(0);
      throw e;
    }
    const charge = hasAudio
      ? ({ quota, metric: 'voiceSecUsed', amount: activeSpeechSec } as const)
      : ({ quota, metric: 'textTurnsUsed', amount: 1 } as const);

    const { memory, allWords, targetVocab } = await loadChatPersonalization(claims.sub);
    const sessionUuid = createAnonymousSessionUuid();
    let result: DualVoiceTurnResult;
    try {
      result = await refundOnFailure(claims.sub, charge, () =>
        dualCoachFn({
          ...(hasAudio && audioBuffer ? { audioBuffer, mimeType } : {}),
          ...(textInput ? { textInput } : {}),
          expectedText: expectedText || undefined,
          conversationContext: conversationContext || undefined,
          repairTarget: repairTarget || undefined,
          history,
          earlier,
          cefrLevel: user?.cefrLevel,
          learnerMemory: memory
            ? {
                personaSummary: memory.personaSummary,
                knownFacts: memory.knownFacts,
                weaknesses: memory.weaknesses,
                coachDirective: memory.coachDirective,
              }
            : null,
          targetVocab: targetVocab.map((w) => ({
            word: w.word,
            meaningLocalized: w.meaningLocalized,
          })),
          targetAccent,
          uiLang,
          skipTts,
          sessionUuid,
          ...(deps.generateLlmFn ? { llmFallbackFn: deps.generateLlmFn } : {}),
        }),
      );

      // Without a rating there is nothing to learn from the clip
      const ratedPct = result.analysis.intelligibility_pct;
      if (optInDataset && hasAudio && audioBuffer && ratedPct !== null) {
        const ruleIds = Array.from(
          new Set(
            result.analysis.words
              .filter((w) => w.score < 80) // well said words carry their sound's rule too
              .map((w) => w.uz_rule_id)
              .filter((id): id is number => typeof id === 'number' && id >= 1 && id <= 12),
          ),
        );
        await saveOptInTrainingSample({
          baseDir: env.TRAINING_DATA_DIR,
          sessionUuid,
          audioBuffer,
          expectedText,
          heardTranscript: result.analysis.heard_transcript,
          intendedEnglish: result.analysis.intended_english,
          uzRuleIds: ruleIds,
          intelligibilityPct: ratedPct,
          spokenFeedbackUz: result.analysis.spoken_feedback_localized,
          nativeDemoPhrase: result.analysis.native_demo_phrase,
          targetAccent,
          uiLang,
          region: user?.region ?? undefined,
          cefrLevel: user?.cefrLevel,
        });
      }
    } finally {
      audioBuffer?.fill(0);
    }

    // Typed text has no pronunciation to score
    if (hasAudio) {
      await recordSounds(
        claims.sub,
        result.analysis.words.flatMap((w) =>
          w.uz_rule_id ? [{ ruleId: w.uz_rule_id, score: w.score }] : [],
        ),
      );
    }

    await deps.store.createConversationSession({
      userId: claims.sub,
      mode: 'FREE_TALK',
      scenarioSlug: 'live-dual-voice-coach',
      llmProvider: result.providers.analyzer,
      accentProvider: `${result.providers.feedbackTts}+${result.providers.englishDemoTts}`,
      activeSpeechSec,
      overallScore: result.analysis.intelligibility_pct,
      examBandScore: result.analysis.estimated_cefr,
      feedbackJson: result.analysis,
    });

    const usedWords = await recordChatVocabUsage(
      claims.sub,
      `${result.analysis.heard_transcript} ${result.analysis.intended_english}`,
      allWords,
    );

    // Drill sentences and phrases the app suggested are not the learner's own language
    const lastTurn = existingThread?.turnsJson.at(-1);
    const isOwnLanguage =
      !expectedText &&
      isOwnLanguageSample(hasAudio ? result.analysis.heard_transcript : textInput, [
        repairTarget,
        lastTurn?.betterVariant,
        lastTurn?.nativeDemoPhrase,
        ...(lastTurn?.alternativeVariants ?? []).map((v) => v.english),
        ...(lastTurn?.nextReplyIdeas ?? []).map((idea) => idea.english),
      ]);

    // Only what the learner really said is a mistake, and only in their own sentences
    result.analysis.mistakes = isOwnLanguage
      ? realMistakes(
          result.analysis.mistakes,
          hasAudio ? result.analysis.heard_transcript : textInput,
          2,
        )
      : [];
    await noteMistakes(deps.store, claims.sub, result.analysis.mistakes, 'talk');

    const userProgress = await applyUserTurnProgression(deps.store, claims.sub, {
      estimatedCefr: (isOwnLanguage && result.analysis.estimated_cefr) || undefined,
      intelligibilityPct: (hasAudio ? result.analysis.intelligibility_pct : null) ?? undefined,
      activeSpeechSec,
      turnStatus: result.analysis.turn_status,
      vocabBonusCount: usedWords.length,
    });

    const savedThread = await appendLiveCoachTurnToThread(deps.store, {
      userId: claims.sub,
      threadId: threadId || undefined,
      conversationContext: conversationContext || 'daily_life',
      targetAccent,
      analysis: result.analysis,
      latencyMs: result.latencyMs,
      typed: !hasAudio,
    });

    return {
      ...result,
      quota,
      userProgress,
      usedLearnedWords: usedWords.map((w) => ({
        id: w.id,
        word: w.word,
        usageCountInChat: w.usageCountInChat,
      })),
      targetVocabWords: targetVocab.map((w) => ({
        id: w.id,
        word: w.word,
        meaningLocalized: w.meaningLocalized,
        usageCountInChat: w.usageCountInChat,
      })),
      memorySummary: memory?.personaSummary ?? '',
      thread: {
        id: savedThread.id,
        title: savedThread.title,
        turnsCount: savedThread.turnsJson.length,
        updatedAt: savedThread.updatedAt,
      },
    };
  });

  // 6d) Progressive Uzbek Coaching Voice Endpoint (non-fatal on 429 so fast two-phase UX never stalls)
  app.post('/api/v1/coach/speak-uz', async (req) => {
    const claims = await requireAuth(req);
    const body = z
      .object({
        text: z.string().min(1).max(400),
        uiLang: z.enum(['uz_latn', 'uz_cyrl', 'ru', 'en']).default('uz_latn'),
      })
      .parse(req.body ?? {});
    await consumeForUser(claims, 'ttsRequestsUsed');

    try {
      const voice = await uzVoiceFn({
        text: body.text,
        uiLang: body.uiLang,
      });
      return {
        audioBase64: voice.buffer.toString('base64'),
        mimeType: voice.mimeType,
        provider: voice.provider,
      };
    } catch {
      return {
        audioBase64: '',
        mimeType: 'audio/wav',
        provider: 'text-fallback',
      };
    }
  });

  // 7) Internal Voice Gateway Pipeline (called by Go WS Gateway over private Docker network)
  app.post('/api/v1/internal/voice-turn', async (req, reply) => {
    if (!matchesSharedSecret(req.headers['x-internal-gateway-secret'], env.INTERNAL_GATEWAY_SECRET)) {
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
        targetAccent: z.enum(['US', 'UK']).default('US'),
        history: HistorySchema.optional().default([]),
      })
      .parse(req.body);

    const user = await loadUser(body.userId);
    if (!user || user.sessionVersion !== body.sessionVersion) {
      return reply
        .status(401)
        .send({ error: 'SESSION_ENDED', message: 'Sessiya tugagan, iltimos qayta kiring.' });
    }

    const sessionUuid = createAnonymousSessionUuid();
    const audioBuf = Buffer.from(body.audioBase64, 'base64');
    let transcript = '';
    let sttProvider = 'none';
    let speechSec = 0;

    try {
      // The gateway only pre-checks a cached copy of the quota; the charge is made here
      speechSec = await measureTurnAudio(audioBuf, body.mimeType, body.activeSpeechSec);
      const quota = await deps.quotaGuard.consumeVoiceSeconds(user.id, user.isPro, speechSec);
      const stt = await refundOnFailure(
        user.id,
        { quota, metric: 'voiceSecUsed', amount: speechSec },
        async () => {
          const res = await sttFn({ audioBuffer: audioBuf, mimeType: body.mimeType, sessionUuid });
          if (!res.transcript.trim()) throw new NoSpeechError();
          return res;
        },
      );
      transcript = stt.transcript;
      sttProvider = stt.provider;
    } finally {
      audioBuf.fill(0);
    }

    const scenario =
      (await deps.store.getScenarioBySlug(body.scenarioSlug)) ??
      (await deps.store.getScenarioBySlug('free-talk-daily'));

    const promptPair = buildRoleplayPrompt({
      targetAccent: body.targetAccent,
      cefrLevel: user.cefrLevel,
      scenarioTitle: scenario?.titleJson.en ?? 'Everyday Conversation',
      scenarioTasks: scenario?.missionTasks ?? 'Keep the conversation flowing naturally.',
      personaPrompt: scenario?.personaPrompt,
      history: body.history,
      userUtterance: transcript,
    });

    const llmRes = await llmFn(promptPair.userPrompt, 'en_roleplay', {
      systemInstruction: promptPair.systemInstruction,
      jsonMode: true,
      sessionUuid,
      allowUntrustedRelays: true, // this prompt carries no learner memory
      preferTier: selectLlmBufferPolicy({ isPro: user.isPro, workload: 'live_voice' }),
    });

    let replyText = llmRes.data;
    let hints: unknown = null;
    try {
      const parsed = parseJsonClean(llmRes.data) as { reply?: string; hints?: unknown };
      if (parsed.reply) replyText = parsed.reply;
      if (parsed.hints) hints = parsed.hints;
    } catch {
      // Keep plain text fallback
    }

    const tts = await ttsFn({
      text: replyText,
      targetAccent: body.targetAccent,
    });

    await deps.store.createConversationSession({
      userId: body.userId,
      mode: scenario?.mode ?? 'FREE_TALK',
      scenarioSlug: scenario?.slug ?? 'free-talk-daily',
      llmProvider: llmRes.provider,
      accentProvider: sttProvider,
      activeSpeechSec: speechSec,
      feedbackJson: { transcript, replyText, hints },
    });

    return {
      transcript,
      sttProvider,
      llmProvider: llmRes.provider,
      ttsProvider: tts.provider,
      replyText,
      hints,
      audioBase64: tts.audioBuffer.toString('base64'),
      audioMimeType: tts.mimeType,
    };
  });

  // 8) TTS Synthesis Endpoint (with R2 cache support)
  app.post('/api/v1/tts/speak', async (req, reply) => {
    const claims = await requireAuth(req);
    const body = TtsSpeakBody.parse(req.body);
    await consumeForUser(claims, 'ttsRequestsUsed');
    const tts = await ttsFn({
      text: body.text,
      targetAccent: body.targetAccent,
      speed: body.speed,
      cacheStatic: body.cacheStatic,
    });

    reply.header('X-TTS-Provider', tts.provider);
    reply.header('X-TTS-Latency-Ms', String(tts.latencyMs));
    reply.header('X-TTS-Speed-Applied', String(tts.speedApplied ?? true));
    reply.type(tts.mimeType);
    return tts.audioBuffer;
  });

  // 9) Pro Waitlist Endpoint (Week 8 Monetization Trigger: 60+ users)
  app.post('/api/v1/waitlist', async (req) => {
    const claims = await requireAuth(req);
    const body = WaitlistBody.parse(req.body);
    const res = await deps.store.addWaitlistEntry({
      userId: claims.sub,
      desiredPlan: body.desiredPlan,
      note: body.note,
    });

    return {
      status: 'joined',
      entryId: res.id,
      totalWaitlistCount: res.totalCount,
      monetizationTriggerTarget: 60,
    };
  });

  // 10) @tiloraAi_bot Telegram Webhook Endpoint
  app.post('/api/v1/bot/webhook', async (req, reply) => {
    const secretHeader = req.headers['x-telegram-bot-api-secret-token'];
    if (!matchesSharedSecret(secretHeader, env.TELEGRAM_WEBHOOK_SECRET)) {
      return reply.status(403).send({ error: 'INVALID_WEBHOOK_SECRET' });
    }

    const update = req.body as TelegramUpdate;
    const actions = await handleTelegramUpdate(update, {
      store: deps.store,
      quotaGuard: deps.quotaGuard,
      tmaWebUrl: env.TMA_WEB_URL,
      allowDevPro: env.APP_ENV === 'development',
    });

    if (env.TELEGRAM_BOT_TOKEN.trim() && process.env.VITEST !== 'true') {
      await dispatchTelegramActions(env.TELEGRAM_BOT_TOKEN, actions);
    }

    return { ok: true, actionsCount: actions.length };
  });

  // 11) Tilora Teachers B2B CSV/Excel Export Endpoint
  app.post('/api/v1/b2b/export.csv', async (req, reply) => {
    await requireAuth(req);
    const body = z
      .object({
        rows: z
          .array(
            z.object({
              studentId: z.string(),
              displayName: z.string(),
              groupName: z.string(),
              cefrLevel: z.string(),
              avgIntelligibilityPct: z.number(),
              completedMinutes: z.number(),
              topWeakRuleId: z.number().int().min(1).max(12).nullable(),
              lastActiveDate: z.string(),
            }),
          )
          .min(1)
          .max(500),
      })
      .parse(req.body);

    const csv = buildB2BStudentsCsv(body.rows as StudentSpeakingRow[]);
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', 'attachment; filename="tilora-b2b-report.csv"');
    return csv;
  });

  // 12) Daily Personalized Vocabulary (~10 words/day) + 10 Context Sentences + Chat Loop
  app.get('/api/v1/vocab/daily', async (req) => {
    const claims = await requireAuth(req);
    const user = await loadUser(claims.sub);
    const query = z
      .object({
        topic: z.string().max(80).optional(),
      })
      .parse(req.query ?? {});

    const todayKey = getTashkentDateKey();
    const existing = await deps.store.listVocabWords(claims.sub);
    const todayWords = existing.filter((w) => w.assignedDate === todayKey);

    const canGenerate =
      todayWords.length === 0 && user !== null
        ? await consumeForUser(claims, 'vocabAiUsed').then(
            () => true,
            (err: unknown) => {
              if (err instanceof QuotaExceededError) return false; // still show the saved words
              throw err;
            },
          )
        : false;

    if (canGenerate && user) {
      const memory = await deps.store.getLearnerMemoryProfile(claims.sub);
      const generated = await generateDailyVocabularyBatch({
        cefrLevel: user.cefrLevel,
        learningGoal: user.learningGoal,
        customTopic: query.topic,
        uiLang: user.uiLang,
        existingWords: existing.map((w) => w.word),
        memoryProfile: memory,
        count: 10,
        generateFn: llmFn,
      });
      for (const item of generated) {
        await deps.store.upsertVocabWord({
          userId: claims.sub,
          assignedDate: todayKey,
          word: item.word,
          ipa: item.ipa,
          partOfSpeech: item.partOfSpeech,
          cefrLevel: item.cefrLevel,
          topic: item.topic,
          meaningLocalized: item.meaningLocalized,
        });
      }
      scheduleMemoryRefresh(claims.sub);
    }

    return buildDailyVocabPayload(claims.sub);
  });

  app.post('/api/v1/vocab/daily/generate', async (req, reply) => {
    const claims = await requireAuth(req);
    const user = await loadUser(claims.sub);
    if (!user) {
      return reply.status(404).send({ error: 'ACCOUNT_NOT_FOUND', message: 'Akkaunt topilmadi.' });
    }
    const body = z
      .object({
        topic: z.string().max(80).optional(),
        count: z.coerce.number().int().min(1).max(15).default(10),
      })
      .parse(req.body ?? {});
    await consumeForUser(claims, 'vocabAiUsed');

    const todayKey = getTashkentDateKey();
    const existing = await deps.store.listVocabWords(claims.sub);
    const memory = await deps.store.getLearnerMemoryProfile(claims.sub);

    const generated = await generateDailyVocabularyBatch({
      cefrLevel: user.cefrLevel,
      learningGoal: user.learningGoal,
      customTopic: body.topic,
      uiLang: user.uiLang,
      existingWords: existing.map((w) => w.word),
      memoryProfile: memory,
      count: body.count,
      generateFn: llmFn,
    });

    for (const item of generated) {
      await deps.store.upsertVocabWord({
        userId: claims.sub,
        assignedDate: todayKey,
        word: item.word,
        ipa: item.ipa,
        partOfSpeech: item.partOfSpeech,
        cefrLevel: item.cefrLevel,
        topic: item.topic,
        meaningLocalized: item.meaningLocalized,
      });
    }

    scheduleMemoryRefresh(claims.sub);
    return buildDailyVocabPayload(claims.sub);
  });

  app.post('/api/v1/vocab/words/:id/examples', async (req, reply) => {
    const claims = await requireAuth(req);
    const { id } = z.object({ id: z.string().min(1) }).parse(req.params);
    const word = await deps.store.getVocabWordById(claims.sub, id);
    if (!word) {
      return reply.status(404).send({ error: 'WORD_NOT_FOUND', message: 'So‘z topilmadi.' });
    }

    if (word.examplesJson.length >= 10) {
      return { word };
    }
    await consumeForUser(claims, 'vocabAiUsed');

    const user = await loadUser(claims.sub);
    const memory = await deps.store.getLearnerMemoryProfile(claims.sub);
    const sentences = await generateTenSentencesForWord({
      word: word.word,
      partOfSpeech: word.partOfSpeech,
      meaningLocalized: word.meaningLocalized,
      cefrLevel: user?.cefrLevel ?? word.cefrLevel,
      learningGoal: user?.learningGoal ?? word.topic,
      uiLang: user?.uiLang ?? claims.uiLang,
      memoryProfile: memory,
      generateFn: llmFn,
    });

    const updated = await deps.store.upsertVocabWord({
      userId: claims.sub,
      assignedDate: word.assignedDate,
      word: word.word,
      ipa: word.ipa,
      partOfSpeech: word.partOfSpeech,
      cefrLevel: word.cefrLevel,
      topic: word.topic,
      meaningLocalized: word.meaningLocalized,
      examplesJson: sentences,
      status: word.status === 'new' ? 'learning' : word.status,
    });
    scheduleMemoryRefresh(claims.sub);
    return { word: updated };
  });

  app.patch('/api/v1/vocab/words/:id', async (req, reply) => {
    const claims = await requireAuth(req);
    const { id } = z.object({ id: z.string().min(1) }).parse(req.params);
    const word = await deps.store.getVocabWordById(claims.sub, id);
    if (!word) {
      return reply.status(404).send({ error: 'WORD_NOT_FOUND', message: 'So‘z topilmadi.' });
    }

    const body = z
      .object({
        status: z.enum(['new', 'learning', 'mastered']).optional(),
        incrementChatUse: z.boolean().optional(),
      })
      .parse(req.body ?? {});

    if (body.incrementChatUse) {
      const [inc] = await deps.store.incrementVocabUsageInChat(claims.sub, [word.id]);
      scheduleMemoryRefresh(claims.sub);
      return { word: inc ?? word };
    }

    const updated = await deps.store.upsertVocabWord({
      userId: claims.sub,
      assignedDate: word.assignedDate,
      word: word.word,
      meaningLocalized: word.meaningLocalized,
      status: body.status ?? word.status,
    });
    scheduleMemoryRefresh(claims.sub);
    return { word: updated };
  });

  app.post('/api/v1/vocab/words/:id/review', async (req, reply) => {
    const claims = await requireAuth(req);
    const { id } = z.object({ id: z.string().min(1) }).parse(req.params);
    const word = await deps.store.getVocabWordById(claims.sub, id);
    if (!word) {
      return reply.status(404).send({ error: 'WORD_NOT_FOUND', message: 'So‘z topilmadi.' });
    }

    const body = z
      .object({
        grade: z.enum(['hard', 'good', 'easy']),
      })
      .parse(req.body ?? {});

    const review = computeSm2ReviewUpdate(word, body.grade);
    const updated = await deps.store.upsertVocabWord({
      userId: claims.sub,
      assignedDate: word.assignedDate,
      word: word.word,
      meaningLocalized: word.meaningLocalized,
      status: review.status,
      easeFactor: review.easeFactor,
      intervalDays: review.intervalDays,
      lastUsedAt: review.lastUsedAt,
    });
    scheduleMemoryRefresh(claims.sub);
    return { word: updated, review };
  });

  // 13) Dedicated Cross-App Learner Memory & Analysis AI Endpoints
  app.get('/api/v1/memory/profile', async (req) => {
    const claims = await requireAuth(req);
    let memory = await deps.store.getLearnerMemoryProfile(claims.sub);
    if (!memory) {
      memory = await memoryFn(deps.store, claims.sub, { generateFn: llmFn });
    }
    return { memory };
  });

  app.post('/api/v1/memory/analyze', async (req) => {
    const claims = await requireAuth(req);
    await consumeForUser(claims, 'memoryAnalysesUsed');
    const memory = await memoryFn(deps.store, claims.sub, { generateFn: llmFn });
    return { memory };
  });

  const kit: RouteKit = {
    store: deps.store,
    quotaGuard: deps.quotaGuard,
    requireAuth,
    requireUser: async (req) => {
      const claims = await requireAuth(req);
      const user = await loadUser(claims.sub);
      if (!user) throw unauthorized('Akkaunt topilmadi, iltimos qayta kiring.');
      return user;
    },
    measureTurnAudio,
    recordSounds,
    transcribe: sttFn,
    generate: llmFn,
    rateVoice: deps.rateVoiceFn ?? rateVoice,
  };
  registerExamRoutes(app, kit);
  registerCoachRoutes(app, kit);

  return app;
}

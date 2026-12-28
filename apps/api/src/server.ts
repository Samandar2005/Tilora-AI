import { setTimeout as sleep } from 'node:timers/promises';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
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
import { chooseReminderHour } from './bot/reminders.js';
import { createTelegramApi, type TelegramApi } from './bot/telegramApi.js';
import { createBot, type TelegramUpdate, type TiloraBot } from './bot/telegramBot.js';
import { env, getActiveGeminiKey } from './config/env.js';
import { isExamDate } from './domain/dailyPlan.js';
import { passedSteps } from './domain/soundCourse.js';
import { READER, readerOf, SPEAKERS } from './domain/voices.js';
import {
  pickTestSentences,
  UZBEK_L1_RULES,
  type AccentTarget,
  type UiLang,
} from './domain/phonetics.js';
import { deliveryOf, MATE_PEOPLE, MATE_TONES, matePersonOf } from './domain/mate.js';
import { PARTNER_IDS, partnerOf } from './domain/partners.js';
import { averageByRule, type RuleScore } from './domain/sounds.js';
import {
  analyzeAccent,
  measureSounds,
  rateVoice,
  type AccentAnalysisResult,
} from './integrations/accentAnalyzer.js';
import { isAzureF0Configured } from './integrations/azureF0.js';
import { openGeminiEars, openGeminiLive, type OpenLiveVoice } from './integrations/geminiLive.js';
import {
  computeSm2ReviewUpdate,
  reviewMoment,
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
} from './integrations/liveVoiceCoach.js';
import { NoSpeechError, transcribeWithFallback } from './integrations/sttRouter.js';
import {
  areUzbekReadersResting,
  streamGeminiTts,
  synthesizeWithFallback,
} from './integrations/ttsRouter.js';
import {
  generateWithFallback,
  getLlmProvidersStatusSnapshot,
} from './integrations/zeroBudgetRouter.js';
import { audioProviderCooldown, llmProviderCooldown } from './integrations/providerCooldown.js';
import { registerCoachRoutes } from './routes/coachRoutes.js';
import { registerExamRoutes } from './routes/examRoutes.js';
import { registerHelpRoutes } from './routes/helpRoutes.js';
import { registerSoundRoutes } from './routes/soundRoutes.js';
import type { Charge, RouteKit } from './routes/routeKit.js';
import { registerGroupRoutes } from './routes/groupRoutes.js';
import { registerLiveRoutes } from './routes/liveRoutes.js';
import { registerClipRoutes } from './routes/clipRoutes.js';
import { registerMateRoutes } from './routes/mateRoutes.js';
import { registerSceneRoutes } from './routes/sceneRoutes.js';
import { registerTalkRoutes } from './routes/talkRoutes.js';
import { registerTelegramRoutes } from './routes/telegramRoutes.js';
import { ClipPieces } from './services/clipPieces.js';
import { callWithReader } from './services/readingCall.js';
import { EarlyEars } from './services/earlyEars.js';
import { UsualVoice } from './services/usualVoice.js';
import { registerWordRoutes } from './routes/wordRoutes.js';
import {
  createAnonymousSessionUuid,
  registerPiiIdentity,
  runWithPiiVault,
} from './security/piiFilter.js';
import {
  applyUserTurnProgression,
  buildAuthSessionResponse,
  serializePublicUser,
} from './services/accountService.js';
import { AttemptLimiter } from './services/attemptLimiter.js';
import { ensureDailyWords } from './services/dailyWords.js';
import { whenRated } from './services/liveRating.js';
import { buildPasswordResetMail, createMailer, type SendMail } from './services/mailer.js';
import { TelegramDoors } from './services/telegramDoors.js';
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
  measureSoundsFn?: typeof measureSounds;
  /** Opens the voice of a live talk; by default Google's live model. */
  openLiveVoiceFn?: OpenLiveVoice;
  /** Sends messages of the Telegram bot; by default to Telegram, with the token of the settings. */
  telegramApi?: TelegramApi;
  /** Makes a Telegram voice message of a clip; by default with ffmpeg. */
  toVoiceFn?: (audio: Buffer) => Promise<Buffer>;
  /** `null` turns password recovery by email off. */
  sendMail?: SendMail | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    authClaims?: TiloraTokenClaims;
  }
  interface FastifyInstance {
    /** The Telegram bot of this server, also for long polling. */
    tiloraBot: TiloraBot;
  }
}

const AuthTelegramBody = z.object({
  initData: z.string().min(10),
});

const TtsSpeakBody = z.object({
  text: z.string().min(1).max(500),
  targetAccent: z.enum(['US', 'UK']).default('US'),
  speed: z.coerce.number().min(0.6).max(1.6).default(1.0),
  cacheStatic: z.boolean().default(true),
  speaker: z.enum(SPEAKERS).optional(),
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

/** For so long a request waits for the voice of a call to be rated. */
const LONGEST_RATING_MS = 40_000;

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
  reminderHour: z.number().int().min(6).max(23).nullable().optional(),
  /** Only the ones that change. */
  voices: z.partialRecord(z.enum([READER, ...PARTNER_IDS]), z.enum(SPEAKERS)).optional(),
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
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'],
    maxAge: 7200, // otherwise browsers ask for permission before every single request
    exposedHeaders: [
      'X-TTS-Provider',
      'X-TTS-Latency-Ms',
      'X-TTS-Speed-Applied',
      'Content-Disposition', // the name of a report
    ],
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
    charge: Charge,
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
    const [profile, allWords, told] = await Promise.all([
      deps.store.getLearnerMemoryProfile(userId),
      deps.store.listVocabWords(userId),
      deps.store.listMateFacts(userId),
    ]);
    const targetVocab = selectActiveTargetVocabForChat(allWords, 5);
    // What was told to the companion in Uzbek is news for the English partners too
    const memory = profile && {
      ...profile,
      knownFacts: [
        ...profile.knownFacts.slice(0, Math.max(3, 6 - told.length)),
        ...told.slice(0, 3).map((fact) => fact.text),
      ],
    };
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
        learnedCount: allWords.filter((w) => w.status === 'learning' || w.status === 'mastered')
          .length,
        masteredCount: allWords.filter((w) => w.status === 'mastered').length,
        totalChatReuses: allWords.reduce((sum, w) => sum + w.usageCountInChat, 0),
      },
    };
  };

  const unauthorized = (message: string): Error & { statusCode: number } =>
    Object.assign(new Error(message), { statusCode: 401 });

  /** Accepts a token only while its account exists and its session has not been ended. */
  const authenticate = async (token: string): Promise<TiloraTokenClaims> => {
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
    return claims;
  };
  const requireAuth = async (req: FastifyRequest): Promise<TiloraTokenClaims> => {
    const token = extractBearer(req);
    if (!token) throw unauthorized('Authorization Bearer token talab qilinadi');
    req.authClaims = await authenticate(token);
    return req.authClaims;
  };

  const consumeForUser = async (
    claims: TiloraTokenClaims,
    metric: 'ttsRequestsUsed' | 'vocabAiUsed' | 'memoryAnalysesUsed',
  ): Promise<DailyQuotaState> => {
    const user = await loadUser(claims.sub);
    return deps.quotaGuard.consume(claims.sub, user?.isPro ?? claims.isPro, metric);
  };

  const usualVoice = new UsualVoice(ttsFn);
  const clips = new ClipPieces();
  const ears = new EarlyEars(async (audioBuffer) => {
    const { transcript } = await sttFn({
      audioBuffer,
      mimeType: 'audio/wav',
      language: 'uz',
      sessionUuid: createAnonymousSessionUuid(),
    });
    return transcript;
  });
  const sweeping = setInterval(() => {
    clips.sweep();
    ears.sweep();
  }, 30_000);
  sweeping.unref();
  app.addHook('onClose', async () => {
    clearInterval(sweeping);
    ears.clear();
    clips.clear();
  });

  const kit: RouteKit = {
    speakTo: (userId, params) => usualVoice.speakTo(userId, params),
    clips,
    ears,
    store: deps.store,
    quotaGuard: deps.quotaGuard,
    requireAuth,
    authenticate,
    requireUser: async (req) => {
      const claims = await requireAuth(req);
      const user = await loadUser(claims.sub);
      if (!user) throw unauthorized('Akkaunt topilmadi, iltimos qayta kiring.');
      return user;
    },
    loadUser,
    measureTurnAudio,
    recordSounds,
    transcribe: sttFn,
    synthesize: ttsFn,
    speakUzbek: uzVoiceFn,
    generate: llmFn,
    analyzeAccent: analyzeFn,
    rateVoice: deps.rateVoiceFn ?? rateVoice,
    measureSounds: deps.measureSoundsFn ?? measureSounds,
    coach: dualCoachFn,
    refundOnFailure,
    loadPersonalization: loadChatPersonalization,
    recordVocabUsage: recordChatVocabUsage,
  };
  const doors = new TelegramDoors();
  app.decorate(
    'tiloraBot',
    createBot({
      doors,
      kit,
      api: deps.telegramApi ?? createTelegramApi(env.TELEGRAM_BOT_TOKEN),
      tmaWebUrl: env.TMA_WEB_URL,
      allowDevPro: env.APP_ENV === 'development',
      toVoice: deps.toVoiceFn,
    }),
  );

  app.setErrorHandler((err: Error & { statusCode?: number; publicCode?: string }, req, reply) => {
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
    // The learner is told little; whoever looks after the server finds the rest in its log
    if (status >= 500) req.log.error({ err }, 'request failed');
    return reply.status(status).send({
      error: err.publicCode ?? (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR'),
      message: err.message,
    });
  });

  // 1) Health Check
  // Asked every few seconds: only its failures are worth a line in the log
  app.get('/health', { logLevel: 'warn' }, async () => {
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
    if (
      !matchesSharedSecret(req.headers['x-internal-gateway-secret'], env.INTERNAL_GATEWAY_SECRET)
    ) {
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
    if (
      !matchesSharedSecret(req.headers['x-internal-gateway-secret'], env.INTERNAL_GATEWAY_SECRET)
    ) {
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
      displayName:
        body.demoUserNumber === 7777 ? 'Samandar PRO QA' : `Learner ${body.demoUserNumber}`,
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
    const user = await deps.store.setPassword(claims.sub, body.newPassword, account.sessionVersion);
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
      threadsCount: threads.filter((thread) => thread.kind !== 'mate').length,
    };
  });

  app.patch('/api/v1/account/profile', async (req, reply) => {
    const user = await kit.requireUser(req);
    const { voices, ...body } = UpdateProfileBody.parse(req.body ?? {});
    const updated = await deps.store.updateUserProfile(user.id, {
      ...body,
      ...(voices ? { voices: { ...user.voices, ...voices } } : {}),
    });
    if (body.reminderHour) await chooseReminderHour(deps.store, user.id, body.reminderHour);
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

    const rows = (await deps.store.listChatThreads(claims.sub, query.kind, query.limit)).filter(
      (thread) => thread.kind !== 'mate',
    );
    return {
      threads: rows.map((t) => {
        const lastTurn = t.turnsJson[t.turnsJson.length - 1];
        return {
          id: t.id,
          kind: t.kind,
          title: t.title,
          contextPreset: t.contextPreset,
          customContext: t.customContext,
          partner: partnerOf(t.partner).id,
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
    const { rated } = z.object({ rated: z.literal('1').optional() }).parse(req.query);
    let thread = await deps.store.getChatThread(claims.sub, id);
    if (thread && rated) {
      // The voice of a call that has just ended is still being listened to
      await Promise.race([whenRated(id), sleep(LONGEST_RATING_MS, null, { ref: false })]);
      thread = await deps.store.getChatThread(claims.sub, id);
    }
    if (!thread) {
      return reply.status(404).send({ error: 'THREAD_NOT_FOUND', message: 'Suhbat topilmadi.' });
    }
    return {
      thread: {
        ...thread,
        partner: thread.kind === 'live_coach' ? partnerOf(thread.partner).id : '',
      },
    };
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
    let courses: Awaited<ReturnType<TiloraStore['listSoundCourses']>> = [];
    if (token) {
      const claims = await requireAuth(req);
      [userStats, courses] = await Promise.all([
        deps.store.listPhonemeStats(claims.sub),
        deps.store.listSoundCourses(claims.sub),
      ]);
    }

    return {
      rules: UZBEK_L1_RULES,
      diagnosticSentences: pickTestSentences(userStats, getTashkentDateKey()),
      stats: userStats,
      courses: courses.map(({ ruleId, best }) => ({ ruleId, passed: passedSteps(best) })),
    };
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

  // 6d) Progressive Uzbek Coaching Voice Endpoint (non-fatal on 429 so fast two-phase UX never stalls)
  app.post('/api/v1/coach/speak-uz', async (req) => {
    const claims = await requireAuth(req);
    const body = z
      .object({
        text: z.string().min(1).max(600),
        uiLang: z.enum(['uz_latn', 'uz_cyrl', 'ru', 'en']).default('uz_latn'),
        voice: z.enum(['woman', 'man']).default('woman'),
        /** Somebody of the Uzbek companions, and how they say it. */
        person: z.string().max(20).default(''),
        tone: z.enum(MATE_TONES).catch('calm'),
        /** For the whole line at once; the mobile app sends sentences and needs them quickly. */
        isNatural: z.boolean().default(false),
      })
      .parse(req.body ?? {});
    await consumeForUser(claims, 'ttsRequestsUsed');

    const { actor, ...simple } = deliveryOf(matePersonOf(body.person), body.tone);
    try {
      const voice = await uzVoiceFn({
        text: body.text,
        uiLang: body.uiLang,
        voice: body.voice,
        ...(body.person ? simple : {}),
        ...(body.person && body.isNatural ? { actor } : {}),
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

  // 8) TTS Synthesis Endpoint (with R2 cache support)
  app.post('/api/v1/tts/speak', async (req, reply) => {
    const user = await kit.requireUser(req);
    const body = TtsSpeakBody.parse(req.body);
    await deps.quotaGuard.consume(user.id, user.isPro, 'ttsRequestsUsed');
    const tts = await usualVoice.speakTo(user.id, {
      text: body.text,
      targetAccent: body.targetAccent,
      speaker: body.speaker ?? readerOf(user.voices),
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

    // Answered before the work is done: Telegram repeats an update it has waited too long for
    void app.tiloraBot
      .handle(req.body as TelegramUpdate)
      .catch((err: unknown) =>
        console.error('[TelegramBot]', err instanceof Error ? err.message : err),
      );
    return { ok: true };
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

    if (user && (await ensureDailyWords(kit, user, query.topic))) scheduleMemoryRefresh(claims.sub);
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
        at: z.iso.datetime().optional(),
      })
      .parse(req.body ?? {});

    const at = reviewMoment(body.at, word.lastUsedAt);
    if (!at) return { word, review: null };
    const review = computeSm2ReviewUpdate(word, body.grade, at);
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

  registerClipRoutes(app, kit);
  registerTalkRoutes(app, kit);
  registerHelpRoutes(app, kit);
  const openLiveVoice = deps.openLiveVoiceFn ?? openGeminiLive;
  registerMateRoutes(app, kit, openLiveVoice);
  registerExamRoutes(app, kit);
  registerCoachRoutes(app, kit);
  registerGroupRoutes(app, kit);
  registerSceneRoutes(app, kit);
  registerLiveRoutes(
    app,
    kit,
    deps.openLiveVoiceFn ??
      callWithReader({
        native: openGeminiLive,
        ears: openGeminiEars,
        generate: kit.generate,
        read: streamGeminiTts,
        mannerOf: (name) => MATE_PEOPLE.find((it) => it.liveVoice === name)?.manner ?? '',
        isResting: areUzbekReadersResting,
      }),
  );
  registerSoundRoutes(app, kit);
  registerWordRoutes(app, kit);
  registerTelegramRoutes(app, kit, {
    doors,
    addressOf: clientIp,
    limit: async (key, { max, windowSec }) => {
      const res = await attempts.hit(key, max, windowSec);
      return res.allowed ? null : res.retryAfterSec;
    },
  });

  return app;
}

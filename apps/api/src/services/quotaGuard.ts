import type { Redis } from 'ioredis';
import { env } from '../config/env.js';

/** What is left of something without a limit. */
const UNLIMITED_SEC = 999_999;

export interface DailyQuotaState {
  dateKey: string;
  accentTestsUsed: number;
  voiceSecUsed: number;
  accentTestsRemaining: number;
  voiceSecRemaining: number;
  examsRemaining: number;
  /** Seconds of live talk left today; without Pro those of the free trial. */
  liveSecRemaining: number;
  /** Lines left today with the Uzbek companion. */
  mateTurnsRemaining: number;
  isPro: boolean;
}

export const isEndless = (sec: number): boolean => sec >= UNLIMITED_SEC;

export const QUOTA_METRICS = [
  'accentTestsUsed',
  'voiceSecUsed',
  'textTurnsUsed',
  'ttsRequestsUsed',
  'vocabAiUsed',
  'memoryAnalysesUsed',
  'examsUsed',
  'liveSecUsed',
  'mateTurnsUsed',
  'refundsUsed',
] as const;

export type QuotaMetric = (typeof QUOTA_METRICS)[number];
export type DailyUsage = Record<QuotaMetric, number>;

export const EMPTY_DAILY_USAGE: DailyUsage = {
  accentTestsUsed: 0,
  voiceSecUsed: 0,
  textTurnsUsed: 0,
  ttsRequestsUsed: 0,
  vocabAiUsed: 0,
  memoryAnalysesUsed: 0,
  examsUsed: 0,
  liveSecUsed: 0,
  mateTurnsUsed: 0,
  refundsUsed: 0,
};

export interface QuotaPersistenceAdapter {
  getDailyQuota(userId: string, dateKey: string): Promise<DailyUsage>;
  /** Must add `delta` atomically and return the row after the change; `QuotaGuard` relies on it. */
  incrementDailyUsage(
    userId: string,
    dateKey: string,
    metric: QuotaMetric,
    delta: number,
  ): Promise<DailyUsage>;
  /** All days together. */
  getTotalUsage(userId: string, metric: QuotaMetric): Promise<number>;
}

/**
 * Computes the `YYYY-MM-DD` key in Asia/Tashkent (UTC+5) timezone (Section 4.2).
 */
export function getTashkentDateKey(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

export type QuotaType =
  | 'accent_test'
  | 'voice_seconds'
  | 'text_turns'
  | 'tts_requests'
  | 'vocab_ai'
  | 'memory_analyses'
  | 'exams'
  | 'live_seconds'
  | 'mate_turns';

export class QuotaExceededError extends Error {
  public readonly statusCode = 429;
  public readonly quotaType: QuotaType;

  constructor(quotaType: QuotaType, message: string) {
    super(message);
    this.name = 'QuotaExceededError';
    this.quotaType = quotaType;
  }
}

export interface DailyLimits {
  freeAccentTests: number;
  freeVoiceSec: number;
  freeTextTurns: number;
  freeTtsRequests: number;
  freeVocabAi: number;
  freeMemoryAnalyses: number;
  freeExams: number;
  freeLiveSec: number;
  /** Not every day but once: everybody can try a live talk. */
  freeLiveTrialSec: number;
  /** Below zero there is no limit. */
  proLiveSec: number;
  /** Kept apart from the English talks, so that one does not eat up the other. */
  freeMateTurns: number;
}

type MeteredMetric = Exclude<QuotaMetric, 'refundsUsed'>;

const METRIC_RULES: Record<
  MeteredMetric,
  {
    limitKey: keyof DailyLimits;
    /** Without one, Pro has no limit. */
    proLimitKey?: keyof DailyLimits;
    quotaType: QuotaType;
    message: string;
  }
> = {
  accentTestsUsed: {
    limitKey: 'freeAccentTests',
    quotaType: 'accent_test',
    message:
      "Bepul kunlik aksent testi limiti tugadi. Ertaga qayta urinib ko'ring yoki Pro obunasiga o'ting.",
  },
  voiceSecUsed: {
    limitKey: 'freeVoiceSec',
    quotaType: 'voice_seconds',
    message: 'Kunlik bepul suhbat limiti tugadi.',
  },
  textTurnsUsed: {
    limitKey: 'freeTextTurns',
    quotaType: 'text_turns',
    message: 'Kunlik bepul matnli suhbat limiti tugadi.',
  },
  ttsRequestsUsed: {
    limitKey: 'freeTtsRequests',
    quotaType: 'tts_requests',
    message: 'Kunlik bepul ovoz sintezi limiti tugadi.',
  },
  vocabAiUsed: {
    limitKey: 'freeVocabAi',
    quotaType: 'vocab_ai',
    message: "Kunlik bepul lug'at AI limiti tugadi. Ertaga yangi so'zlar ochiladi.",
  },
  memoryAnalysesUsed: {
    limitKey: 'freeMemoryAnalyses',
    quotaType: 'memory_analyses',
    message: 'Kunlik bepul AI xotira tahlili limiti tugadi.',
  },
  examsUsed: {
    limitKey: 'freeExams',
    quotaType: 'exams',
    message: 'Bugungi bepul imtihon ishlatib bo‘lingan. Ertaga yangisi ochiladi.',
  },
  liveSecUsed: {
    limitKey: 'freeLiveSec',
    proLimitKey: 'proLiveSec',
    quotaType: 'live_seconds',
    message: 'Bugungi jonli suhbat vaqti tugadi.',
  },
  mateTurnsUsed: {
    limitKey: 'freeMateTurns',
    quotaType: 'mate_turns',
    message: 'Bugungi bepul suhbat tugadi. Ertaga davom etamiz.',
  },
};

/** Less live time than this is not enough to say hello and be answered. */
const LEAST_CALL_SEC = 20;

const worthOffering = (state: DailyQuotaState): DailyQuotaState =>
  state.liveSecRemaining < LEAST_CALL_SEC ? { ...state, liveSecRemaining: 0 } : state;

/** Failed AI calls are given back, but only this often: broken audio must not become free calls. */
const MAX_DAILY_REFUNDS = 5;

/**
 * Enforces the free daily limits (Tashkent UTC+5). The persistence layer owns the counters: each
 * use is added atomically first and judged by the returned total, so parallel requests cannot all
 * pass the same check. Redis only holds a copy that the Go voice gateway reads before a turn.
 */
export class QuotaGuard {
  private readonly limits: DailyLimits;

  constructor(
    private readonly persistence: QuotaPersistenceAdapter,
    private readonly redis?: Redis | null,
    limits: Partial<DailyLimits> = {},
  ) {
    this.limits = {
      freeAccentTests: env.FREE_DAILY_ACCENT_TESTS,
      freeVoiceSec: env.FREE_DAILY_VOICE_SEC,
      freeTextTurns: env.FREE_DAILY_TEXT_TURNS,
      freeTtsRequests: env.FREE_DAILY_TTS_REQUESTS,
      freeVocabAi: env.FREE_DAILY_VOCAB_AI,
      freeMemoryAnalyses: env.FREE_DAILY_MEMORY_ANALYSES,
      freeExams: env.FREE_DAILY_EXAMS,
      freeLiveSec: env.FREE_DAILY_LIVE_SEC,
      freeLiveTrialSec: env.FREE_LIVE_TRIAL_SEC,
      proLiveSec: env.PRO_DAILY_LIVE_SEC,
      freeMateTurns: env.FREE_DAILY_MATE_TURNS,
      ...limits,
    };
  }

  public async getQuotaState(
    userId: string,
    isPro: boolean,
    now: Date = new Date(),
  ): Promise<DailyQuotaState> {
    const dateKey = getTashkentDateKey(now);
    const usage = await this.persistence.getDailyQuota(userId, dateKey);
    const trialLeft = await this.trialLeft(userId, isPro);
    return worthOffering(this.formatState(dateKey, usage, isPro, trialLeft));
  }

  /** Seconds of live talk everybody without Pro has once; below zero when they are used up. */
  private async trialLeft(userId: string, isPro: boolean): Promise<number> {
    if (isPro || this.limits.freeLiveTrialSec === 0) return -Infinity;
    const used = await this.persistence.getTotalUsage(userId, 'liveSecUsed');
    return this.limits.freeLiveTrialSec - used;
  }

  /**
   * Adds `amount` to a daily counter. A free user may start a use while anything is left, so the
   * last voice turn of the day can run past the limit once, but never several in parallel.
   */
  public async consume(
    userId: string,
    isPro: boolean,
    metric: MeteredMetric,
    amount = 1,
    now: Date = new Date(),
  ): Promise<DailyQuotaState> {
    const units = Math.max(1, Math.ceil(amount));
    const dateKey = getTashkentDateKey(now);
    const usage = await this.persistence.incrementDailyUsage(userId, dateKey, metric, units);

    const rule = METRIC_RULES[metric];
    const limitKey = isPro ? rule.proLimitKey : rule.limitKey;
    const trialLeft = await this.trialLeft(userId, isPro);
    const limit = limitKey === undefined ? -1 : this.limits[limitKey];
    const isUsedUp = limit >= 0 && usage[metric] - units >= limit;
    const isTrial = metric === 'liveSecUsed' && trialLeft + units > 0;
    if (isUsedUp && !isTrial) {
      await this.persistence.incrementDailyUsage(userId, dateKey, metric, -units);
      throw new QuotaExceededError(rule.quotaType, rule.message);
    }

    this.mirrorToRedis(userId, dateKey, usage);
    const state = this.formatState(dateKey, usage, isPro, trialLeft);
    // During a call the last seconds count as well
    return metric === 'liveSecUsed' ? state : worthOffering(state);
  }

  public consumeAccentTest(userId: string, isPro: boolean, now?: Date): Promise<DailyQuotaState> {
    return this.consume(userId, isPro, 'accentTestsUsed', 1, now);
  }

  public consumeVoiceSeconds(
    userId: string,
    isPro: boolean,
    seconds: number,
    now?: Date,
  ): Promise<DailyQuotaState> {
    return this.consume(userId, isPro, 'voiceSecUsed', seconds, now);
  }

  /** Gives a use back after a failure on our side. `dateKey` is the day it was charged to. */
  public async refund(
    userId: string,
    dateKey: string,
    metric: MeteredMetric,
    amount = 1,
  ): Promise<void> {
    const claimed = await this.persistence.incrementDailyUsage(userId, dateKey, 'refundsUsed', 1);
    if (claimed.refundsUsed > MAX_DAILY_REFUNDS) return;
    const units = Math.max(1, Math.ceil(amount));
    const usage = await this.persistence.incrementDailyUsage(userId, dateKey, metric, -units);
    this.mirrorToRedis(userId, dateKey, usage);
  }

  private mirrorToRedis(userId: string, dateKey: string, usage: DailyUsage): void {
    if (!this.redis) return;
    const key = `tilora:quota:${dateKey}:${userId}`;
    void this.redis
      .multi()
      .hset(key, {
        accentTestsUsed: String(usage.accentTestsUsed),
        voiceSecUsed: String(usage.voiceSecUsed),
      })
      .expire(key, 60 * 60 * 48)
      .exec()
      .catch(() => undefined);
  }

  private formatState(
    dateKey: string,
    usage: DailyUsage,
    isPro: boolean,
    trialLeft: number,
  ): DailyQuotaState {
    const { accentTestsUsed, voiceSecUsed } = usage;
    return {
      dateKey,
      accentTestsUsed,
      voiceSecUsed,
      accentTestsRemaining: isPro
        ? 999
        : Math.max(0, this.limits.freeAccentTests - accentTestsUsed),
      voiceSecRemaining: isPro
        ? UNLIMITED_SEC
        : Math.max(0, this.limits.freeVoiceSec - voiceSecUsed),
      examsRemaining: isPro ? 999 : Math.max(0, this.limits.freeExams - usage.examsUsed),
      liveSecRemaining:
        isPro && this.limits.proLiveSec < 0
          ? UNLIMITED_SEC
          : Math.max(
              0,
              trialLeft,
              (isPro ? this.limits.proLiveSec : this.limits.freeLiveSec) - usage.liveSecUsed,
            ),
      mateTurnsRemaining: isPro
        ? 999
        : Math.max(0, this.limits.freeMateTurns - usage.mateTurnsUsed),
      isPro,
    };
  }
}

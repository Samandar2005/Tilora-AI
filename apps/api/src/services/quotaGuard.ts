import type { Redis } from 'ioredis';
import { env } from '../config/env.js';

export interface DailyQuotaState {
  dateKey: string;
  accentTestsUsed: number;
  voiceSecUsed: number;
  accentTestsRemaining: number;
  voiceSecRemaining: number;
  examsRemaining: number;
  isPro: boolean;
}

export const QUOTA_METRICS = [
  'accentTestsUsed',
  'voiceSecUsed',
  'textTurnsUsed',
  'ttsRequestsUsed',
  'vocabAiUsed',
  'memoryAnalysesUsed',
  'examsUsed',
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
  | 'exams';

export class QuotaExceededError extends Error {
  public readonly statusCode = 429;
  public readonly quotaType: QuotaType;

  constructor(quotaType: QuotaType, message: string) {
    super(message);
    this.name = 'QuotaExceededError';
    this.quotaType = quotaType;
  }
}

export interface FreeDailyLimits {
  freeAccentTests: number;
  freeVoiceSec: number;
  freeTextTurns: number;
  freeTtsRequests: number;
  freeVocabAi: number;
  freeMemoryAnalyses: number;
  freeExams: number;
}

type MeteredMetric = Exclude<QuotaMetric, 'refundsUsed'>;

const METRIC_RULES: Record<
  MeteredMetric,
  { limitKey: keyof FreeDailyLimits; quotaType: QuotaType; message: string }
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
};

/** Failed AI calls are given back, but only this often: broken audio must not become free calls. */
const MAX_DAILY_REFUNDS = 5;

/**
 * Enforces the free daily limits (Tashkent UTC+5). The persistence layer owns the counters: each
 * use is added atomically first and judged by the returned total, so parallel requests cannot all
 * pass the same check. Redis only holds a copy that the Go voice gateway reads before a turn.
 */
export class QuotaGuard {
  private readonly limits: FreeDailyLimits;

  constructor(
    private readonly persistence: QuotaPersistenceAdapter,
    private readonly redis?: Redis | null,
    limits: Partial<FreeDailyLimits> = {},
  ) {
    this.limits = {
      freeAccentTests: env.FREE_DAILY_ACCENT_TESTS,
      freeVoiceSec: env.FREE_DAILY_VOICE_SEC,
      freeTextTurns: env.FREE_DAILY_TEXT_TURNS,
      freeTtsRequests: env.FREE_DAILY_TTS_REQUESTS,
      freeVocabAi: env.FREE_DAILY_VOCAB_AI,
      freeMemoryAnalyses: env.FREE_DAILY_MEMORY_ANALYSES,
      freeExams: env.FREE_DAILY_EXAMS,
      ...limits,
    };
  }

  public async getQuotaState(
    userId: string,
    isPro: boolean,
    now: Date = new Date(),
  ): Promise<DailyQuotaState> {
    const dateKey = getTashkentDateKey(now);
    return this.formatState(dateKey, await this.persistence.getDailyQuota(userId, dateKey), isPro);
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
    if (!isPro && usage[metric] - units >= this.limits[rule.limitKey]) {
      await this.persistence.incrementDailyUsage(userId, dateKey, metric, -units);
      throw new QuotaExceededError(rule.quotaType, rule.message);
    }

    this.mirrorToRedis(userId, dateKey, usage);
    return this.formatState(dateKey, usage, isPro);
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

  private formatState(dateKey: string, usage: DailyUsage, isPro: boolean): DailyQuotaState {
    const { accentTestsUsed, voiceSecUsed } = usage;
    return {
      dateKey,
      accentTestsUsed,
      voiceSecUsed,
      accentTestsRemaining: isPro ? 999 : Math.max(0, this.limits.freeAccentTests - accentTestsUsed),
      voiceSecRemaining: isPro ? 999_999 : Math.max(0, this.limits.freeVoiceSec - voiceSecUsed),
      examsRemaining: isPro ? 999 : Math.max(0, this.limits.freeExams - usage.examsUsed),
      isPro,
    };
  }
}

import type { Redis } from 'ioredis';
import { env } from '../config/env.js';

export interface DailyQuotaState {
  dateKey: string;
  accentTestsUsed: number;
  voiceSecUsed: number;
  accentTestsRemaining: number;
  voiceSecRemaining: number;
  isPro: boolean;
}

export interface QuotaPersistenceAdapter {
  getDailyQuota(userId: string, dateKey: string): Promise<{ accentTestsUsed: number; voiceSecUsed: number }>;
  incrementAccentTest(userId: string, dateKey: string): Promise<{ accentTestsUsed: number; voiceSecUsed: number }>;
  incrementVoiceSec(userId: string, dateKey: string, seconds: number): Promise<{ accentTestsUsed: number; voiceSecUsed: number }>;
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

export class QuotaExceededError extends Error {
  public readonly statusCode = 429;
  public readonly quotaType: 'accent_test' | 'voice_seconds';

  constructor(quotaType: 'accent_test' | 'voice_seconds', message: string) {
    super(message);
    this.name = 'QuotaExceededError';
    this.quotaType = quotaType;
  }
}

/**
 * Enforces Zero-Budget Free Tier daily limits (1 accent test + 180s voice/day, Tashkent UTC+5).
 * Uses Redis atomic counters when available and synchronizes to PostgreSQL.
 */
export class QuotaGuard {
  constructor(
    private readonly persistence: QuotaPersistenceAdapter,
    private readonly redis?: Redis | null,
    private readonly limits = {
      freeAccentTests: env.FREE_DAILY_ACCENT_TESTS,
      freeVoiceSec: env.FREE_DAILY_VOICE_SEC,
    },
  ) {}

  private redisKey(userId: string, dateKey: string): string {
    return `tilora:quota:${dateKey}:${userId}`;
  }

  public async getQuotaState(userId: string, isPro: boolean, now: Date = new Date()): Promise<DailyQuotaState> {
    const dateKey = getTashkentDateKey(now);

    if (this.redis) {
      const key = this.redisKey(userId, dateKey);
      const raw = await this.redis.hgetall(key);
      if (raw && (raw.accentTestsUsed !== undefined || raw.voiceSecUsed !== undefined)) {
        const accentTestsUsed = Number(raw.accentTestsUsed ?? 0);
        const voiceSecUsed = Number(raw.voiceSecUsed ?? 0);
        return this.formatState(dateKey, accentTestsUsed, voiceSecUsed, isPro);
      }
    }

    const dbQuota = await this.persistence.getDailyQuota(userId, dateKey);
    if (this.redis) {
      const key = this.redisKey(userId, dateKey);
      await this.redis.hset(key, {
        accentTestsUsed: String(dbQuota.accentTestsUsed),
        voiceSecUsed: String(dbQuota.voiceSecUsed),
      });
      await this.redis.expire(key, 60 * 60 * 48);
    }

    return this.formatState(dateKey, dbQuota.accentTestsUsed, dbQuota.voiceSecUsed, isPro);
  }

  public async consumeAccentTest(userId: string, isPro: boolean, now: Date = new Date()): Promise<DailyQuotaState> {
    const state = await this.getQuotaState(userId, isPro, now);
    if (!isPro && state.accentTestsUsed >= this.limits.freeAccentTests) {
      throw new QuotaExceededError(
        'accent_test',
        "Bepul kunlik aksent testi limiti tugadi (kuniga 1 ta). Ertaga qayta urinib ko'ring yoki Pro obunasiga o'ting.",
      );
    }

    const dateKey = state.dateKey;
    if (this.redis) {
      const key = this.redisKey(userId, dateKey);
      const newVal = await this.redis.hincrby(key, 'accentTestsUsed', 1);
      await this.redis.expire(key, 60 * 60 * 48);
      if (!isPro && newVal > this.limits.freeAccentTests) {
        await this.redis.hincrby(key, 'accentTestsUsed', -1);
        throw new QuotaExceededError(
          'accent_test',
          "Bepul kunlik aksent testi limiti tugadi (kuniga 1 ta).",
        );
      }
    }

    const updated = await this.persistence.incrementAccentTest(userId, dateKey);
    return this.formatState(dateKey, updated.accentTestsUsed, updated.voiceSecUsed, isPro);
  }

  public async consumeVoiceSeconds(
    userId: string,
    isPro: boolean,
    seconds: number,
    now: Date = new Date(),
  ): Promise<DailyQuotaState> {
    const clampedSec = Math.max(0, Math.ceil(seconds));
    const state = await this.getQuotaState(userId, isPro, now);

    if (!isPro && state.voiceSecUsed >= this.limits.freeVoiceSec) {
      throw new QuotaExceededError(
        'voice_seconds',
        'Kunlik bepul suhbat limiti tugadi (kuniga 3 daqiqa / 180 soniya).',
      );
    }

    const dateKey = state.dateKey;
    if (this.redis && clampedSec > 0) {
      const key = this.redisKey(userId, dateKey);
      await this.redis.hincrby(key, 'voiceSecUsed', clampedSec);
      await this.redis.expire(key, 60 * 60 * 48);
    }

    const updated = await this.persistence.incrementVoiceSec(userId, dateKey, clampedSec);
    return this.formatState(dateKey, updated.accentTestsUsed, updated.voiceSecUsed, isPro);
  }

  private formatState(
    dateKey: string,
    accentTestsUsed: number,
    voiceSecUsed: number,
    isPro: boolean,
  ): DailyQuotaState {
    return {
      dateKey,
      accentTestsUsed,
      voiceSecUsed,
      accentTestsRemaining: isPro ? 999 : Math.max(0, this.limits.freeAccentTests - accentTestsUsed),
      voiceSecRemaining: isPro ? 999_999 : Math.max(0, this.limits.freeVoiceSec - voiceSecUsed),
      isPro,
    };
  }
}

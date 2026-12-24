import type { Redis } from 'ioredis';
import { getTashkentDateKey } from '../services/quotaGuard.js';

export type CooldownCategory =
  | 'rpm_burst'
  | 'daily_limit'
  | 'weekly_limit'
  | 'credit_exhausted'
  | 'auth_or_retired'
  | 'manual';

export interface CooldownEntry {
  untilMs: number;
  reason: string;
  category: CooldownCategory;
  updatedAtMs: number;
}

export interface ProviderDailyUsage {
  dateKey: string;
  requests: number;
  errors: number;
  estimatedTokens: number;
  estimatedNeurons: number;
  avgLatencyMs: number;
}

export type CreditExhaustedListener = (event: {
  provider: string;
  reason: string;
  category: CooldownCategory;
}) => void;

/**
 * Computes an adaptive cooldown duration based on why a provider failed.
 * Keeps transient RPM bursts short (45s), daily/weekly caps scoped, and
 * depleted one-time credits locked for 24h so traffic skips them in 0ms.
 */
export function computeCooldownDurationMs(
  category: CooldownCategory,
  nowMs: number = Date.now(),
): number {
  switch (category) {
    case 'rpm_burst':
      return 45_000;
    case 'daily_limit': {
      // UTC+5 Tashkent midnight reset boundary (clamped 1h..24h)
      const uztOffsetMs = 5 * 3600_000;
      const uztNow = nowMs + uztOffsetMs;
      const nextMidnightUzt = Math.floor(uztNow / 86_400_000 + 1) * 86_400_000;
      const remaining = nextMidnightUzt - uztNow;
      return Math.max(3600_000, Math.min(86_400_000, remaining));
    }
    case 'weekly_limit':
      return 6 * 3600_000;
    case 'credit_exhausted':
      return 24 * 3600_000;
    case 'auth_or_retired':
      return 30 * 60_000;
    case 'manual':
    default:
      return 15 * 60_000;
  }
}

/**
 * Multi-tier circuit breaker, RPM token-bucket pacer, and daily usage/neuron tracker
 * with optional Redis persistence across container restarts.
 */
async function scanKeys(redis: Redis, pattern: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor = '0';
  do {
    const [nextCursor, batch] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
    cursor = nextCursor;
    keys.push(...batch);
  } while (cursor !== '0');
  return keys;
}

export class ProviderCooldownMap {
  private readonly blockedUntil = new Map<string, CooldownEntry>();
  private readonly rpmWindows = new Map<string, number[]>();
  private readonly dailyUsage = new Map<string, ProviderDailyUsage>();
  private readonly transientErrorStreaks = new Map<string, number>();
  private redis: Redis | null = null;
  private onExhausted: CreditExhaustedListener | null = null;

  constructor(private readonly namespace: string = 'default') {}

  public attachRedis(redis: Redis | null): void {
    this.redis = redis;
  }

  public setCreditExhaustedListener(listener: CreditExhaustedListener | null): void {
    this.onExhausted = listener;
  }

  private cooldownRedisKey(provider: string): string {
    return `tilora:ai:cooldown:${this.namespace}:${provider}`;
  }

  private usageRedisKey(dateKey: string, provider: string): string {
    return `tilora:ai:usage:${this.namespace}:${dateKey}:${provider}`;
  }

  public isCoolingDown(provider: string, nowMs: number = Date.now()): boolean {
    const entry = this.blockedUntil.get(provider);
    if (!entry) return false;
    if (nowMs >= entry.untilMs) {
      this.blockedUntil.delete(provider);
      return false;
    }
    return true;
  }

  public getEntry(provider: string, nowMs: number = Date.now()): CooldownEntry | null {
    if (!this.isCoolingDown(provider, nowMs)) return null;
    return this.blockedUntil.get(provider) ?? null;
  }

  public getAllEntries(nowMs: number = Date.now()): Record<string, CooldownEntry> {
    const out: Record<string, CooldownEntry> = {};
    for (const key of Array.from(this.blockedUntil.keys())) {
      const entry = this.getEntry(key, nowMs);
      if (entry) out[key] = entry;
    }
    return out;
  }

  public markCooldown(
    provider: string,
    durationMs: number,
    reason: string,
    nowMs: number = Date.now(),
    category: CooldownCategory = 'manual',
  ): void {
    const safeDuration = Math.max(1_000, durationMs);
    const entry: CooldownEntry = {
      untilMs: nowMs + safeDuration,
      reason,
      category,
      updatedAtMs: nowMs,
    };
    this.blockedUntil.set(provider, entry);

    if (this.redis) {
      const key = this.cooldownRedisKey(provider);
      void this.redis
        .set(key, JSON.stringify(entry), 'PX', safeDuration)
        .catch(() => undefined);
    }

    if (category === 'credit_exhausted' && this.onExhausted) {
      try {
        this.onExhausted({ provider, reason, category });
      } catch {
        // Alert hook must never disrupt routing
      }
    }
  }

  public clear(provider?: string): void {
    if (provider) {
      this.blockedUntil.delete(provider);
      this.rpmWindows.delete(provider);
      this.transientErrorStreaks.delete(provider);
      if (this.redis) {
        void this.redis.del(this.cooldownRedisKey(provider)).catch(() => undefined);
      }
    } else {
      this.blockedUntil.clear();
      this.rpmWindows.clear();
      this.dailyUsage.clear();
      this.transientErrorStreaks.clear();
    }
  }

  /**
   * Quarantines chronically hanging/timing-out endpoints for 60s after `threshold`
   * consecutive transient failures so live voice turns do not stall on dead relays.
   */
  public recordTransientFailure(
    provider: string,
    reason: string,
    threshold: number = 2,
    cooldownMs: number = 60_000,
    nowMs: number = Date.now(),
  ): boolean {
    const streak = (this.transientErrorStreaks.get(provider) ?? 0) + 1;
    this.transientErrorStreaks.set(provider, streak);
    if (streak >= threshold) {
      this.transientErrorStreaks.delete(provider);
      this.markCooldown(provider, cooldownMs, `transient_streak:${reason}`, nowMs, 'rpm_burst');
      return true;
    }
    return false;
  }

  /** Call after a success, so that only *consecutive* failures quarantine a provider. */
  public clearTransientFailures(provider: string): void {
    this.transientErrorStreaks.delete(provider);
  }

  /**
   * Sliding 60s local RPM limiter so low-RPM free tiers (e.g., Cerebras 5 RPM)
   * skip gracefully in 0ms instead of stacking HTTP 429 failures.
   */
  public tryConsumeRpmSlot(
    provider: string,
    maxRpm?: number,
    nowMs: number = Date.now(),
  ): boolean {
    if (!maxRpm || maxRpm <= 0) return true;
    const cutoff = nowMs - 60_000;
    const timestamps = (this.rpmWindows.get(provider) ?? []).filter((ts) => ts > cutoff);
    if (timestamps.length >= maxRpm) {
      this.rpmWindows.set(provider, timestamps);
      return false;
    }
    timestamps.push(nowMs);
    this.rpmWindows.set(provider, timestamps);
    return true;
  }

  public recordUsage(
    provider: string,
    stats: {
      success: boolean;
      estimatedTokens?: number;
      estimatedNeurons?: number;
      latencyMs?: number;
    },
    nowMs: number = Date.now(),
  ): ProviderDailyUsage {
    const dateKey = getTashkentDateKey(new Date(nowMs));
    const mapKey = `${dateKey}:${provider}`;
    const current = this.dailyUsage.get(mapKey) ?? {
      dateKey,
      requests: 0,
      errors: 0,
      estimatedTokens: 0,
      estimatedNeurons: 0,
      avgLatencyMs: 0,
    };

    const reqInc = stats.success ? 1 : 0;
    const errInc = stats.success ? 0 : 1;
    const tokInc = Math.max(0, Math.round(stats.estimatedTokens ?? 0));
    const neuInc = Math.max(0, Math.round(stats.estimatedNeurons ?? 0));

    if (stats.success) {
      this.transientErrorStreaks.delete(provider);
      if (typeof stats.latencyMs === 'number' && stats.latencyMs >= 0) {
        current.avgLatencyMs =
          current.requests === 0
            ? Math.round(stats.latencyMs)
            : Math.round(current.avgLatencyMs * 0.7 + stats.latencyMs * 0.3);
      }
    }

    current.requests += reqInc;
    current.errors += errInc;
    current.estimatedTokens += tokInc;
    current.estimatedNeurons += neuInc;
    this.dailyUsage.set(mapKey, current);

    if (this.redis) {
      const rKey = this.usageRedisKey(dateKey, provider);
      const multi = this.redis.multi();
      if (reqInc > 0) multi.hincrby(rKey, 'requests', reqInc);
      if (errInc > 0) multi.hincrby(rKey, 'errors', errInc);
      if (tokInc > 0) multi.hincrby(rKey, 'estimatedTokens', tokInc);
      if (neuInc > 0) multi.hincrby(rKey, 'estimatedNeurons', neuInc);
      if (current.avgLatencyMs > 0) multi.hset(rKey, 'avgLatencyMs', String(current.avgLatencyMs));
      multi.expire(rKey, 48 * 3600);
      void multi.exec().catch(() => undefined);
    }

    return current;
  }

  public recordLatency(
    provider: string,
    latencyMs: number,
    nowMs: number = Date.now(),
  ): void {
    const dateKey = getTashkentDateKey(new Date(nowMs));
    const mapKey = `${dateKey}:${provider}`;
    const current = this.dailyUsage.get(mapKey) ?? {
      dateKey,
      requests: 0,
      errors: 0,
      estimatedTokens: 0,
      estimatedNeurons: 0,
      avgLatencyMs: 0,
    };
    const rounded = Math.max(0, Math.round(latencyMs));
    current.avgLatencyMs =
      current.avgLatencyMs === 0 ? rounded : Math.round(current.avgLatencyMs * 0.7 + rounded * 0.3);
    this.dailyUsage.set(mapKey, current);
    this.transientErrorStreaks.delete(provider);
  }

  public getDailyUsage(provider: string, nowMs: number = Date.now()): ProviderDailyUsage {
    const dateKey = getTashkentDateKey(new Date(nowMs));
    return (
      this.dailyUsage.get(`${dateKey}:${provider}`) ?? {
        dateKey,
        requests: 0,
        errors: 0,
        estimatedTokens: 0,
        estimatedNeurons: 0,
        avgLatencyMs: 0,
      }
    );
  }

  public isDailyBudgetExceeded(
    provider: string,
    limits: { maxDailyRequests?: number; maxDailyNeurons?: number },
    nowMs: number = Date.now(),
  ): boolean {
    const usage = this.getDailyUsage(provider, nowMs);
    if (limits.maxDailyRequests && usage.requests >= limits.maxDailyRequests) {
      return true;
    }
    if (limits.maxDailyNeurons && usage.estimatedNeurons >= limits.maxDailyNeurons) {
      return true;
    }
    return false;
  }

  /**
   * Hydrates active cooldowns and today's usage counters from Redis after restart.
   */
  public async hydrateFromRedis(nowMs: number = Date.now()): Promise<void> {
    if (!this.redis) return;
    const prefix = `tilora:ai:cooldown:${this.namespace}:`;
    const cooldownKeys = await scanKeys(this.redis, `${prefix}*`).catch(() => [] as string[]);
    for (const key of cooldownKeys) {
      const provider = key.slice(prefix.length);
      const raw = await this.redis.get(key).catch(() => null);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as CooldownEntry;
        if (parsed.untilMs > nowMs) {
          this.blockedUntil.set(provider, parsed);
        }
      } catch {
        // Ignore malformed entry
      }
    }

    const dateKey = getTashkentDateKey(new Date(nowMs));
    const usagePrefix = `tilora:ai:usage:${this.namespace}:${dateKey}:`;
    const usageKeys = await scanKeys(this.redis, `${usagePrefix}*`).catch(() => [] as string[]);
    for (const key of usageKeys) {
      const provider = key.slice(usagePrefix.length);
      const raw = await this.redis.hgetall(key).catch(() => ({} as Record<string, string>));
      this.dailyUsage.set(`${dateKey}:${provider}`, {
        dateKey,
        requests: Number(raw.requests ?? 0),
        errors: Number(raw.errors ?? 0),
        estimatedTokens: Number(raw.estimatedTokens ?? 0),
        estimatedNeurons: Number(raw.estimatedNeurons ?? 0),
        avgLatencyMs: Number(raw.avgLatencyMs ?? 0),
      });
    }
  }
}

export const audioProviderCooldown = new ProviderCooldownMap('audio');
export const llmProviderCooldown = new ProviderCooldownMap('llm');

export async function attachCooldownRedis(redis: Redis | null): Promise<void> {
  audioProviderCooldown.attachRedis(redis);
  llmProviderCooldown.attachRedis(redis);
  if (redis) {
    await Promise.all([
      audioProviderCooldown.hydrateFromRedis(),
      llmProviderCooldown.hydrateFromRedis(),
    ]);
  }
}

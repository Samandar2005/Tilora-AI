import type { Redis } from 'ioredis';

export interface AttemptResult {
  allowed: boolean;
  /** Seconds until the window ends and the counter starts again. */
  retryAfterSec: number;
}

const MAX_MEMORY_KEYS = 20_000;

/**
 * Counts attempts in fixed windows. An attempt is counted *before* it runs, so parallel guesses
 * cannot slip through together. Uses Redis when available (shared, survives restarts) and falls
 * back to process memory, never to "unlimited".
 */
export class AttemptLimiter {
  private readonly windows = new Map<string, { count: number; resetAtMs: number }>();

  constructor(private readonly redis?: Redis | null) {}

  public async hit(key: string, limit: number, windowSec: number): Promise<AttemptResult> {
    const { count, ttlSec } =
      (await this.hitRedis(key, windowSec)) ?? this.hitMemory(key, windowSec);
    return { allowed: count <= limit, retryAfterSec: Math.max(1, ttlSec) };
  }

  /** Forgets a counter, e.g. after a correct password. */
  public async clear(key: string): Promise<void> {
    this.windows.delete(key);
    await this.redis?.del(this.redisKey(key)).catch(() => undefined);
  }

  private redisKey(key: string): string {
    return `tilora:attempts:${key}`;
  }

  private async hitRedis(
    key: string,
    windowSec: number,
  ): Promise<{ count: number; ttlSec: number } | null> {
    if (!this.redis) return null;
    try {
      const rKey = this.redisKey(key);
      const replies = await this.redis
        .multi()
        .set(rKey, 0, 'EX', windowSec, 'NX')
        .incr(rKey)
        .ttl(rKey)
        .exec();
      const count = Number(replies?.[1]?.[1]);
      const ttlSec = Number(replies?.[2]?.[1]);
      return Number.isFinite(count) && count > 0 ? { count, ttlSec } : null;
    } catch {
      return null;
    }
  }

  private hitMemory(key: string, windowSec: number): { count: number; ttlSec: number } {
    const now = Date.now();
    if (this.windows.size >= MAX_MEMORY_KEYS) {
      for (const [k, w] of this.windows) if (w.resetAtMs <= now) this.windows.delete(k);
    }
    let window = this.windows.get(key);
    if (!window || window.resetAtMs <= now) {
      window = { count: 0, resetAtMs: now + windowSec * 1000 };
      this.windows.set(key, window);
    }
    window.count += 1;
    return { count: window.count, ttlSec: Math.ceil((window.resetAtMs - now) / 1000) };
  }
}

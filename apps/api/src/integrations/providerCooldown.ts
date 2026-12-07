/**
 * Lightweight in-memory circuit-breaker cooldown for misconfigured/revoked keys (401/403)
 * or rate-limited providers so subsequent calls skip broken endpoints in 0ms.
 */
export class ProviderCooldownMap {
  private readonly blockedUntil = new Map<string, { untilMs: number; reason: string }>();

  public isCoolingDown(provider: string, nowMs: number = Date.now()): boolean {
    const entry = this.blockedUntil.get(provider);
    if (!entry) return false;
    if (nowMs >= entry.untilMs) {
      this.blockedUntil.delete(provider);
      return false;
    }
    return true;
  }

  public markCooldown(
    provider: string,
    durationMs: number,
    reason: string,
    nowMs: number = Date.now(),
  ): void {
    this.blockedUntil.set(provider, { untilMs: nowMs + durationMs, reason });
  }

  public clear(provider?: string): void {
    if (provider) {
      this.blockedUntil.delete(provider);
    } else {
      this.blockedUntil.clear();
    }
  }
}

export const audioProviderCooldown = new ProviderCooldownMap();

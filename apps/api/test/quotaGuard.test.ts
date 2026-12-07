import { describe, expect, it } from 'vitest';
import { getTashkentDateKey, QuotaExceededError, QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

describe('Tashkent UTC+5 Daily Quota Guard', () => {
  it('computes YYYY-MM-DD in Asia/Tashkent (UTC+5)', () => {
    // 2026-12-06 20:00 UTC == 2026-12-07 01:00 Tashkent
    const utcEvening = new Date('2026-12-06T20:00:00Z');
    expect(getTashkentDateKey(utcEvening)).toBe('2026-12-07');
  });

  it('enforces 1 free accent test and 180s free voice limit per day', async () => {
    const store = new InMemoryTiloraStore();
    const guard = new QuotaGuard(store, null, { freeAccentTests: 1, freeVoiceSec: 180 });
    const now = new Date('2026-12-07T06:00:00Z');

    const first = await guard.consumeAccentTest('usr_1', false, now);
    expect(first.accentTestsUsed).toBe(1);
    expect(first.accentTestsRemaining).toBe(0);

    await expect(guard.consumeAccentTest('usr_1', false, now)).rejects.toThrow(QuotaExceededError);

    const v1 = await guard.consumeVoiceSeconds('usr_1', false, 120, now);
    expect(v1.voiceSecRemaining).toBe(60);

    const v2 = await guard.consumeVoiceSeconds('usr_1', false, 60, now);
    expect(v2.voiceSecRemaining).toBe(0);

    await expect(guard.consumeVoiceSeconds('usr_1', false, 10, now)).rejects.toThrow(
      QuotaExceededError,
    );
  });

  it('allows unlimited tests and speech for Pro subscribers', async () => {
    const store = new InMemoryTiloraStore();
    const guard = new QuotaGuard(store, null, { freeAccentTests: 1, freeVoiceSec: 180 });
    const now = new Date('2026-12-07T06:00:00Z');

    await guard.consumeAccentTest('usr_pro', true, now);
    const second = await guard.consumeAccentTest('usr_pro', true, now);
    expect(second.accentTestsUsed).toBe(2);
    expect(second.isPro).toBe(true);
  });
});

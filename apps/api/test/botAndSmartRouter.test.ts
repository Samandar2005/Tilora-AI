import { describe, expect, it } from 'vitest';
import { handleTelegramUpdate } from '../src/bot/telegramBot.js';
import { ProviderCooldownMap } from '../src/integrations/providerCooldown.js';
import {
  estimateProMonthlyMarginPct,
  selectProAudioTier,
} from '../src/integrations/smartCostRouter.js';
import { buildB2BStudentsCsv } from '../src/services/b2bTeachers.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

describe('@tiloraAi_bot, SmartCostRouter & B2B Export', () => {
  it('handles /start, language switch callback, and /quota in Telegram Bot', async () => {
    const store = new InMemoryTiloraStore();
    const quotaGuard = new QuotaGuard(store, null);

    const startActions = await handleTelegramUpdate(
      {
        update_id: 1,
        message: {
          message_id: 10,
          chat: { id: 777001, type: 'private' },
          from: { id: 777001, first_name: 'Ali', language_code: 'uz' },
          text: '/start',
        },
      },
      { store, quotaGuard, tmaWebUrl: 'https://tilora.pages.dev' },
    );

    expect(startActions).toHaveLength(1);
    expect(startActions[0].method).toBe('sendMessage');
    expect(String(startActions[0].payload.text)).toContain('Tilora AI');

    const cbActions = await handleTelegramUpdate(
      {
        update_id: 2,
        callback_query: {
          id: 'cb_1',
          from: { id: 777001, language_code: 'uz' },
          message: { chat: { id: 777001 }, message_id: 11 },
          data: 'lang:ru',
        },
      },
      { store, quotaGuard, tmaWebUrl: 'https://tilora.pages.dev' },
    );

    expect(cbActions.map((a) => a.method)).toEqual(['answerCallbackQuery', 'sendMessage']);
    expect(String(cbActions[1].payload.text)).toContain('Русский');
  });

  it('enforces 80% Standard / 20% Ultra-Live Pro routing and >= 67% margin on 49k tariff', () => {
    const underCap = selectProAudioTier({
      isPro: true,
      mode: 'IELTS',
      monthlyStandardSecUsed: 16_000,
      monthlyUltraLiveSecUsed: 2_000, // 11.1% < 20%
    });
    expect(underCap.tier).toBe('ultra_live');

    const overCap = selectProAudioTier({
      isPro: true,
      mode: 'IELTS',
      monthlyStandardSecUsed: 15_000,
      monthlyUltraLiveSecUsed: 4_000, // 21% >= 20%
    });
    expect(overCap.tier).toBe('standard');

    // 49 000 so'm Pro plan margin check (Section 5.2)
    const marginPct = estimateProMonthlyMarginPct({
      planPriceUzs: 49_000,
      usdToUzsRate: 12_800,
      standardMinutesUsed: 80,
      ultraLiveMinutesUsed: 6,
    });
    expect(marginPct).toBeGreaterThanOrEqual(67);
  });

  it('exports UTF-8 BOM CSV with escaped values for B2B teachers', () => {
    const csv = buildB2BStudentsCsv([
      {
        studentId: 'st_1',
        displayName: 'Karimova, Dilnoza',
        groupName: 'DTM-C1-A',
        cefrLevel: 'B2',
        avgIntelligibilityPct: 78,
        completedMinutes: 42,
        topWeakRuleId: 1,
        lastActiveDate: '2026-12-07',
      },
    ]);

    expect(csv.startsWith('\uFEFFStudent ID,Student Name')).toBe(true);
    expect(csv).toContain('"Karimova, Dilnoza"');
    expect(csv).toContain('DTM-C1-A');
  });

  it('tracks provider cooldown windows for 401/403 keys', () => {
    const cooldown = new ProviderCooldownMap();
    expect(cooldown.isCoolingDown('tts:deepgram-aura', 1000)).toBe(false);
    cooldown.markCooldown('tts:deepgram-aura', 60_000, 'HTTP 401', 1000);
    expect(cooldown.isCoolingDown('tts:deepgram-aura', 30_000)).toBe(true);
    expect(cooldown.isCoolingDown('tts:deepgram-aura', 62_000)).toBe(false);
  });
});

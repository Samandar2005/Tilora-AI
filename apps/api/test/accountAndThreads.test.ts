import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeNextDailyStreak,
  computeNextUserProgress,
  resolveEffectiveDailyStreak,
  scoreToCefrLevel,
} from '../src/domain/cefrProgress.js';
import { buildApp } from '../src/server.js';
import { ensureDefaultProAccount, SEEDED_PRO_ACCOUNT } from '../src/services/accountService.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { FileBackedTiloraStore, InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const DEV_SEED = { APP_ENV: 'development', SEED_PRO_PASSWORD: 'local-seed-password' } as const;

describe('Accounts, Avatar Profile, Dynamic CEFR Level & Persistent Chat Threads', () => {
  it('registers, logs in, updates profile avatar, and exposes seeded PRO account', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'store-persist-spec-'));
    try {
      const storePath = join(dir, 'dev-store.json');
      const store1 = new FileBackedTiloraStore(storePath);
      const seededPro = await ensureDefaultProAccount(store1, DEV_SEED);
      expect(seededPro?.isPro).toBe(true);
      expect(seededPro?.username).toBe(SEEDED_PRO_ACCOUNT.username);

      const quotaGuard1 = new QuotaGuard(store1, null);
      const app1 = await buildApp({ store: store1, quotaGuard: quotaGuard1 });

      // 1) Login with seeded PRO credentials
      const proLogin = await app1.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: {
          identifier: SEEDED_PRO_ACCOUNT.username,
          password: DEV_SEED.SEED_PRO_PASSWORD,
        },
      });
      expect(proLogin.statusCode).toBe(200);
      expect(proLogin.json().user.isPro).toBe(true);
      expect(proLogin.json().quota.isPro).toBe(true);

      // 2) Register a new learner account with custom displayName & goal
      const reg = await app1.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          username: 'dilnoza_b2',
          email: 'dilnoza@example.uz',
          displayName: 'Dilnoza Karimova',
          password: 'StrongPassword123',
          uiLang: 'uz_latn',
          targetAccent: 'UK',
          learningGoal: 'IELTS',
        },
      });
      expect(reg.statusCode).toBe(200);
      const regBody = reg.json();
      expect(regBody.user.username).toBe('dilnoza_b2');
      expect(regBody.user.targetAccent).toBe('UK');
      expect(regBody.user.isPro).toBe(false);

      // 3) Upload/update profile avatar + displayName
      const patch = await app1.inject({
        method: 'PATCH',
        url: '/api/v1/account/profile',
        headers: { authorization: `Bearer ${regBody.token}` },
        payload: {
          displayName: 'Dilnoza K.',
          avatarUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          learningGoal: 'DTM_C1',
        },
      });
      expect(patch.statusCode).toBe(200);
      expect(patch.json().user.displayName).toBe('Dilnoza K.');
      expect(patch.json().user.avatarUrl).toContain('data:image/png;base64,');
      expect(patch.json().user.learningGoal).toBe('DTM_C1');

      // 4) Reload from disk in a fresh FileBackedTiloraStore instance (simulating server restart)
      const store2 = new FileBackedTiloraStore(storePath);
      const authBack = await store2.authenticateLocalAccount('dilnoza@example.uz', 'StrongPassword123');
      expect(authBack).not.toBeNull();
      expect(authBack?.displayName).toBe('Dilnoza K.');
      expect(authBack?.learningGoal).toBe('DTM_C1');
      expect(authBack?.avatarUrl).toContain('data:image/png;base64,');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists multi-turn live coach chats, improves CEFR level progressively, and restores thread context', async () => {
    const store = new InMemoryTiloraStore();
    const quotaGuard = new QuotaGuard(store, null);

    let turnCall = 0;
    const app = await buildApp({
      store,
      quotaGuard,
      runDualVoiceCoachFn: async ({ history, sessionUuid }) => {
        turnCall += 1;
        return {
          analysis: {
            heard_transcript:
              turnCall === 1
                ? 'My name is Samandar and I build scalable backend systems.'
                : `Continued after ${history.length} prior items with fluent delivery.`,
            mistakes: [],
            intended_english:
              turnCall === 1
                ? 'My name is Samandar, and I build scalable backend systems.'
                : 'I focus on distributed APIs and speech intelligence.',
            better_native_variant:
              turnCall === 1
                ? "I'm Samandar, and I architect scalable backend systems."
                : 'I specialize in distributed APIs and voice AI.',
            upgrade_reason_uz: "Yanada professional C1 uslubida eshitiladi.",
            alternative_variants: [
              { style: 'Tabiiy', english: "I'm a backend engineer working on scalable systems." },
            ],
            pinpoint_fixes: [],
            intelligibility_pct: 91,
            accent_influence: 'Past',
            estimated_cefr: 'C1',
            words: [
              {
                word: 'scalable',
                score: 92,
                color: 'green',
                uz_rule_id: null,
                tip_localized: '',
              },
            ],
            turn_status: 'continue_chat',
            retry_target: '',
            ai_partner_reply: 'That sounds fascinating! Which stack do you enjoy most?',
            next_reply_ideas: [
              { label_localized: 'B2/C1 javob', english: 'I mainly use TypeScript and Go.', level: 'C1' },
            ],
            spoken_feedback_localized: "Talaffuzingiz aniq, faqat yanada tabiiy variantni qo'shing.",
            native_demo_phrase: 'That sounds fascinating! Which stack do you enjoy most?',
            followup_question_en: 'Which stack do you enjoy most?',
          },
          uzbekFeedbackAudioBase64: '',
          uzbekFeedbackMimeType: 'audio/wav',
          englishDemoAudioBase64: '',
          englishDemoMimeType: 'audio/wav',
          providers: {
            analyzer: 'gemini-3.5-flash-lite',
            feedbackTts: 'browser-tts-deferred',
            englishDemoTts: 'browser-tts-deferred',
          },
          sessionUuid: sessionUuid ?? 'anon-thread-test',
          latencyMs: 650,
        };
      },
    });

    await ensureDefaultProAccount(store, DEV_SEED);
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        identifier: SEEDED_PRO_ACCOUNT.username,
        password: DEV_SEED.SEED_PRO_PASSWORD,
      },
    });
    const { token } = loginRes.json();

    // First voice turn creates a persisted thread and boosts CEFR score + daily streak
    const res1 = await app.inject({
      method: 'POST',
      url: '/api/v1/coach/live-voice-turn',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        audioBase64: Buffer.from('RIFFwav1').toString('base64'),
        conversationContext: 'introduction: Ozingizni tanishtiring',
        activeSpeechSec: 12,
        skipTts: true,
      },
    });
    expect(res1.statusCode).toBe(200);
    const body1 = res1.json();
    expect(body1.thread.id).toBeTruthy();
    expect(body1.thread.turnsCount).toBe(1);
    expect(body1.userProgress.cefrScore).toBeGreaterThan(50);
    expect(body1.userProgress.currentStreak).toBeGreaterThanOrEqual(1);
    expect(body1.userProgress.lastActiveDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body1.userProgress.practicedToday).toBe(true);

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/account/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.currentStreak).toBe(body1.userProgress.currentStreak);
    expect(meRes.json().user.lastActiveDate).toBe(body1.userProgress.lastActiveDate);
    expect(meRes.json().user.practicedToday).toBe(true);

    // Second turn resumes the exact same threadId even when client sends empty history!
    const res2 = await app.inject({
      method: 'POST',
      url: '/api/v1/coach/live-voice-turn',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        threadId: body1.thread.id,
        audioBase64: Buffer.from('RIFFwav2').toString('base64'),
        activeSpeechSec: 15,
        skipTts: true,
      },
    });
    expect(res2.statusCode).toBe(200);
    const body2 = res2.json();
    expect(body2.thread.id).toBe(body1.thread.id);
    expect(body2.thread.turnsCount).toBe(2);
    expect(body2.analysis.heard_transcript).toContain('Continued after 2 prior items');

    // Fetch saved conversations list & restore full thread
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/coach/conversations',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().threads).toHaveLength(1);

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/coach/conversations/${body1.thread.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().thread.turnsJson).toHaveLength(2);
    expect(detailRes.json().thread.historyJson.length).toBeGreaterThanOrEqual(4);
  });

  it('computes level-up CEFR progression smoothly across turns', () => {
    expect(scoreToCefrLevel(20)).toBe('A1');
    expect(scoreToCefrLevel(35)).toBe('A2');
    expect(scoreToCefrLevel(50)).toBe('B1');
    expect(scoreToCefrLevel(68)).toBe('B2');
    expect(scoreToCefrLevel(84)).toBe('C1');
    expect(scoreToCefrLevel(95)).toBe('C2');

    const next = computeNextUserProgress(
      {
        cefrScore: 41,
        cefrLevel: 'A2',
        totalXp: 50,
        sessionsCount: 2,
        avgIntelligibility: 72,
      },
      {
        estimatedCefr: 'B2',
        intelligibilityPct: 88,
        activeSpeechSec: 14,
        turnStatus: 'fixed_and_continue',
      },
    );

    expect(next.previousCefr).toBe('A2');
    expect(next.currentCefr).toBe('B1');
    expect(next.leveledUp).toBe(true);
    expect(next.xpEarned).toBeGreaterThan(20);
    expect(next.sessionsCount).toBe(3);
    expect(next.currentStreak).toBe(1);
  });

  it('tracks consecutive daily streaks across Asia/Tashkent (UTC+5) midnight and resets after missed days', () => {
    // 2026-12-18 23:55 Tashkent (UTC 18:55)
    const day1Late = new Date('2026-12-18T18:55:00.000Z');
    const step1 = computeNextDailyStreak(0, null, day1Late);
    expect(step1).toEqual({
      currentStreak: 1,
      lastActiveDate: '2026-12-18',
      streakIncremented: true,
      practicedToday: true,
    });

    // Another turn on the same Tashkent date does not double-increment
    const step1Repeat = computeNextDailyStreak(step1.currentStreak, step1.lastActiveDate, day1Late);
    expect(step1Repeat).toEqual({
      currentStreak: 1,
      lastActiveDate: '2026-12-18',
      streakIncremented: false,
      practicedToday: true,
    });

    // 10 minutes later: 2026-12-19 00:05 Tashkent (UTC 19:05) -> consecutive day increments to 2
    const day2Early = new Date('2026-12-18T19:05:00.000Z');
    const readDay2BeforeTurn = resolveEffectiveDailyStreak(
      step1Repeat.currentStreak,
      step1Repeat.lastActiveDate,
      day2Early,
    );
    expect(readDay2BeforeTurn.currentStreak).toBe(1);
    expect(readDay2BeforeTurn.practicedToday).toBe(false);

    const step2 = computeNextDailyStreak(
      step1Repeat.currentStreak,
      step1Repeat.lastActiveDate,
      day2Early,
    );
    expect(step2).toEqual({
      currentStreak: 2,
      lastActiveDate: '2026-12-19',
      streakIncremented: true,
      practicedToday: true,
    });

    // Missed 2026-12-20 entirely -> reading on 2026-12-21 shows broken streak (0), practicing restarts at 1
    const day4 = new Date('2026-12-21T10:00:00.000Z');
    const readAfterMiss = resolveEffectiveDailyStreak(step2.currentStreak, step2.lastActiveDate, day4);
    expect(readAfterMiss.currentStreak).toBe(0);
    expect(readAfterMiss.practicedToday).toBe(false);

    const stepAfterMiss = computeNextDailyStreak(step2.currentStreak, step2.lastActiveDate, day4);
    expect(stepAfterMiss).toEqual({
      currentStreak: 1,
      lastActiveDate: '2026-12-21',
      streakIncremented: true,
      practicedToday: true,
    });
  });
});

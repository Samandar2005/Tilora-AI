import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { llmProviderCooldown } from '../src/integrations/providerCooldown.js';
import { buildApp } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

function createSignedInitData(telegramId: number): string {
  const params = new URLSearchParams();
  params.set('auth_date', String(Math.floor(Date.now() / 1000)));
  params.set('user', JSON.stringify({ id: telegramId, first_name: 'Test', language_code: 'uz' }));
  const pairs = Array.from(params.entries())
    .map(([k, v]) => `${k}=${v}`)
    .sort();
  const secretKey = createHmac('sha256', 'WebAppData').update(env.TELEGRAM_BOT_TOKEN).digest();
  const hash = createHmac('sha256', secretKey).update(pairs.join('\n')).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

describe('Tilora Fastify API Endpoints', () => {
  async function createTestServer() {
    if (!env.TELEGRAM_BOT_TOKEN) {
      env.TELEGRAM_BOT_TOKEN = '999999999:AAFakeTestBotToken';
    }
    const store = new InMemoryTiloraStore();
    const quotaGuard = new QuotaGuard(store, null, { freeAccentTests: 1, freeVoiceSec: 180 });

    const app = await buildApp({
      store,
      quotaGuard,
      analyzeAccentFn: async () => ({
        intelligibility_pct: 74,
        accent_influence: "O'rta",
        estimated_cefr: 'B1',
        words: [
          {
            word: 'think',
            score: 52,
            color: 'red',
            uz_rule_id: 1,
            tip_localized: 'Til uchini tishlar orasiga yengil qo‘ying.',
          },
        ],
        summary_localized: 'Yaxshi boshlanish! /θ/ tovushini mashq qiling.',
        sounds: [{ ruleId: 1, score: 52 }],
        accentProvider: 'gemini-native-audio',
        sessionUuid: 'anon-1',
        latencyMs: 320,
      }),
      transcribeFn: async () => ({
        provider: 'groq-whisper',
        transcript: 'Can you do twenty four hundred?',
        latencyMs: 180,
        sessionUuid: 'anon-2',
      }),
      synthesizeFn: async () => ({
        provider: 'kokoro-82m',
        audioBuffer: Buffer.from('RIFFdemoWAVE'),
        mimeType: 'audio/wav',
        latencyMs: 140,
      }),
      generateLlmFn: async () => ({
        provider: 'groq-llama-3.3',
        data: JSON.stringify({
          reply: 'Best I can do is $2,350. Does that work?',
          hints: {
            easy: 'Yes, deal.',
            medium: 'Meet me at $2,400.',
            native: 'Let us shake on $2,400 and send the RateCon.',
          },
        }),
        sessionUuid: 'anon-3',
        latencyMs: 210,
        attempts: [],
      }),
    });

    return { app, store };
  }

  it('serves /health, Telegram auth, scenarios, phonetics, accent X-Ray quota, and waitlist', async () => {
    const { app, store } = await createTestServer();

    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json().status).toBe('ok');

    // Telegram Auth
    const authRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/telegram',
      payload: { initData: createSignedInitData(555111222) },
    });
    expect(authRes.statusCode).toBe(200);
    const { token, user, quota } = authRes.json();
    expect(token).toBeTruthy();
    expect(quota.accentTestsRemaining).toBe(1);

    // Scenarios & Phonetics
    const scenRes = await app.inject({ method: 'GET', url: '/api/v1/scenarios' });
    expect(scenRes.statusCode).toBe(200);
    expect(scenRes.json().scenarios.length).toBeGreaterThanOrEqual(10);

    const rulesRes = await app.inject({
      method: 'GET',
      url: '/api/v1/phonetics/rules',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(rulesRes.statusCode).toBe(200);
    expect(rulesRes.json().rules).toHaveLength(12);

    // 1st Accent Test succeeds, updates PhonemeStat, consumes 1/day quota
    const wavB64 = Buffer.from('RIFFfakewav').toString('base64');
    const accent1 = await app.inject({
      method: 'POST',
      url: '/api/v1/accent/analyze',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        audioBase64: wavB64,
        mimeType: 'audio/wav',
        expectedText: 'I think this is warm.',
      },
    });
    expect(accent1.statusCode).toBe(200);
    expect(accent1.json().result.intelligibility_pct).toBe(74);
    expect(accent1.json().quota.accentTestsRemaining).toBe(0);

    // 2nd Accent Test for free user returns 429 QUOTA_EXCEEDED
    const accent2 = await app.inject({
      method: 'POST',
      url: '/api/v1/accent/analyze',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        audioBase64: wavB64,
        mimeType: 'audio/wav',
        expectedText: 'I think this is warm.',
      },
    });
    expect(accent2.statusCode).toBe(429);
    expect(accent2.json().error).toBe('QUOTA_EXCEEDED');

    // PhonemeStat updated for rule #1
    const stats = await store.listPhonemeStats(user.id);
    expect(stats).toEqual([{ ruleId: 1, attempts: 1, avgScore: 52, lastScore: 52 }]);

    // Free scenario works; Pro-only scenario returns 403 until Pro
    const freeChat = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/turn',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        scenarioSlug: 'dispatch-rate-negotiation',
        userUtterance: 'Can you pay $2,450?',
        activeSpeechSec: 15,
      },
    });
    expect(freeChat.statusCode).toBe(200);

    const proLocked = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/turn',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        scenarioSlug: 'visa-us-f1-student',
        userUtterance: 'I am studying computer science.',
        activeSpeechSec: 15,
      },
    });
    expect(proLocked.statusCode).toBe(403);

    // Waitlist join
    const wl = await app.inject({
      method: 'POST',
      url: '/api/v1/waitlist',
      headers: { authorization: `Bearer ${token}` },
      payload: { desiredPlan: 'UZ_MONTHLY' },
    });
    expect(wl.statusCode).toBe(200);
    expect(wl.json().totalWaitlistCount).toBe(1);

    // Internal Voice Gateway Pipeline
    const forbiddenGw = await app.inject({
      method: 'POST',
      url: '/api/v1/internal/voice-turn',
      payload: { userId: user.id, audioBase64: wavB64 },
    });
    expect(forbiddenGw.statusCode).toBe(403);

    const gwRes = await app.inject({
      method: 'POST',
      url: '/api/v1/internal/voice-turn',
      headers: { 'x-internal-gateway-secret': env.INTERNAL_GATEWAY_SECRET },
      payload: {
        userId: user.id,
        scenarioSlug: 'dispatch-rate-negotiation',
        audioBase64: wavB64,
        activeSpeechSec: 12,
      },
    });
    expect(gwRes.statusCode).toBe(200);
    expect(gwRes.json().ttsProvider).toBe('kokoro-82m');
    expect(gwRes.json().sttProvider).toBe('groq-whisper');

    // Dev auth works in development (including Pro QA account 7777), disabled (404) in production
    const prevEnv = env.APP_ENV;
    env.APP_ENV = 'development';
    const devAuth = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev',
      payload: { uiLang: 'uz_cyrl', demoUserNumber: 42 },
    });
    expect(devAuth.statusCode).toBe(200);
    expect(devAuth.json().user.uiLang).toBe('uz_cyrl');
    expect(devAuth.json().user.isPro).toBe(false);

    const proDevAuth = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev',
      payload: { uiLang: 'uz_latn', demoUserNumber: 7777, isPro: true },
    });
    expect(proDevAuth.statusCode).toBe(200);
    expect(proDevAuth.json().user.isPro).toBe(true);
    expect(proDevAuth.json().quota.accentTestsRemaining).toBe(999);
    expect(proDevAuth.json().quota.voiceSecRemaining).toBe(999999);

    const proUnlockedScenario = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/turn',
      headers: { authorization: `Bearer ${proDevAuth.json().token}` },
      payload: {
        scenarioSlug: 'visa-us-f1-student',
        userUtterance: 'I am studying computer science at TUIT.',
        activeSpeechSec: 15,
      },
    });
    expect(proUnlockedScenario.statusCode).toBe(200);

    env.APP_ENV = 'production';
    const prodBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev',
      payload: { uiLang: 'uz_latn' },
    });
    expect(prodBlocked.statusCode).toBe(404);
    env.APP_ENV = prevEnv;

    // Internal provider telemetry endpoint (requires gateway secret, exposes zero keys)
    const forbiddenStatus = await app.inject({
      method: 'GET',
      url: '/api/v1/internal/providers/status',
    });
    expect(forbiddenStatus.statusCode).toBe(403);

    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/v1/internal/providers/status',
      headers: { 'x-internal-gateway-secret': env.INTERNAL_GATEWAY_SECRET },
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json().llm).toHaveLength(18);
    expect(health.json().llmSummary.totalSupported).toBe(18);

    llmProviderCooldown.markCooldown('baseten', 60_000, 'HTTP 402', Date.now(), 'credit_exhausted');
    expect(llmProviderCooldown.isCoolingDown('baseten')).toBe(true);
    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/v1/internal/providers/reset',
      headers: { 'x-internal-gateway-secret': env.INTERNAL_GATEWAY_SECRET },
      payload: { provider: 'baseten', scope: 'llm' },
    });
    expect(resetRes.statusCode).toBe(200);
    expect(llmProviderCooldown.isCoolingDown('baseten')).toBe(false);

    await app.close();
  });

  it('forwards speed (0.75x) to /api/v1/tts/speak and exposes X-TTS-Speed-Applied header', async () => {
    const store = new InMemoryTiloraStore();
    const quotaGuard = new QuotaGuard(store, null);
    const observedCalls: Array<{ speed?: number; targetAccent?: string }> = [];
    let simulateUnapplied = false;

    const app = await buildApp({
      store,
      quotaGuard,
      synthesizeFn: async (params) => {
        observedCalls.push({ speed: params.speed, targetAccent: params.targetAccent });
        return {
          provider: simulateUnapplied ? 'deepgram-aura' : 'kokoro-82m',
          audioBuffer: Buffer.from('RIFFslowWAVE'),
          mimeType: 'audio/wav',
          speedApplied: !simulateUnapplied,
          latencyMs: 35,
        };
      },
    });

    const auth = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev',
      payload: { uiLang: 'uz_latn', demoUserNumber: 7070, isPro: false },
    });
    const { token } = auth.json();

    const slowRes = await app.inject({
      method: 'POST',
      url: '/api/v1/tts/speak',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        text: 'Three months weather',
        targetAccent: 'UK',
        speed: 0.75,
        cacheStatic: true,
      },
    });
    expect(slowRes.statusCode).toBe(200);
    expect(slowRes.headers['x-tts-provider']).toBe('kokoro-82m');
    expect(slowRes.headers['x-tts-speed-applied']).toBe('true');
    expect(observedCalls[0]).toEqual({ speed: 0.75, targetAccent: 'UK' });

    simulateUnapplied = true;
    const dgRes = await app.inject({
      method: 'POST',
      url: '/api/v1/tts/speak',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        text: 'Three months weather',
        targetAccent: 'US',
        speed: 0.75,
      },
    });
    expect(dgRes.statusCode).toBe(200);
    expect(dgRes.headers['x-tts-provider']).toBe('deepgram-aura');
    expect(dgRes.headers['x-tts-speed-applied']).toBe('false');

    const badSpeed = await app.inject({
      method: 'POST',
      url: '/api/v1/tts/speak',
      headers: { authorization: `Bearer ${token}` },
      payload: { text: 'Test', targetAccent: 'US', speed: 0.3 },
    });
    expect(badSpeed.statusCode).toBe(400);

    await app.close();
  });
});

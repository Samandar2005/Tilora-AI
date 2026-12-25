import { createHmac } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { AzureF0QuotaTracker } from '../src/integrations/azureF0.js';
import {
  generateWithFallback,
  ProviderUnavailableError,
} from '../src/integrations/zeroBudgetRouter.js';
import { buildApp } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

function makeSignedInitData(telegramId: number): string {
  const params = new URLSearchParams();
  params.set('auth_date', String(Math.floor(Date.now() / 1000)));
  params.set('user', JSON.stringify({ id: telegramId, first_name: `User${telegramId}`, language_code: 'uz' }));
  const pairs = Array.from(params.entries())
    .map(([k, v]) => `${k}=${v}`)
    .sort();
  const secretKey = createHmac('sha256', 'WebAppData').update(env.TELEGRAM_BOT_TOKEN).digest();
  const hash = createHmac('sha256', secretKey).update(pairs.join('\n')).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

describe('50-Parallel-Session 429 Stress & RAM-Only Verification', () => {
  it('handles 50 concurrent sessions with simulated 429 storms in <500ms and 0 disk writes', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    if (!env.TELEGRAM_BOT_TOKEN) {
      env.TELEGRAM_BOT_TOKEN = '999999999:AAFakeTestBotToken';
    }

    const tmpBefore = readdirSync(tmpdir()).filter((f) => f.toLowerCase().includes('tilora'));

    const store = new InMemoryTiloraStore();
    const quotaGuard = new QuotaGuard(store, null, { freeAccentTests: 1, freeVoiceSec: 180 });
    const azureTracker = new AzureF0QuotaTracker(18000, 0.85);
    azureTracker.recordUsage(15_400); // Already >85% -> triggers Gemini Native Audio fallback

    let routerCallIndex = 0;

    const app = await buildApp({
      store,
      quotaGuard,
      generateLlmFn: async (prompt, task) => {
        const idx = routerCallIndex++;
        // Simulate 429 storm on primary provider for every request, plus secondary 429 on every 3rd
        return generateWithFallback(prompt, task, {
          adapters: {
            'groq-llama-3.3': async () => {
              throw new ProviderUnavailableError('429 Rate Limit', { status: 429 });
            },
            'gemini-flash-free': async () => {
              if (idx % 3 === 0) {
                throw new ProviderUnavailableError('429 Gemini Busy', { status: 429 });
              }
              return JSON.stringify({
                reply: 'Sounds fair! Let us book it.',
                hints: { easy: 'Okay.', medium: 'Deal.', native: 'Send the RateCon over.' },
              });
            },
            'cerebras-llama': async () =>
              JSON.stringify({
                reply: 'Deal! Please send your MC number.',
                hints: { easy: 'Here is my MC.', medium: 'Sending now.', native: 'MC is on the way.' },
              }),
          },
        });
      },
      analyzeAccentFn: async ({ audioBuffer, sessionUuid }) => {
        expect(azureTracker.isNearMonthlyLimit()).toBe(true);
        expect(audioBuffer.byteLength).toBeGreaterThan(0);
        return {
          intelligibility_pct: 79,
          accent_influence: "O'rta",
          estimated_cefr: 'B2',
          words: [
            {
              word: 'weather',
              score: 65,
              color: 'yellow',
              uz_rule_id: 2,
              tip_localized: 'Til uchini tishlar orasida ushlab jarangli ayting.',
            },
          ],
          summary_localized: 'Yaxshi natija!',
          sounds: [],
          accentProvider: 'gemini-native-audio',
          sessionUuid: sessionUuid ?? 'anon-stress-test',
          latencyMs: 12,
        };
      },
    });

    const sampleWavB64 = Buffer.from('RIFFdemoWAVE00001111').toString('base64');

    const startAll = performance.now();
    const sessionPromises = Array.from({ length: 50 }, async (_, idx) => {
      const tgId = 800_000_000 + idx;
      const auth = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/telegram',
        payload: { initData: makeSignedInitData(tgId) },
      });
      expect(auth.statusCode).toBe(200);
      const { token } = auth.json();

      const [accentRes, chatRes] = await Promise.all([
        app.inject({
          method: 'POST',
          url: '/api/v1/accent/analyze',
          headers: { authorization: `Bearer ${token}` },
          payload: {
            audioBase64: sampleWavB64,
            mimeType: 'audio/webm;codecs=opus',
            expectedText: 'I think this weather is warm.',
          },
        }),
        app.inject({
          method: 'POST',
          url: '/api/v1/chat/turn',
          headers: { authorization: `Bearer ${token}` },
          payload: {
            scenarioSlug: 'dispatch-rate-negotiation',
            userUtterance: `Call me at +9989012345${String(idx).padStart(2, '0')} about $2,400`,
            activeSpeechSec: 10,
          },
        }),
      ]);

      expect(accentRes.statusCode).toBe(200);
      expect(accentRes.json().result.accentProvider).toBe('gemini-native-audio');
      expect(chatRes.statusCode).toBe(200);
      expect(['gemini-flash-free', 'cerebras-llama']).toContain(chatRes.json().provider);
      return chatRes.json().latencyMs as number;
    });

    const latencies = await Promise.all(sessionPromises);
    const totalWallMs = Math.round(performance.now() - startAll);

    expect(latencies).toHaveLength(50);
    expect(Math.max(...latencies)).toBeLessThan(500);
    expect(totalWallMs).toBeLessThan(5000);

    const tmpAfter = readdirSync(tmpdir()).filter((f) => f.toLowerCase().includes('tilora'));
    const newlyCreatedTmp = tmpAfter.filter((f) => !tmpBefore.includes(f));
    expect(newlyCreatedTmp).toEqual([]);

    await app.close();
  });
});

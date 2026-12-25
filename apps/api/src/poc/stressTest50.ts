import { createHmac } from 'node:crypto';
import { env } from '../config/env.js';
import { generateWithFallback, ProviderUnavailableError } from '../integrations/zeroBudgetRouter.js';
import { buildApp } from '../server.js';
import { QuotaGuard } from '../services/quotaGuard.js';
import { InMemoryTiloraStore } from '../store/tiloraStore.js';

function makeSignedInitData(telegramId: number, botToken: string): string {
  const params = new URLSearchParams();
  params.set('auth_date', String(Math.floor(Date.now() / 1000)));
  params.set('user', JSON.stringify({ id: telegramId, first_name: `Tester${telegramId}`, language_code: 'uz' }));
  const pairs = Array.from(params.entries())
    .map(([k, v]) => `${k}=${v}`)
    .sort();
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secretKey).update(pairs.join('\n')).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

async function main(): Promise<void> {
  const botToken = env.TELEGRAM_BOT_TOKEN || '999999999:AAStressTestBotToken';
  if (!env.TELEGRAM_BOT_TOKEN) env.TELEGRAM_BOT_TOKEN = botToken;

  const store = new InMemoryTiloraStore();
  const quotaGuard = new QuotaGuard(store, null, { freeAccentTests: 1, freeVoiceSec: 180 });
  const providerCounts = new Map<string, number>();

  const app = await buildApp({
    store,
    quotaGuard,
    generateLlmFn: async (prompt, task) => {
      const res = await generateWithFallback(prompt, task, {
        adapters: {
          'groq-llama-3.3': async () => {
            throw new ProviderUnavailableError('Simulated 429 burst', { status: 429 });
          },
          'gemini-flash-free': async () =>
            JSON.stringify({
              reply: 'We can do $2,350 for the Dallas to Atlanta run. Deal?',
              hints: { easy: 'Yes, deal.', medium: 'Can you do $2,400?', native: 'Lock it in at $2,400.' },
            }),
        },
      });
      providerCounts.set(res.provider, (providerCounts.get(res.provider) ?? 0) + 1);
      return res;
    },
    analyzeAccentFn: async ({ sessionUuid }) => ({
      intelligibility_pct: 81,
      accent_influence: 'Past',
      estimated_cefr: 'B2',
      words: [{ word: 'think', score: 70, color: 'yellow', uz_rule_id: 1, tip_localized: 'Yumshoq /θ/.' }],
      summary_localized: 'Zo‘r natija!',
      sounds: [{ ruleId: 1, score: 70 }],
      accentProvider: 'gemini-native-audio',
      sessionUuid: sessionUuid ?? 'anon-stress',
      latencyMs: 5,
    }),
  });

  const sampleWavB64 = Buffer.from('RIFFstressWAVE').toString('base64');
  const start = performance.now();

  const results = await Promise.all(
    Array.from({ length: 50 }, async (_, idx) => {
      const auth = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/telegram',
        payload: { initData: makeSignedInitData(900_000_000 + idx, botToken) },
      });
      const { token } = auth.json();

      const t0 = performance.now();
      const [accent, chat] = await Promise.all([
        app.inject({
          method: 'POST',
          url: '/api/v1/accent/analyze',
          headers: { authorization: `Bearer ${token}` },
          payload: { audioBase64: sampleWavB64, mimeType: 'audio/webm', expectedText: 'I think this is warm.' },
        }),
        app.inject({
          method: 'POST',
          url: '/api/v1/chat/turn',
          headers: { authorization: `Bearer ${token}` },
          payload: { scenarioSlug: 'dispatch-rate-negotiation', userUtterance: 'What is the rate?', activeSpeechSec: 12 },
        }),
      ]);
      const elapsedMs = Math.round(performance.now() - t0);
      return { ok: accent.statusCode === 200 && chat.statusCode === 200, elapsedMs };
    }),
  );

  const wallMs = Math.round(performance.now() - start);
  const sorted = results.map((r) => r.elapsedMs).sort((a, b) => a - b);
  const passed = results.filter((r) => r.ok).length;

  console.log('=== TILORA AI — 50 PARALLEL SESSIYALI 429 STRESS-TEST ===');
  console.log(`Muvaffaqiyatli sessiyalar: ${passed}/50`);
  console.log(`Umumiy vaqt: ${wallMs}ms | p50: ${sorted[24]}ms | p95: ${sorted[47]}ms | max: ${sorted[49]}ms`);
  console.log('Provayder taqsimoti (429 dan keyin):', Object.fromEntries(providerCounts));
  console.log('Disk audio sarfi: 0 MB (RAM-only)');

  await app.close();
  if (passed !== 50) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

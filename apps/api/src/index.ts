import { Redis } from 'ioredis';
import { startTelegramPolling } from './bot/telegramBot.js';
import { env } from './config/env.js';
import { assertSafeServerConfig } from './config/startupGuard.js';
import { attachCooldownRedis, llmProviderCooldown } from './integrations/providerCooldown.js';
import { buildApp } from './server.js';
import { ensureDefaultProAccount } from './services/accountService.js';
import { AttemptLimiter } from './services/attemptLimiter.js';
import { QuotaGuard } from './services/quotaGuard.js';
import { openStore } from './store/openStore.js';

async function bootstrap(): Promise<void> {
  assertSafeServerConfig(env);

  let redis: Redis | null = null;
  const { store, close: closeStore } = await openStore();

  const proSeed = await ensureDefaultProAccount(store);
  if (proSeed) {
    console.log(`[TiloraAPI] Lokal PRO QA akkaunt tayyor: username=${proSeed.username}`);
  }

  if (env.REDIS_URL.trim()) {
    redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2 });
    await redis.ping();
    await attachCooldownRedis(redis);
    console.log('[TiloraAPI] Redis kvota himoyasi va AI cooldown xotirasi ulandi.');
  } else {
    console.warn('[TiloraAPI] REDIS_URL kiritilmagan — DB/xotira kvota rejimida ishlamoqda.');
  }

  llmProviderCooldown.setCreditExhaustedListener(({ provider, reason }) => {
    console.warn(`[TiloraAIAlert] One-time/quota exhausted for ${provider}: ${reason}`);
    const botToken = env.TELEGRAM_BOT_TOKEN.trim();
    const adminChat = env.TELEGRAM_ADMIN_CHAT_ID.trim();
    if (botToken && adminChat) {
      void fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: adminChat,
          text: `⚠️ Tilora AI Alert (${env.APP_ENV}): "${provider}" krediti tugadi (${reason}). Avtomatik zaxira provayderga o'tildi.`,
        }),
      }).catch(() => undefined);
    }
  });

  const quotaGuard = new QuotaGuard(store, redis);
  const app = await buildApp({ store, quotaGuard, attemptLimiter: new AttemptLimiter(redis) });
  const botAbort = new AbortController();

  const shutdown = async () => {
    botAbort.abort();
    await app.close();
    if (redis) await redis.quit();
    await closeStore();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  const listenPort =
    env.TILORA_API_PORT ?? (env.APP_ENV === 'development' && env.PORT === 3000 ? 3010 : env.PORT);
  await app.listen({ port: listenPort, host: env.HOST });
  console.log(`[TiloraAPI] http://${env.HOST}:${listenPort} da ishga tushdi (@${env.TELEGRAM_BOT_USERNAME})`);

  const shouldPollBot =
    env.TELEGRAM_BOT_TOKEN.trim().length > 0 &&
    (env.TELEGRAM_BOT_POLLING === 'true' ||
      (env.TELEGRAM_BOT_POLLING === 'auto' && env.APP_ENV === 'development'));

  if (shouldPollBot) {
    void startTelegramPolling({
      botToken: env.TELEGRAM_BOT_TOKEN,
      botUsername: env.TELEGRAM_BOT_USERNAME,
      store,
      quotaGuard,
      tmaWebUrl: env.TMA_WEB_URL,
      allowDevPro: env.APP_ENV === 'development',
      signal: botAbort.signal,
    });
  }
}

bootstrap().catch((err) => {
  console.error('[TiloraAPI] Startup error:', err);
  process.exit(1);
});

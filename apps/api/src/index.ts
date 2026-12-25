import { Redis } from 'ioredis';
import { setUpBot, whereBotWorks } from './bot/botSetup.js';
import { startReminders } from './bot/reminders.js';
import { createTelegramApi } from './bot/telegramApi.js';
import { publishCommands, startTelegramPolling, type TiloraBot } from './bot/telegramBot.js';
import { env } from './config/env.js';
import { assertSafeServerConfig } from './config/startupGuard.js';
import { attachCooldownRedis, llmProviderCooldown } from './integrations/providerCooldown.js';
import { buildApp } from './server.js';
import { ensureDefaultProAccount } from './services/accountService.js';
import { AttemptLimiter } from './services/attemptLimiter.js';
import { QuotaGuard } from './services/quotaGuard.js';
import { openStore } from './store/openStore.js';
import type { TiloraStore } from './store/tiloraStore.js';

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

  if (env.TELEGRAM_BOT_TOKEN.trim()) {
    // Not awaited: the API works without the bot as well
    void startBot(app.tiloraBot, store, botAbort.signal).catch((err: unknown) =>
      console.error('[TelegramBot]', err instanceof Error ? err.message : err),
    );
  }
}

/** Telegram brings messages to the server by itself; a computer without a public address asks for them. */
async function startBot(bot: TiloraBot, store: TiloraStore, signal: AbortSignal): Promise<void> {
  const api = createTelegramApi(env.TELEGRAM_BOT_TOKEN);
  const isLocal = env.TELEGRAM_BOT_POLLING === 'auto' && env.APP_ENV === 'development';

  if (isLocal) {
    const host = await whereBotWorks(api);
    if (host) {
      console.warn(
        `[TelegramBot] Bot hozir ${host} da ishlayapti, shuning uchun bu yerda yoqilmadi. Uni bu yerga o'tkazish: TELEGRAM_BOT_POLLING=true`,
      );
      return;
    }
  }
  const stopReminders = startReminders({ store, api, tmaWebUrl: env.TMA_WEB_URL });
  signal.addEventListener('abort', stopReminders);

  if (isLocal || env.TELEGRAM_BOT_POLLING === 'true') {
    void publishCommands(api).catch(() => undefined); // the old menu stays
    await startTelegramPolling({
      botToken: env.TELEGRAM_BOT_TOKEN,
      botUsername: env.TELEGRAM_BOT_USERNAME,
      bot,
      signal,
    });
    return;
  }
  const username = await setUpBot(api, {
    webUrl: env.TMA_WEB_URL,
    webhookSecret: env.TELEGRAM_WEBHOOK_SECRET,
  });
  if (!username) {
    console.error('[TelegramBot] Token ishlamadi, bot yoqilmadi.');
    return;
  }
  env.TELEGRAM_BOT_USERNAME = username; // links of invitations lead to this bot
  console.log(`[TelegramBot] @${username} serverda ishlayapti.`);
}

bootstrap().catch((err) => {
  console.error('[TiloraAPI] Startup error:', err);
  process.exit(1);
});

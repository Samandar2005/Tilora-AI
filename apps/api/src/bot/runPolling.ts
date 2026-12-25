import { env } from '../config/env.js';
import { buildApp } from '../server.js';
import { QuotaGuard } from '../services/quotaGuard.js';
import { openStore } from '../store/openStore.js';
import { startTelegramPolling } from './telegramBot.js';

const controller = new AbortController();
process.on('SIGINT', () => controller.abort());
process.on('SIGTERM', () => controller.abort());

async function main(): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN.trim()) {
    throw new Error('TELEGRAM_BOT_TOKEN kiritilmagan');
  }
  const { store, close } = await openStore();
  // Not listening on any port: only its bot is used
  const app = await buildApp({ store, quotaGuard: new QuotaGuard(store, null) });
  await startTelegramPolling({
    botToken: env.TELEGRAM_BOT_TOKEN,
    botUsername: env.TELEGRAM_BOT_USERNAME,
    bot: app.tiloraBot,
    signal: controller.signal,
  });
  await close();
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

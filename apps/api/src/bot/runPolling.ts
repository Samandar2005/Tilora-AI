import { env } from '../config/env.js';
import { QuotaGuard } from '../services/quotaGuard.js';
import { InMemoryTiloraStore } from '../store/tiloraStore.js';
import {
  dispatchTelegramActions,
  handleTelegramUpdate,
  type TelegramUpdate,
} from './telegramBot.js';

/**
 * Local long-polling runner for `@tiloraAi_bot` (no public webhook server needed).
 */
async function runLongPolling(): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN.trim()) {
    throw new Error('TELEGRAM_BOT_TOKEN kiritilmagan');
  }

  const store = new InMemoryTiloraStore();
  const quotaGuard = new QuotaGuard(store, null);
  let offset = 0;

  console.log(`[@${env.TELEGRAM_BOT_USERNAME}] Long-polling ishga tushdi...`);

  while (true) {
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getUpdates?timeout=25&offset=${offset}`,
      );
      const data = (await res.json()) as { ok: boolean; result?: TelegramUpdate[] };
      if (data.ok && data.result) {
        for (const update of data.result) {
          offset = update.update_id + 1;
          const actions = await handleTelegramUpdate(update, {
            store,
            quotaGuard,
            tmaWebUrl: env.TMA_WEB_URL,
          });
          await dispatchTelegramActions(env.TELEGRAM_BOT_TOKEN, actions);
        }
      }
    } catch (err) {
      console.error('[TelegramBot] Polling error:', err);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

runLongPolling().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

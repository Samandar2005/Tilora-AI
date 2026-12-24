import { afterEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { buildApp } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const saved = env.TELEGRAM_WEBHOOK_SECRET;
afterEach(() => {
  env.TELEGRAM_WEBHOOK_SECRET = saved;
});

describe('Telegram webhook', () => {
  async function send(headers: Record<string, string> = {}) {
    const store = new InMemoryTiloraStore();
    const app = await buildApp({ store, quotaGuard: new QuotaGuard(store, null) });
    return app.inject({
      method: 'POST',
      url: '/api/v1/bot/webhook',
      headers,
      payload: {
        update_id: 1,
        message: {
          message_id: 1,
          chat: { id: 555, type: 'private' },
          from: { id: 555 },
          text: '/start',
        },
      },
    });
  }
  const header = (value: string) => ({ 'x-telegram-bot-api-secret-token': value });

  it.each(['', '   '])('is closed when no secret is configured (%j)', async (configured) => {
    env.TELEGRAM_WEBHOOK_SECRET = configured;
    expect((await send()).statusCode).toBe(403);
    expect((await send(header(configured))).statusCode).toBe(403);
    expect((await send(header('anything'))).statusCode).toBe(403);
  });

  it('accepts only the configured secret', async () => {
    env.TELEGRAM_WEBHOOK_SECRET = 'c'.repeat(64);
    expect((await send()).statusCode).toBe(403);
    expect((await send(header('c'.repeat(63)))).statusCode).toBe(403);
    const ok = await send(header('c'.repeat(64)));
    expect(ok.statusCode).toBe(200);
    expect(ok.json().actionsCount).toBe(1);
  });
});

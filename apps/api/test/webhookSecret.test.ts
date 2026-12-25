import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { buildApp } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const saved = env.TELEGRAM_WEBHOOK_SECRET;
afterEach(() => {
  env.TELEGRAM_WEBHOOK_SECRET = saved;
});

describe('Telegram webhook', () => {
  const call = vi.fn(async () => 200);
  async function send(headers: Record<string, string> = {}) {
    const store = new InMemoryTiloraStore();
    const app = await buildApp({
      store,
      quotaGuard: new QuotaGuard(store, null),
      telegramApi: { call, sendVoice: async () => 200, download: async () => Buffer.alloc(0) },
    });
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
    await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(1));
    expect(call).toHaveBeenCalledWith('sendMessage', expect.objectContaining({ chat_id: 555 }));
  });
});

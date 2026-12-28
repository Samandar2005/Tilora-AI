import { describe, expect, it, vi } from 'vitest';
import { BOT_PROFILE, setUpBot, whereBotWorks } from '../src/bot/botSetup.js';
import { createTelegramApi } from '../src/bot/telegramApi.js';

const SITE = 'https://tilora.example';
const SECRET = 's'.repeat(40);

/** Telegram with a memory: what was set can be asked for again. */
function telegram(over: { token?: 'bad'; webhook?: string } = {}) {
  const texts = new Map<string, string>();
  const calls: Array<{ method: string; body: Record<string, any> }> = [];
  const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
    const method = url.split('/').at(-1)!;
    const body = JSON.parse(String(init.body ?? '{}'));
    if (over.token === 'bad') {
      return Response.json({ ok: false, description: 'Unauthorized' }, { status: 401 });
    }
    calls.push({ method, body });
    const lang = body.language_code ?? '';
    const results: Record<string, unknown> = {
      getMe: { username: 'tilora_test_bot' },
      getWebhookInfo: { url: over.webhook ?? '' },
      getMyDescription: { description: texts.get(`description:${lang}`) ?? '' },
      getMyShortDescription: { short_description: texts.get(`about:${lang}`) ?? '' },
    };
    if (method === 'setMyDescription') texts.set(`description:${lang}`, body.description);
    if (method === 'setMyShortDescription') texts.set(`about:${lang}`, body.short_description);
    return Response.json({ ok: true, result: results[method] ?? true });
  });
  const of = (method: string) => calls.filter((call) => call.method === method).map((c) => c.body);
  return { api: createTelegramApi('1:T', fetchFn as unknown as typeof fetch), of, calls };
}

describe('A connection to Telegram', () => {
  const broken = (code: string) =>
    Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new Error(code), { code }),
    });

  it('is tried again when it breaks, so that no answer is lost', async () => {
    const fetchFn = vi
      .fn()
      .mockRejectedValueOnce(broken('ETIMEDOUT'))
      .mockRejectedValueOnce(broken('ECONNRESET'))
      .mockImplementation(async () => Response.json({ ok: true, result: {} }));
    const api = createTelegramApi('1:T', fetchFn as unknown as typeof fetch);
    expect(await api.sendVoice(1, Buffer.from('ogg'), { caption: 'Salom' })).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(fetchFn.mock.calls[2][1].body.get('caption')).toBe('Salom');
  });

  it('is not tried for ever, nor after an answer that only took long', async () => {
    const down = vi.fn().mockRejectedValue(broken('ENETUNREACH'));
    const api = createTelegramApi('1:T', down as unknown as typeof fetch);
    await expect(api.call('sendMessage', {})).rejects.toThrow('fetch failed');
    expect(down).toHaveBeenCalledTimes(4);
    const slow = vi.fn().mockRejectedValue(new DOMException('too long', 'TimeoutError'));
    const slowApi = createTelegramApi('1:T', slow as unknown as typeof fetch);
    await expect(slowApi.call('sendMessage', {})).rejects.toThrow('too long');
    expect(slow).toHaveBeenCalledTimes(1); // it may have been sent
  });
});

describe('The bot on its server', () => {
  it('is connected and filled in without anybody doing it by hand', async () => {
    const { api, of } = telegram();
    expect(await setUpBot(api, { webUrl: `${SITE}/`, webhookSecret: SECRET })).toBe(
      'tilora_test_bot',
    );
    expect(of('setWebhook')).toEqual([
      {
        url: `${SITE}/api/v1/bot/webhook`,
        secret_token: SECRET,
        allowed_updates: ['message', 'callback_query'],
      },
    ]);
    expect(of('setChatMenuButton')[0].menu_button).toMatchObject({
      type: 'web_app',
      web_app: { url: SITE },
    });
    expect(of('setMyCommands').map((body) => body.language_code)).toEqual([undefined, 'ru', 'en']);
    // Uzbek has no code: it is also for those whose language is not here
    expect(of('setMyDescription').map((body) => body.language_code)).toEqual([
      undefined,
      'ru',
      'en',
    ]);
  });

  it('writes the texts only when they are new, since Telegram allows few changes', async () => {
    const { api, of } = telegram();
    await setUpBot(api, { webUrl: SITE, webhookSecret: SECRET });
    await setUpBot(api, { webUrl: SITE, webhookSecret: SECRET });
    expect(of('setMyDescription')).toHaveLength(3);
    expect(of('setMyShortDescription')).toHaveLength(3);
    expect(of('setWebhook')).toHaveLength(2); // the address may have changed
  });

  it('does nothing with a token that does not work', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { api, calls } = telegram({ token: 'bad' });
    expect(await setUpBot(api, { webUrl: SITE, webhookSecret: SECRET })).toBeNull();
    expect(calls).toEqual([]);
  });

  it('is found where it works, so that a local copy leaves it alone', async () => {
    expect(await whereBotWorks(telegram({ webhook: `${SITE}/api/v1/bot/webhook` }).api)).toBe(
      'tilora.example',
    );
    expect(await whereBotWorks(telegram().api)).toBeNull();
  });

  it('says about itself what Telegram has room for, in plain words', () => {
    for (const { about, description } of Object.values(BOT_PROFILE)) {
      expect([...about].length).toBeLessThanOrEqual(120);
      expect([...description].length).toBeLessThanOrEqual(512);
      expect(`${about}${description}`).not.toMatch(/\p{Extended_Pictographic}|\bAI\b|CEFR/u);
    }
  });
});

describe('A copied key', () => {
  it('is found in the message it stands in, and nothing else is', async () => {
    const { findKeys } = (await import(
      new URL('../../../infra/server/paste-key.mjs', import.meta.url).href
    )) as { findKeys: (text: string) => Array<{ service: { name: string }; key: string }> };
    const token = `123456789:${'Ab_-9'.repeat(7)}`;
    const names = (text: string) => findKeys(text).map(({ service, key }) => [service.name, key]);

    expect(names(`Use this token to access the HTTP API:\r\n${token}\r\nKeep it safe.`)).toEqual([
      ['TELEGRAM_BOT_TOKEN', token],
    ]);
    expect(names(` gsk_${'a1B2'.repeat(12)}\n`)).toEqual([
      ['GROQ_API_KEY', `gsk_${'a1B2'.repeat(12)}`],
    ]);
    expect(names('https://example.com:8443/some/long/path?at=12:30, call 998901234567')).toEqual(
      [],
    );
  });
});

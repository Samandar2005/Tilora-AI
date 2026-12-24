import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isPasswordResetTokenValid,
  PASSWORD_RESET_TTL_SEC,
  readPasswordResetUserId,
  signPasswordResetToken,
} from '../src/auth/passwordReset.js';
import { signTiloraToken } from '../src/auth/telegramAuth.js';
import { env } from '../src/config/env.js';
import { buildApp } from '../src/server.js';
import { createMailer, type MailMessage } from '../src/services/mailer.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const savedWebUrl = env.TMA_WEB_URL;
beforeEach(() => {
  env.TMA_WEB_URL = 'https://tilora.example/';
});
afterEach(() => {
  env.TMA_WEB_URL = savedWebUrl;
  vi.restoreAllMocks();
});

async function setup(sendMail?: ((message: MailMessage) => Promise<void>) | null) {
  const outbox: MailMessage[] = [];
  const store = new InMemoryTiloraStore();
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null),
    sendMail:
      sendMail === undefined
        ? async (message) => {
            outbox.push(message);
          }
        : sendMail,
  });
  const call = async (
    method: 'GET' | 'POST' | 'DELETE' | 'PATCH',
    url: string,
    payload?: object,
    token?: string,
  ) => {
    const res = await app.inject({
      method,
      url: `/api/v1${url}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      ...(payload ? { payload } : {}),
    });
    return { status: res.statusCode, body: res.json() };
  };
  const register = async (username: string, email = `${username}@mail.example`) => {
    const res = await call('POST', '/auth/register', {
      username,
      email,
      displayName: username,
      password: 'first-password',
    });
    return res.body as { token: string; user: { id: string; hasPassword: boolean } };
  };
  const login = (identifier: string, password: string) =>
    call('POST', '/auth/login', { identifier, password });
  const requestLink = async (email: string): Promise<string> => {
    const before = outbox.length;
    expect((await call('POST', '/auth/password/forgot', { email })).status).toBe(200);
    await vi.waitFor(() => expect(outbox.length).toBeGreaterThan(before));
    return outbox.at(-1)?.text.match(/#reset=(\S+)/)?.[1] ?? '';
  };
  return { app, store, outbox, call, register, login, requestLink };
}

describe('Forgotten password', () => {
  it('mails a link that sets a new password and ends the old sessions', async () => {
    const { outbox, call, register, login, requestLink } = await setup();
    const { token: oldSession } = await register('dilnoza');
    const link = await requestLink('  Dilnoza@Mail.Example '.trim());
    expect(outbox[0].to).toBe('dilnoza@mail.example');
    expect(outbox[0].text).toContain('https://tilora.example/#reset=');

    const reset = await call('POST', '/auth/password/reset', {
      token: link,
      password: 'second-password',
    });
    expect(reset.status).toBe(200);
    expect((await call('GET', '/account/me', undefined, reset.body.token)).status).toBe(200);
    expect((await call('GET', '/account/me', undefined, oldSession)).status).toBe(401);
    expect((await call('GET', '/phonetics/rules', undefined, oldSession)).status).toBe(401);
    expect((await login('dilnoza', 'first-password')).status).toBe(401);
    expect((await login('dilnoza', 'second-password')).status).toBe(200);
  });

  it('accepts a link only once, even for two requests at the same moment', async () => {
    const { call, register, requestLink } = await setup();
    await register('dilnoza');
    const link = await requestLink('dilnoza@mail.example');
    const attempt = (password: string) =>
      call('POST', '/auth/password/reset', { token: link, password });
    const both = await Promise.all([attempt('from-first-tab'), attempt('from-second-tab')]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
    const again = await attempt('third-password');
    expect(again.status).toBe(400);
    expect(again.body.error).toBe('RESET_LINK_INVALID');
  });

  it('answers the same for addresses without an account and sends them nothing', async () => {
    const { outbox, call, register } = await setup();
    await register('dilnoza');
    const known = await call('POST', '/auth/password/forgot', { email: 'dilnoza@mail.example' });
    const unknown = await call('POST', '/auth/password/forgot', { email: 'nobody@mail.example' });
    expect(unknown).toEqual(known);
    await vi.waitFor(() => expect(outbox).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(outbox.map((m) => m.to)).toEqual(['dilnoza@mail.example']);
  });

  it('does not flood one address, and hides that it stopped', async () => {
    const { outbox, call, register } = await setup();
    await register('dilnoza');
    for (let i = 0; i < 6; i += 1) {
      const res = await call('POST', '/auth/password/forgot', { email: 'dilnoza@mail.example' });
      expect(res.status).toBe(200);
    }
    await new Promise((r) => setTimeout(r, 20));
    expect(outbox).toHaveLength(3);
  });

  it('says so when email is not set up, and survives a broken mail server', async () => {
    const off = await setup(null);
    const refused = await off.call('POST', '/auth/password/forgot', { email: 'a@mail.example' });
    expect(refused.status).toBe(503);
    expect(refused.body.error).toBe('MAIL_NOT_CONFIGURED');

    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = await setup(() => Promise.reject(new Error('SMTP is down')));
    await broken.register('dilnoza');
    const res = await broken.call('POST', '/auth/password/forgot', {
      email: 'dilnoza@mail.example',
    });
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(logged).toHaveBeenCalled());
    expect(JSON.stringify(logged.mock.calls)).not.toContain('dilnoza');
  });

  it('refuses links that are expired, changed, or made for another account', () => {
    const subject = { userId: 'usr_1', passwordHash: 'scrypt$aa$bb', sessionVersion: 2 };
    const token = signPasswordResetToken(subject, 'secret', 1_000);
    const check = (t: string, over: Partial<typeof subject> = {}, secret = 'secret', now = 1_001) =>
      isPasswordResetTokenValid(t, { ...subject, ...over }, secret, now);

    expect(readPasswordResetUserId(token)).toBe('usr_1');
    expect(check(token)).toBe(true);
    expect(check(token, {}, 'secret', 1_000 + PASSWORD_RESET_TTL_SEC)).toBe(false);
    expect(check(token, { passwordHash: 'scrypt$cc$dd' })).toBe(false);
    expect(check(token, { sessionVersion: 3 })).toBe(false);
    expect(check(token, {}, 'other-secret')).toBe(false);

    const [, signature] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'usr_1', exp: 9e9 })).toString('base64url');
    expect(check(`${forged}.${signature}`)).toBe(false);
    for (const junk of ['', '.', 'abc', `${token}.x`, 'e30.e30']) {
      expect(check(junk)).toBe(false);
      expect(() => readPasswordResetUserId(junk)).not.toThrow();
    }
  });

  it('prints the letter in development and is off elsewhere without an SMTP server', () => {
    const config = { SMTP_URL: '', MAIL_FROM: '' };
    expect(createMailer({ ...config, APP_ENV: 'development' })).toBeTypeOf('function');
    expect(createMailer({ ...config, APP_ENV: 'production' })).toBeNull();
    expect(
      createMailer({ APP_ENV: 'production', SMTP_URL: 'smtp://localhost:2525', MAIL_FROM: '' }),
    ).toBeNull();
    expect(
      createMailer({
        APP_ENV: 'production',
        SMTP_URL: 'smtp://localhost:2525',
        MAIL_FROM: 'Tilora <no-reply@tilora.example>',
      }),
    ).toBeTypeOf('function');
  });
});

describe('Signed-in account changes', () => {
  it('changes the password only with the current one and signs other devices out', async () => {
    const { call, register, login } = await setup();
    const { token } = await register('dilnoza');
    const otherDevice = (await login('dilnoza', 'first-password')).body.token as string;

    const wrong = await call(
      'POST',
      '/account/password',
      { currentPassword: 'guess', newPassword: 'second-password' },
      token,
    );
    expect([wrong.status, wrong.body.error]).toEqual([403, 'INVALID_PASSWORD']);

    const changed = await call(
      'POST',
      '/account/password',
      { currentPassword: 'first-password', newPassword: 'second-password' },
      token,
    );
    expect(changed.status).toBe(200);
    expect((await call('GET', '/account/me', undefined, changed.body.token)).status).toBe(200);
    expect((await call('GET', '/account/me', undefined, otherDevice)).status).toBe(401);
    expect((await login('dilnoza', 'second-password')).status).toBe(200);
  });

  it('stops password guessing inside an open session', async () => {
    const { call, register } = await setup();
    const { token } = await register('dilnoza');
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      statuses.push((await call('DELETE', '/account', { password: `guess${i}` }, token)).status);
    }
    expect(statuses).toEqual([403, 403, 403, 403, 403, 429]);
    expect((await call('GET', '/account/me', undefined, token)).status).toBe(200);
  });

  it('adds an email for recovery, but not one that belongs to somebody else', async () => {
    const { call, register, requestLink } = await setup();
    await register('owner', 'taken@mail.example');
    const { token } = await register('dilnoza', '');
    const setEmail = (email: string, password = 'first-password') =>
      call('POST', '/account/email', { email, password }, token);

    expect((await setEmail('new@mail.example', 'guess')).status).toBe(403);
    expect((await setEmail('Taken@mail.example')).status).toBe(409);
    const saved = await setEmail('New@mail.example');
    expect(saved.body.user.email).toBe('new@mail.example');
    expect(await requestLink('new@mail.example')).not.toBe('');
  });

  it('deletes the account with its data and frees the name', async () => {
    const { store, call, register, login } = await setup();
    const { token, user } = await register('dilnoza');
    await store.upsertChatThread({ userId: user.id, title: 'My talk' });
    await store.upsertVocabWord({
      userId: user.id,
      assignedDate: '2026-12-25',
      word: 'reliable',
      meaningLocalized: 'ishonchli',
    });

    expect((await call('DELETE', '/account', {}, token)).status).toBe(403);
    const deleted = await call('DELETE', '/account', { password: 'first-password' }, token);
    expect(deleted).toEqual({ status: 200, body: { deleted: true } });

    expect((await call('GET', '/account/me', undefined, token)).status).toBe(401);
    expect((await call('GET', '/coach/conversations', undefined, token)).status).toBe(401);
    expect((await login('dilnoza', 'first-password')).status).toBe(401);
    expect(await store.listChatThreads(user.id)).toEqual([]);
    expect(await store.listVocabWords(user.id)).toEqual([]);

    const again = await register('dilnoza');
    expect(again.user.id).not.toBe(user.id);
  });

  it('lets Telegram-only accounts leave without a password they never had', async () => {
    const { store, call } = await setup();
    const user = await store.upsertTelegramUser({ telegramId: 77n });
    expect(user.hasPassword).toBe(false);
    const token = signTiloraToken(
      { sub: user.id, isPro: false, uiLang: 'uz_latn' },
      env.JWT_SECRET,
    );
    // A token from before `sv` existed is accepted while the password has never changed
    expect((await call('GET', '/account/me', undefined, token)).body.user.hasPassword).toBe(false);
    const password = await call('POST', '/account/password', { newPassword: 'abcdef' }, token);
    expect(password.body.error).toBe('NO_PASSWORD_LOGIN');
    expect((await call('DELETE', '/account', {}, token)).status).toBe(200);
    expect(await store.getUserById(user.id)).toBeNull();
  });

  it('refuses voice turns from the gateway once the session has ended', async () => {
    const { app, call, register } = await setup();
    const { token, user } = await register('dilnoza');
    const turn = async (sessionVersion: number) =>
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/internal/voice-turn',
          headers: { 'x-internal-gateway-secret': env.INTERNAL_GATEWAY_SECRET },
          payload: { userId: user.id, sessionVersion, audioBase64: 'AAAAAAAAAAAAAAAA' },
        })
      ).statusCode;
    await call(
      'POST',
      '/account/password',
      { currentPassword: 'first-password', newPassword: 'second-password' },
      token,
    );
    expect(await turn(0)).toBe(401);
    expect(await turn(1)).not.toBe(401);
  });
});

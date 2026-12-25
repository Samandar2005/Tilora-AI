import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BOT_COPY } from '../src/bot/botCopy.js';
import type { TelegramApi } from '../src/bot/telegramApi.js';
import { env } from '../src/config/env.js';
import { buildApp } from '../src/server.js';
import { joinedProfile } from '../src/services/joinAccounts.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { DOOR_SEC, TelegramDoors } from '../src/services/telegramDoors.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const ALI = 777001;
let savedToken: string;
beforeEach(() => {
  savedToken = env.TELEGRAM_BOT_TOKEN;
  env.TELEGRAM_BOT_TOKEN = '1:test';
});
afterEach(() => {
  env.TELEGRAM_BOT_TOKEN = savedToken;
});

async function setup() {
  const store = new InMemoryTiloraStore();
  const sent: Array<{ text: string; buttons: Array<{ text: string; callback_data?: string }> }> =
    [];
  const api: TelegramApi = {
    call: async (method, payload) => {
      if (method === 'sendMessage') {
        const markup = payload.reply_markup as {
          inline_keyboard?: (typeof sent)[number]['buttons'][];
        };
        sent.push({ text: String(payload.text), buttons: (markup?.inline_keyboard ?? []).flat() });
      }
      return 200;
    },
    ask: async () => null,
    sendVoice: async () => 200,
    download: async () => Buffer.alloc(0),
  };
  const app = await buildApp({ store, quotaGuard: new QuotaGuard(store, null), telegramApi: api });
  const post = async (url: string, payload: object = {}, token = '') => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1${url}`,
      payload,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    return { status: res.statusCode, body: res.json() };
  };
  let id = 0;
  const from = { id: ALI, first_name: 'Ali', language_code: 'uz' };
  const write = (text: string, who = from) =>
    app.tiloraBot.handle({
      update_id: (id += 1),
      message: { message_id: id, chat: { id: who.id, type: 'private' }, from: who, text },
    });
  const press = (data: string, who = from) =>
    app.tiloraBot.handle({
      update_id: (id += 1),
      callback_query: {
        id: `c${id}`,
        from: who,
        message: { chat: { id: who.id }, message_id: 1 },
        data,
      },
    });
  const register = async (username: string) =>
    (await post('/auth/register', { username, displayName: 'Dilnoza', password: 'test-password' }))
      .body as {
      token: string;
      user: { id: string };
    };
  /** What the link to Telegram makes the bot receive. */
  const follow = (url: string) => write(`/start ${new URL(url).searchParams.get('start')}`);
  const pick = (text: string) =>
    press(sent.at(-1)!.buttons.find((b) => b.text === text)!.callback_data!);
  return { store, sent, post, write, press, register, follow, pick, copy: BOT_COPY.uz_latn };
}

describe('Signing in with Telegram', () => {
  it('opens the account of the bot after the number was picked there', async () => {
    const { store, sent, post, write, follow, pick, copy } = await setup();
    await write('/start');
    const door = (await post('/auth/telegram/door')).body;
    expect(door.url).toMatch(/^https:\/\/t\.me\/\w+\?start=login_[\w-]{16}$/);
    expect(door.url).not.toContain(door.secret);
    const wait = () => post('/auth/telegram/door/wait', { secret: door.secret });
    expect((await wait()).body).toEqual({ status: 'waiting' });

    await follow(door.url);
    expect(sent.at(-1)!.text).toBe(copy.doorLogin);
    expect(sent.at(-1)!.buttons.map((b) => b.text)).toEqual(
      expect.arrayContaining([String(door.number), copy.doorNo]),
    );
    expect((await wait()).body).toEqual({ status: 'waiting' }); // seen is not agreed
    await pick(String(door.number));
    expect(sent.at(-1)!.text).toBe(copy.doorOpen);

    const opened = await wait();
    const owner = await store.upsertTelegramUser({ telegramId: BigInt(ALI) });
    expect(opened.body).toMatchObject({
      status: 'open',
      user: { id: owner.id, hasTelegram: true },
    });
    expect((await wait()).status).toBe(410); // passed once
  });

  it('stays closed for a wrong number, a refusal and somebody who only knows the link', async () => {
    const { sent, post, follow, press, pick, copy } = await setup();
    const wrong = (await post('/auth/telegram/door')).body;
    await follow(wrong.url);
    const other = sent
      .at(-1)!
      .buttons.find((b) => /^\d+$/.test(b.text) && b.text !== String(wrong.number))!;
    await press(other.callback_data!);
    expect(sent.at(-1)!.text).toBe(copy.doorWrong);
    expect(await post('/auth/telegram/door/wait', { secret: wrong.secret })).toMatchObject({
      status: 410,
      body: { error: 'DOOR_GONE' },
    });

    const refused = (await post('/auth/telegram/door')).body;
    await follow(refused.url);
    await pick(copy.doorNo);
    expect(sent.at(-1)!.text).toBe(copy.doorClosed);
    await follow(refused.url);
    expect(sent.at(-1)!.text).toBe(copy.doorGone);

    const code = new URL((await post('/auth/telegram/door')).body.url).searchParams.get('start')!;
    expect((await post('/auth/telegram/door/wait', { secret: code.padEnd(43, 'x') })).status).toBe(
      410,
    );
  });

  it('is offered only where there is a bot', async () => {
    const { post } = await setup();
    env.TELEGRAM_BOT_TOKEN = '';
    expect(await post('/auth/telegram/door')).toMatchObject({
      status: 503,
      body: { error: 'TELEGRAM_OFF' },
    });
  });
});

describe('Giving an account its Telegram', () => {
  it('makes one account of the two, with the words and talks of both', async () => {
    const { store, sent, post, write, register, follow, pick } = await setup();
    await write('/start');
    const bot = await store.upsertTelegramUser({ telegramId: BigInt(ALI) });
    await store.upsertVocabWord({
      userId: bot.id,
      assignedDate: '2026-12-25',
      word: 'honest',
      meaningLocalized: 'halol',
    });
    await store.updateUserProfile(bot.id, {
      totalXp: 50,
      sessionsCount: 5,
      cefrLevel: 'B2',
      cefrScore: 70,
    });
    const { token, user } = await register('dilnoza');
    await store.updateUserProfile(user.id, { totalXp: 10, sessionsCount: 1, learningGoal: 'IT' });

    expect((await post('/account/telegram/door')).status).toBe(401);
    const door = (await post('/account/telegram/door', {}, token)).body;
    await follow(door.url);
    expect(sent.at(-1)!.text).toContain('“Dilnoza”'); // whose account it is
    await pick(String(door.number));
    expect(sent.at(-1)!.text).toBe(BOT_COPY.uz_latn.doorJoined);

    const joined = (await post('/auth/telegram/door/wait', { secret: door.secret })).body;
    expect(joined).toMatchObject({
      status: 'open',
      user: {
        id: user.id,
        username: 'dilnoza',
        hasTelegram: true,
        totalXp: 60,
        sessionsCount: 6,
        learningGoal: 'IT',
        cefrLevel: 'B2',
      },
    });
    expect(await store.getUserById(bot.id)).toBeNull();
    expect((await store.listVocabWords(user.id)).map((it) => it.word)).toEqual(['honest']);
    expect((await store.upsertTelegramUser({ telegramId: BigInt(ALI) })).id).toBe(user.id);
    // The site is still open with the same sign-in
    expect(await post('/account/telegram/door', {}, token)).toMatchObject({
      status: 409,
      body: { error: 'TELEGRAM_TAKEN' },
    });
  });

  it('does not take a Telegram that belongs to another account', async () => {
    const { store, sent, post, register, follow, pick, copy } = await setup();
    const link = async (name: string) => {
      const { token, user } = await register(name);
      const door = (await post('/account/telegram/door', {}, token)).body;
      await follow(door.url);
      await pick(String(door.number));
      return user.id;
    };
    const first = await link('first');
    await link('second');
    expect(sent.at(-1)!.text).toBe(copy.doorTaken);
    expect((await store.upsertTelegramUser({ telegramId: BigInt(ALI) })).id).toBe(first);
  });

  it('keeps the longer streak and the level of whoever has practised more', async () => {
    const store = new InMemoryTiloraStore();
    const make = async (telegramId: bigint, patch: object) => {
      const { id } = await store.upsertTelegramUser({ telegramId });
      return (await store.updateUserProfile(id, patch))!;
    };
    const site = await make(1n, {
      currentStreak: 2,
      lastActiveDate: '2026-12-26',
      cefrLevel: 'B1',
      sessionsCount: 9,
      voices: { emma: 'woman3' },
    });
    const bot = await make(2n, {
      currentStreak: 7,
      lastActiveDate: '2026-12-26',
      cefrLevel: 'C1',
      sessionsCount: 3,
      voices: { emma: 'woman2', reader: 'man' },
      reminderHour: 19,
    });
    expect(joinedProfile(site, bot)).toMatchObject({
      currentStreak: 7,
      cefrLevel: 'B1',
      sessionsCount: 12,
      voices: { emma: 'woman3', reader: 'man' },
      reminderHour: 19,
    });
    const old = { ...bot, lastActiveDate: '2026-12-01' };
    expect(joinedProfile(site, old).currentStreak).toBe(2); // that one has ended
  });
});

describe('A door', () => {
  it('closes by itself, and cannot be found by its link', () => {
    let now = 0;
    const doors = new TelegramDoors(() => now);
    const { code, secret, number } = doors.open('login');
    expect(doors.at(code)?.choices).toContain(number);
    expect(doors.pass(code)).toBeNull();
    now = DOOR_SEC * 1000 - 1;
    expect(doors.pass(secret)).toEqual({ openedBy: null });
    now += 1;
    expect(doors.at(code)).toBeNull();
    expect(doors.pass(secret)).toBeNull();
  });
});

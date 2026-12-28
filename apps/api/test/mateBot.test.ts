import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOT_COPY } from '../src/bot/botCopy.js';
import type { TelegramApi } from '../src/bot/telegramApi.js';
import type { TelegramUpdate } from '../src/bot/telegramBot.js';
import type { UiLang } from '../src/domain/phonetics.js';
import type { GenerateOptions } from '../src/integrations/zeroBudgetRouter.js';
import { buildApp } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { splitContext } from '../src/services/talkThread.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const CHAT = 777002;
const copy = BOT_COPY.uz_latn;
const VOICE = { voice: { file_id: 'f1', duration: 9, mime_type: 'audio/ogg' } };
type Sent = { method: string; payload: Record<string, any> };

const buttonsOf = ({ payload }: Sent): Array<{ text: string; callback_data: string }> =>
  (payload.reply_markup?.inline_keyboard ?? []).flat();

async function setup(over: { turns?: number; deaf?: boolean; remember?: string[] } = {}) {
  const store = new InMemoryTiloraStore();
  const sent: Sent[] = [];
  const prompts: string[] = [];
  const said: Array<{ text: string; uiLang: UiLang; voice?: string }> = [];
  const api: TelegramApi = {
    call: async (method, payload) => {
      if (method !== 'sendChatAction' && method !== 'answerCallbackQuery') {
        sent.push({ method, payload });
      }
      return 200;
    },
    ask: async () => null,
    sendVoice: async (chat_id, _ogg, options) => {
      sent.push({ method: 'sendVoice', payload: { chat_id, ...options } });
      return 200;
    },
    download: async () => Buffer.alloc(64, 1),
  };
  const facts = [...(over.remember ?? [])];
  const answerTo = (system: string) => {
    if (system.startsWith('# LOOKING BACK')) {
      const recap = { summary: 'Uyda ishlash <haqida>.', view: 'Uy yaxshi.', question: 'Nega?' };
      if (!system.includes('It was a debate')) return recap;
      return {
        ...recap,
        marks: { argument: 7, proof: 5, answering: 6, manner: 9 },
        best: 'Vaqt.',
        weak: 'Misol yo‘q.',
        stronger: 'Aniqroq ayting.',
      };
    }
    if (system.startsWith('# COMPANION, FIRST LINE')) {
      return { reply: 'Assalomu alaykum! Kun qanday?', ideas: [], remember: [] };
    }
    if (system.startsWith('# COMPANION')) {
      const text = facts.shift();
      return {
        reply: 'Qiziq <fikr>!',
        ideas: [],
        remember: text ? [{ text, date: null, replaces: [] }] : [],
      };
    }
    if (system.startsWith('# HOW TO SAY')) return { phrases: ['I work at home.'], note: '' };
    return { reply: 'Nice! And you?', ideas: [] };
  };
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeMateTurns: over.turns ?? 40 }),
    telegramApi: api,
    toVoiceFn: async (audio) => audio,
    generateLlmFn: vi.fn(async (prompt: string, _task: string, options?: GenerateOptions) => {
      const system = options?.systemInstruction ?? '';
      prompts.push(`${system}\n${prompt}`);
      return {
        provider: 'groq-llama-3.3' as const,
        data: JSON.stringify(answerTo(system)),
        sessionUuid: 's',
        latencyMs: 1,
        attempts: [],
      };
    }),
    analyzeMemoryFn: async () => null,
    measureAudioFn: async () => 9,
    transcribeFn: async ({ language }) => {
      if (over.deaf) throw new Error('nobody hears');
      return {
        provider: 'groq-whisper',
        transcript: language === 'uz' ? 'Men uyda ishlayman' : 'I work at home',
        latencyMs: 1,
        sessionUuid: 's',
      };
    },
    synthesizeUzFn: async ({ text, uiLang, voice }) => {
      said.push({ text, uiLang, voice });
      return { buffer: Buffer.from('uz'), mimeType: 'audio/mpeg', provider: 'edge-neural-uz' };
    },
    synthesizeFn: async () => ({
      provider: 'kokoro-82m',
      audioBuffer: Buffer.from('en'),
      mimeType: 'audio/wav',
      latencyMs: 1,
    }),
    runDualVoiceCoachFn: async () => {
      throw new Error('not looked at here');
    },
  });
  let id = 0;
  const from = { id: CHAT, first_name: 'Ali', language_code: 'uz' };
  const act = async (update: Omit<TelegramUpdate, 'update_id'>) => {
    const before = sent.length;
    await app.tiloraBot.handle({ update_id: (id += 1), ...update });
    // The clock of the talks counts in milliseconds
    await new Promise((resolve) => setTimeout(resolve, 2));
    return sent.slice(before);
  };
  const write = (more: object | string) =>
    act({
      message: {
        message_id: 1,
        chat: { id: CHAT, type: 'private' },
        from,
        ...(typeof more === 'string' ? { text: more } : more),
      },
    });
  const press = (data: string) => {
    expect(Buffer.byteLength(data)).toBeLessThanOrEqual(64); // Telegram takes no more
    return act({
      callback_query: { id: 'c', from, message: { chat: { id: CHAT }, message_id: 50 }, data },
    });
  };
  /** Presses the button with this text on one of the messages. */
  const tap = (messages: Sent[], text: string) => {
    const button = messages.flatMap(buttonsOf).find((it) => it.text === text);
    if (!button) throw new Error(`No button "${text}"`);
    return press(button.callback_data);
  };
  const learner = () => store.upsertTelegramUser({ telegramId: BigInt(CHAT), uiLang: 'uz_latn' });
  const threads = async (kind: 'mate' | 'live_coach') =>
    store.listChatThreads((await learner()).id, kind);
  return { store, prompts, said, write, press, tap, learner, threads };
}

afterEach(() => vi.useRealTimers());

it('keeps a topic of one’s own whole, with a preset before it or without', () => {
  const topic = 'Baxt nima: erishishmi yoki qanoatmi?';
  expect(splitContext(topic)).toEqual({ preset: 'daily_life', own: topic });
  expect(splitContext(`work_it: ${topic}`)).toEqual({ preset: 'work_it', own: topic });
  expect(splitContext('')).toEqual({ preset: 'daily_life', own: '' });
});

describe('The Uzbek companion in Telegram', () => {
  it('shows the young and the others apart, and everybody has a talk on the phone', async () => {
    const bot = await setup();
    const menu = await bot.write('/suhbatdosh');
    const young = await bot.tap(menu, copy.mateYoung);
    expect(young[0].payload.text).toContain('<b>Shahzoda</b>');
    const chosen = await bot.tap(young, 'Bekzod');
    expect(chosen[0].payload.text).toContain('<b>Bekzod</b>');
    const elders = await bot.tap(chosen, copy.mateElders);
    expect(elders[0].payload.text).toContain('<b>Zilola</b>');
  });

  it('begins a free talk with a voice of its own, and goes on with it', async () => {
    const bot = await setup();
    const menu = await bot.write('/suhbatdosh');
    expect(menu[0].payload.text).toContain('<b>Zilola</b>');
    const other = await bot.tap(menu, 'Temur');
    expect(other[0].payload.text).toContain('<b>Temur</b>');
    const [opening, voice] = await bot.tap(other, copy.mateFree);
    // The words at once, the voice as soon as it is there
    expect(opening).toMatchObject({
      method: 'sendMessage',
      payload: { text: 'Assalomu alaykum! Kun qanday?' },
    });
    expect(voice).toMatchObject({ method: 'sendVoice', payload: { disable_notification: true } });
    expect(bot.said).toEqual([
      { text: 'Assalomu alaykum! Kun qanday?', uiLang: 'uz_latn', voice: 'man' },
    ]);
    expect(other[0].method).toBe('editMessageText');

    const [answer] = await bot.write('Zo‘r, rahmat');
    expect(answer.payload.text).toBe('Qiziq &lt;fikr&gt;!');
    expect(buttonsOf(answer).map((it) => it.text)).toEqual([copy.mateEnglish]);
    const [second] = await bot.write(VOICE);
    expect(second.payload.text).toBe(
      `${copy.heard}: <i>Men uyda ishlayman</i>\n\nQiziq &lt;fikr&gt;!`,
    );
    expect(buttonsOf(second).map((it) => it.text)).toEqual([copy.mateEnglish, copy.mateEnd]);

    // One talk, the same that the app shows, and nothing of it in English
    const [thread, ...more] = await bot.threads('mate');
    expect(more).toEqual([]);
    expect(thread).toMatchObject({ partner: 'temur', contextPreset: 'free' });
    expect(thread.turnsJson.map((turn) => turn.heardText)).toEqual([
      '',
      'Zo‘r, rahmat',
      'Men uyda ishlayman',
    ]);
    expect(await bot.threads('live_coach')).toEqual([]);
  });

  it('reads Uzbek with an Uzbek voice in the Russian interface, too', async () => {
    const bot = await setup();
    await bot.store.updateUserProfile((await bot.learner()).id, { uiLang: 'ru' });
    await bot.press('m|free|zilola');
    expect(bot.said[0]).toMatchObject({ uiLang: 'uz_latn', voice: 'woman' });
  });

  it('goes back to English when that is asked for', async () => {
    const bot = await setup();
    const opening = await bot.press('m|free|zilola');
    await bot.write('Salom');
    await bot.tap(opening, copy.mateBack);
    await bot.write('I like tea very much');
    const [english] = await bot.threads('live_coach');
    expect(english.turnsJson.at(-1)?.heardText).toBe('I like tea very much');
    expect((await bot.threads('mate'))[0].turnsJson).toHaveLength(2);
  });

  it('is left after six hours, and by the daily reminder that asks for English', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00Z') }); // 17:00 there
    const bot = await setup();
    await bot.press('m|free|zilola');
    const user = await bot.learner();
    await bot.store.updateUserProfile(user.id, { reminderHour: 19 });
    vi.setSystemTime(new Date('2026-12-28T13:30:00Z'));
    await bot.write('Hali shu yerdaman');
    expect((await bot.threads('mate'))[0].turnsJson).toHaveLength(2);
    vi.setSystemTime(new Date('2026-12-28T14:10:00Z')); // reminded at 19:00
    await bot.write('My day was good');
    expect(await bot.threads('live_coach')).toHaveLength(1);

    await bot.store.updateUserProfile(user.id, { reminderHour: null });
    vi.setSystemTime(new Date('2026-12-28T15:00:00Z'));
    await bot.press('m|free|zilola');
    vi.setSystemTime(new Date('2026-12-28T21:01:00Z'));
    await bot.write('Good night');
    expect((await bot.threads('live_coach'))[0].turnsJson.at(-1)?.heardText).toBe('Good night');
  });

  it('does not take over a talk that was held in the app', async () => {
    const bot = await setup();
    const user = await bot.learner();
    await bot.store.upsertChatThread({
      userId: user.id,
      kind: 'mate',
      title: 'Ilovada',
      contextPreset: 'free',
      customContext: '',
      partner: 'zilola',
      turnsJson: [],
      historyJson: [{ role: 'user', text: 'Salom' }],
    });
    await bot.write('I had a good day');
    expect(await bot.threads('live_coach')).toHaveLength(1);
  });

  it('exchanges opinions about the question of the day or another one', async () => {
    const bot = await setup();
    const list = await bot.press('m|list|zilola|opinion|0');
    const lines = String(list[0].payload.text).split('\n').slice(2);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toContain(copy.mateToday);
    const more = await bot.tap(list, copy.mateMore);
    expect(more[0].payload.text).not.toContain(lines[0]);
    await bot.tap(list, '1');
    const [thread] = await bot.threads('mate');
    expect(thread.contextPreset).toBe('opinion');
    expect(lines[0]).toContain(thread.customContext);
  });

  it('debates a topic of the learner’s own, and judges it in the end', async () => {
    const bot = await setup();
    const list = await bot.press('m|list|temur|debate|0');
    expect((await bot.tap(list, copy.mateOwn))[0].payload.text).toBe(copy.mateOwnAsk);
    // Spoken it is not taken: the question comes again
    expect((await bot.write(VOICE))[0].payload.text).toBe(copy.mateOwnAsk);
    const asked = await bot.write('Uydan <ishlash> yaxshiroq');
    expect(asked[0].payload.text).toContain('<b>Uydan &lt;ishlash&gt; yaxshiroq</b>');
    await bot.tap(asked, copy.mateAgainst);
    expect((await bot.threads('mate'))[0]).toMatchObject({
      contextPreset: 'debate_against',
      customContext: 'Uydan <ishlash> yaxshiroq',
      partner: 'temur',
    });
    await bot.write('Yo‘lga vaqt ketmaydi');
    const second = await bot.write('Akam ham shunday ishlaydi');
    const recap = await bot.tap(second, copy.mateEnd);
    const text = String(recap[0].payload.text);
    expect(text).toContain(`<b>${copy.mateScore}: `);
    expect(text).toContain('Uyda ishlash &lt;haqida&gt;.');
    expect(text).toContain(`<b>${copy.mateWeak}</b>\nMisol yo‘q.`);

    // And the same in English
    await bot.tap(recap, copy.mateToEnglish);
    expect((await bot.threads('live_coach'))[0].customContext).toBe('Uydan <ishlash> yaxshiroq');
  });

  it('asks for a topic again that a new version of the server has forgotten', async () => {
    const bot = await setup();
    expect((await bot.press('m|side|temur|own|for'))[0].payload.text).toBe(copy.mateOwnAsk);
    expect(await bot.threads('mate')).toEqual([]);
  });

  it('shows what it remembers, uses it later, and forgets it when asked', async () => {
    const bot = await setup({ remember: ['Bankda ishlaydi', 'Mushugi bor'] });
    await bot.press('m|free|zilola');
    const [, , learned] = await bot.write('Men bankda ishlayman');
    expect(learned.payload.text).toBe(`${copy.mateLearned}: <b>Bankda ishlaydi</b>`);
    await bot.write('Mushugim ham bor');
    expect(bot.prompts.at(-1)).toContain('Bankda ishlaydi');
    const user = await bot.learner();
    expect(await bot.store.listMateFacts(user.id)).toHaveLength(2);

    const [forgotten] = await bot.tap([learned], copy.mateForget);
    expect(forgotten).toMatchObject({
      method: 'editMessageText',
      payload: { text: copy.mateForgotten },
    });
    const list = await bot.press('m|facts');
    expect(list[0].payload.text).toContain('Mushugi bor');
    expect(list[0].payload.text).not.toContain('Bankda');
    const [empty] = await bot.tap(list, '1');
    expect(empty.payload.text).toBe(copy.mateFactsEmpty);

    await bot.store.addMateFacts(user.id, [{ text: 'Futbol o‘ynaydi', date: null }]);
    const sure = await bot.press('m|all');
    expect(await bot.store.listMateFacts(user.id)).toHaveLength(1); // only asked so far
    await bot.tap(sure, copy.mateForgetSure);
    expect(await bot.store.listMateFacts(user.id)).toEqual([]);
  });

  it('says a line in English without asking for it to be repeated', async () => {
    const bot = await setup();
    await bot.press('m|free|zilola');
    const answer = await bot.write('Men uyda ishlayman');
    const [english] = await bot.tap(answer, copy.mateEnglish);
    expect(english.payload.caption).toContain('<b>I work at home.</b>');
    expect(english.payload.caption).not.toContain(copy.howNow);
    await bot.write('Davom etamiz'); // still in Uzbek
    expect((await bot.threads('mate'))[0].turnsJson).toHaveLength(3);
  });

  it('says when it cannot hear, and when today’s lines are used up', async () => {
    const deaf = await setup({ deaf: true });
    await deaf.press('m|free|zilola');
    expect((await deaf.write(VOICE))[0].payload.text).toBe(copy.mateWrite);

    const bot = await setup({ turns: 1 });
    await bot.press('m|free|zilola');
    expect((await bot.write('Salom'))[0].payload.text).toBe(copy.mateLimit);
    expect((await bot.write('/limit'))[0].payload.text).toContain('Suhbatdosh: 0 ta gap');
  });

  it('ignores buttons of a talk that was deleted, and of somebody else', async () => {
    const bot = await setup();
    const other = await bot.store.upsertTelegramUser({ telegramId: 5n, uiLang: 'uz_latn' });
    const [fact] = await bot.store.addMateFacts(other.id, [{ text: 'Sir', date: null }]);
    await bot.press(`m|cut|${fact.id}`);
    expect(await bot.store.listMateFacts(other.id)).toHaveLength(1);
    for (const data of [
      'm|end|thr_gone',
      'm|en|thr_gone|t',
      'm|say|thr_gone',
      'm|pick|x|debate|99',
    ]) {
      expect(await bot.press(data)).toEqual([]);
    }
  });
});

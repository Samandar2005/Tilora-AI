import { describe, expect, it, vi } from 'vitest';
import { BOT_COPY } from '../src/bot/botCopy.js';
import { chooseReminderHour, sendDueReminders } from '../src/bot/reminders.js';
import { createTelegramApi, type TelegramApi } from '../src/bot/telegramApi.js';
import { describeAnalysis, publishCommands, type TelegramUpdate } from '../src/bot/telegramBot.js';
import {
  LiveVoiceAnalysisSchema,
  type runDualVoiceCoachTurn,
} from '../src/integrations/liveVoiceCoach.js';
import type { GenerateOptions } from '../src/integrations/zeroBudgetRouter.js';
import { buildApp } from '../src/server.js';
import { getTashkentDateKey, QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const CHAT = 777001;
const HEARD = 'Yesterday I go to the big market with my mother';
const LANGS = ['uz_latn', 'uz_cyrl', 'ru', 'en'] as const;

/** Records what the bot sends; `status` decides what Telegram answers. */
function fakeTelegram(status: (method: string) => number = () => 200) {
  const sent: Array<{ method: string; payload: Record<string, unknown> }> = [];
  const api: TelegramApi = {
    call: async (method, payload) => {
      sent.push({ method, payload });
      return status(method);
    },
    ask: async () => null,
    sendVoice: async (chat_id, ogg, options) => {
      sent.push({ method: 'sendVoice', payload: { chat_id, ogg: ogg.toString(), ...options } });
      return status('sendVoice');
    },
    download: vi.fn(async () => Buffer.alloc(64, 1)),
  };
  const texts = () =>
    sent.filter((s) => s.method !== 'sendChatAction' && s.method !== 'answerCallbackQuery');
  return { api, sent, texts };
}
const buttons = (payload: Record<string, unknown>) =>
  (
    (
      payload.reply_markup as {
        inline_keyboard?: Array<Array<{ text: string; callback_data?: string }>>;
      }
    )?.inline_keyboard ?? []
  ).flat();

async function setup(
  over: {
    voiceSec?: number;
    coach?: typeof runDualVoiceCoachTurn;
    heard?: string;
    voiceBroken?: boolean;
    senseless?: boolean;
    status?: (method: string) => number;
  } = {},
) {
  const store = new InMemoryTiloraStore();
  const telegram = fakeTelegram(over.status);
  const voices: string[] = [];
  const speeds: Array<number | undefined> = [];
  const generate = vi.fn(async (_prompt: string, _task: string, options?: GenerateOptions) => {
    const system = options?.systemInstruction ?? '';
    const data = JSON.stringify(
      system.startsWith('# WHY')
        ? {
            answer: 'Yesterday o‘tgan zamon <went>.',
            examples: [{ english: 'I saw him.', meaning: 'Ko‘rdim.' }],
          }
        : system.startsWith('# HOW TO SAY')
          ? { phrases: over.senseless ? [] : ['I <can’t> come.', 'I won’t make it.'], note: '' }
          : system.startsWith('# SAY IT SIMPLER')
            ? {
                simple: 'Good! What things did you buy?',
                meaning: 'Zo‘r! Nima sotib oldingiz?',
                words: [{ english: 'buy', meaning: 'sotib olmoq' }],
              }
            : { reply: 'Nice! What did you buy?', ideas: [] },
    );
    return {
      provider: 'groq-llama-3.3' as const,
      data,
      sessionUuid: 's',
      latencyMs: 1,
      attempts: [],
    };
  });
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeVoiceSec: over.voiceSec ?? 5000 }),
    telegramApi: telegram.api,
    toVoiceFn: async (audio) => Buffer.from(`ogg:${audio}`),
    generateLlmFn: generate,
    analyzeMemoryFn: async () => null,
    measureAudioFn: async () => 12,
    transcribeFn: async () => ({
      provider: 'groq-whisper',
      transcript: over.heard ?? HEARD,
      latencyMs: 1,
      sessionUuid: 's',
    }),
    synthesizeFn: async ({ speaker = '', speed }) => {
      voices.push(speaker);
      speeds.push(speed);
      if (over.voiceBroken) throw new Error('no voice');
      return {
        provider: 'kokoro-82m',
        audioBuffer: Buffer.from('wav'),
        mimeType: 'audio/wav',
        latencyMs: 1,
      };
    },
    runDualVoiceCoachFn:
      over.coach ??
      (async () => ({
        analysis: LiveVoiceAnalysisSchema.parse({
          heard_transcript: HEARD,
          intended_english: 'Yesterday I went to the big market.',
          better_native_variant: 'I went to the market.',
          intelligibility_pct: 81,
          words: [],
          mistakes: [
            { said: 'I go to', correct: 'I went to', why: 'o‘tgan zamon', kind: 'grammar' },
          ],
        }),
        uzbekFeedbackAudioBase64: '',
        uzbekFeedbackMimeType: '',
        englishDemoAudioBase64: '',
        englishDemoMimeType: '',
        providers: { analyzer: 'test', feedbackTts: '', englishDemoTts: '' },
        sessionUuid: 's',
        latencyMs: 1,
      })),
  });
  let id = 0;
  const from = { id: CHAT, first_name: 'Ali', language_code: 'uz' };
  const message = (more: object, chatType = 'private'): TelegramUpdate => ({
    update_id: (id += 1),
    message: { message_id: id, chat: { id: CHAT, type: chatType }, from, ...more },
  });
  const press = (data: string): TelegramUpdate => ({
    update_id: (id += 1),
    callback_query: { id: `cb${id}`, from, message: { chat: { id: CHAT }, message_id: 50 }, data },
  });
  const learner = () => store.upsertTelegramUser({ telegramId: BigInt(CHAT), uiLang: 'uz_latn' });
  return {
    app,
    bot: app.tiloraBot,
    store,
    generate,
    message,
    press,
    learner,
    voices,
    speeds,
    ...telegram,
  };
}

describe('What the bot says', () => {
  it('has every text in all four languages, in plain words', () => {
    const keys = Object.keys(BOT_COPY.uz_latn);
    for (const lang of LANGS) {
      expect(Object.keys(BOT_COPY[lang])).toEqual(keys);
      const texts = Object.values(BOT_COPY[lang]).flatMap((value) =>
        typeof value === 'function'
          ? [(value as (...args: unknown[]) => string)(3, 7, false, 5)]
          : typeof value === 'string'
            ? [value]
            : Object.values(value),
      );
      for (const text of texts) {
        expect(text.trim(), lang).not.toBe('');
        expect(text).not.toMatch(
          /undefined|NaN|\bL1\b|X-Ray|Rentgen|kvota|quota|\p{Extended_Pictographic}/iu,
        );
        expect(text.replace(/<\/?b>/g, '')).not.toMatch(/[<&]/); // sent as HTML
      }
    }
    expect(BOT_COPY.uz_latn.remind(0, 0, 0)).not.toContain('kutmoqda');
    expect(BOT_COPY.uz_latn.remind(0, 0, 1)).toContain('1 ta uy vazifasi');
    expect(BOT_COPY.en.remind(1, 2, 0)).toContain('1 word, 2 mistakes');
  });

  it('escapes what the learner said', () => {
    const analysis = LiveVoiceAnalysisSchema.parse({
      better_native_variant: 'a < b & c',
      mistakes: [],
      words: [],
    });
    const { text, hasMistake } = describeAnalysis(analysis, 'x', BOT_COPY.uz_latn);
    expect(text).toBe('Tabiiyroq: <b>a &lt; b &amp; c</b>');
    expect(hasMistake).toBe(false);
    expect(
      describeAnalysis(LiveVoiceAnalysisSchema.parse({ words: [] }), 'x', BOT_COPY.uz_latn).text,
    ).toBe(BOT_COPY.uz_latn.allGood);
  });

  it('fills the command menu', async () => {
    const { api, sent } = fakeTelegram();
    await publishCommands(api);
    expect(sent.map((s) => s.payload.language_code)).toEqual([undefined, 'ru', 'en']);
    expect((sent[0].payload.commands as unknown[]).length).toBe(9);
  });
});

describe('A voice message', () => {
  const voice = { voice: { file_id: 'f1', duration: 9, mime_type: 'audio/ogg' } };

  it('is answered in words when no voice can be made, and then corrected', async () => {
    const { bot, message, texts, api, store, learner } = await setup({ voiceBroken: true });
    await bot.handle(message(voice));
    expect(api.download).toHaveBeenCalledWith('f1');
    const [answer, correction] = texts();
    expect(answer.payload.text).toBe('Nice! What did you buy?');
    expect(correction.payload.text).toContain('Shu yerda xato bor: <b>I go to</b>');
    expect(correction.payload.text).toContain('Javobi: <tg-spoiler>I went to</tg-spoiler>');
    expect(correction.payload.text).toContain('81%');
    expect(correction.payload.text).toContain(HEARD);
    const [fix, why] = buttons(correction.payload);
    expect([fix.text, why.text]).toEqual(['Tuzataman', 'Nega?']);
    expect(Buffer.byteLength(why.callback_data ?? '')).toBeLessThanOrEqual(64);
    const user = await learner();
    expect((await store.listMistakes(user.id))[0]).toMatchObject({ said: 'I go to' });
    expect((await store.getDailyQuota(user.id, getTashkentDateKey())).voiceSecUsed).toBe(12);
  });

  it('is answered with a voice message', async () => {
    const { bot, message, texts, store, learner } = await setup();
    await bot.handle(message(voice));
    expect(texts()[0]).toMatchObject({
      method: 'sendVoice',
      payload: { chat_id: CHAT, ogg: 'ogg:wav', caption: 'Nice! What did you buy?' },
    });
    expect(await store.listChatThreads((await learner()).id)).toHaveLength(1);
  });

  it('goes on with the same talk, until a new one is asked for', async () => {
    const { bot, message, press, store, learner, generate } = await setup();
    await bot.handle(message(voice));
    await bot.handle(message({ text: 'We bought a lot of apples there' }));
    const user = await learner();
    let threads = await store.listChatThreads(user.id);
    expect(threads.map((t) => t.turnsJson.length)).toEqual([2]);
    expect(generate.mock.calls.at(-1)?.[0]).toContain(HEARD);
    await bot.handle(message({ text: '/talk' }));
    await bot.handle(message({ text: 'Now I want to talk about football' }));
    threads = await store.listChatThreads(user.id);
    // The partner began the second one, and the learner answered
    expect(threads.map((t) => t.turnsJson.map((turn) => Boolean(turn.heardText)))).toEqual([
      [false, true],
      [true, true],
    ]);
    await bot.handle(press('talk:new'));
    expect(await store.listChatThreads(user.id)).toHaveLength(3);
  });

  it('lets the learner choose who to talk to, and keeps that voice', async () => {
    const { bot, message, press, store, learner, texts, sent, voices } = await setup();
    await bot.handle(message({ text: '/partner' }));
    const asked = texts().at(-1)!.payload;
    expect(asked.text).toContain('<b>Jack</b>: Dasturchi');
    expect(buttons(asked).map((it) => it.callback_data)).toEqual([
      'partner:emma',
      'partner:jack',
      'partner:grace',
      'partner:leo',
    ]);
    await bot.handle(press('partner:jack'));
    const opening = sent.at(-1)!;
    expect(opening.method).toBe('sendVoice');
    expect(opening.payload.caption).toContain('I’m Jack');
    await bot.handle(message({ text: 'I like winter because of the snow' }));
    expect(voices).toEqual(['man', 'man']);
    // Another voice for him, chosen in the app
    await store.updateUserProfile((await learner()).id, { voices: { jack: 'man3' } });
    await bot.handle(message({ text: 'And I like summer because of the sea' }));
    expect(voices.at(-1)).toBe('man3');
    expect((await learner()).partner).toBe('jack');
    expect((await store.listChatThreads((await learner()).id))[0]).toMatchObject({
      partner: 'jack',
    });
    await bot.handle(press('partner:nobody')); // an old button: the list again
    expect(texts().at(-1)?.payload.text).toBe(asked.text);
  });

  it('says its line again more simply and slowly, with the meaning hidden', async () => {
    const { bot, message, press, sent, texts, speeds } = await setup();
    await bot.handle(message(voice));
    const [simpler, how] = buttons(texts()[0].payload);
    expect([simpler.text, how.text]).toEqual(['Tushunmadim', 'Qanday aytaman?']);
    expect(Buffer.byteLength(simpler.callback_data ?? '')).toBeLessThanOrEqual(64);
    await bot.handle(press(simpler.callback_data ?? ''));
    expect(sent.at(-1)).toMatchObject({
      method: 'sendVoice',
      payload: {
        parse_mode: 'HTML',
        caption:
          'Good! What things did you buy?\n\n<b>buy</b>: sotib olmoq\n\n<tg-spoiler>Zo‘r! Nima sotib oldingiz?</tg-spoiler>',
      },
    });
    expect(speeds).toEqual([undefined, 0.75]);
    const count = texts().length;
    await bot.handle(press('simple|gone|gone'));
    expect(texts()).toHaveLength(count);
  });

  it('puts what the learner wants to say into English, and then waits for an answer again', async () => {
    const { bot, message, press, store, learner, texts } = await setup({
      heard: 'Men bora olmayman',
    });
    const copy = BOT_COPY.uz_latn;
    await bot.handle(message({ text: '/talk' }));
    await bot.handle(press('how:ask'));
    expect(texts().at(-1)?.payload.text).toBe(copy.howAsk);
    await bot.handle(message(voice));
    expect(texts().at(-1)).toMatchObject({
      method: 'sendVoice', // the phrase is heard before the learner says it
      payload: {
        caption: `Eshitganim: <i>Men bora olmayman</i>\n\n<b>I &lt;can’t&gt; come.</b>\n<b>I won’t make it.</b>\n\n${copy.howNow}`,
      },
    });
    const user = await learner();
    const turns = async () => (await store.listChatThreads(user.id))[0].turnsJson.length;
    expect(await turns()).toBe(1); // a question is not a part of the talk
    await bot.handle(message(voice));
    expect(await turns()).toBe(2);

    await bot.handle(press('how:ask')); // asked with the command after all
    await bot.handle(message({ text: '/how men bora olmayman' }));
    expect(texts().at(-1)?.payload.caption).toContain('I won’t make it.');
    expect(await turns()).toBe(2);
    await bot.handle(message({ text: 'I like football' }));
    expect(await turns()).toBe(3);
    await bot.handle(message({ text: '/how' }));
    await bot.handle(message({ text: '/talk' })); // a new talk ends the question
    await bot.handle(message({ text: 'Hello there' }));
    expect((await store.listChatThreads(user.id))[0].turnsJson.at(-1)?.heardText).toBe(
      'Hello there',
    );
  });

  it('lets the learner ask again when it made no sense', async () => {
    const { bot, message, texts, store, learner } = await setup({ senseless: true });
    await bot.handle(message({ text: '/how' }));
    await bot.handle(message({ text: 'asdf' }));
    expect(texts().at(-1)?.payload.text).toBe(BOT_COPY.uz_latn.howAgain);
    await bot.handle(message({ text: 'asdf' }));
    expect(texts().at(-1)?.payload.text).toBe(BOT_COPY.uz_latn.howAgain);
    expect(await store.listChatThreads((await learner()).id)).toHaveLength(0);
  });

  it('lets the learner put a mistake right, with a closer hint each time', async () => {
    const { bot, message, press, texts, store, learner } = await setup();
    const copy = BOT_COPY.uz_latn;
    const ownFix = async () => {
      await bot.handle(message(voice));
      const [fix] = buttons(texts().at(-1)!.payload);
      await bot.handle(press(fix.callback_data ?? ''));
      expect(texts().at(-1)?.payload.text).toBe(copy.fixAsk);
    };
    await ownFix();
    await bot.handle(message({ text: 'I go to the market' }));
    expect(texts().at(-1)?.payload.text).toBe(`${copy.fixAgain} I w… to`);
    await bot.handle(message({ text: 'I went to the market' }));
    expect(texts().at(-1)?.payload.text).toBe(`${copy.fixRight}: <b>I went to</b>`);

    await ownFix();
    await bot.handle(message({ text: 'I go to' }));
    await bot.handle(message(voice)); // aloud, and wrong again
    expect(texts().at(-1)?.payload.text).toBe(
      `Eshitganim: <i>${HEARD}</i>\n\nJavobi: <b>I went to</b>\no‘tgan zamon`,
    );
    const [thread] = await store.listChatThreads((await learner()).id);
    expect(thread.turnsJson.map((turn) => turn.fix?.by)).toEqual(['self', 'shown']);
    // After that a message is an answer again
    await bot.handle(message({ text: 'We bought some apples' }));
    expect((await store.listChatThreads((await learner()).id))[0].turnsJson).toHaveLength(3);
  });

  it('explains a mistake when asked why', async () => {
    const { bot, message, press, texts } = await setup();
    await bot.handle(message(voice));
    const [, why] = buttons(texts().at(-1)!.payload);
    await bot.handle(press(why.callback_data ?? ''));
    expect(texts().at(-1)?.payload.text).toBe(
      'Yesterday o‘tgan zamon &lt;went&gt;.\n\n<b>I saw him.</b>\nKo‘rdim.',
    );
    const count = texts().length;
    await bot.handle(press('why|gone|gone'));
    expect(texts()).toHaveLength(count);
  });

  it('is refused politely when it is too long, silent, or the day is used up', async () => {
    const copy = BOT_COPY.uz_latn;
    const long = await setup();
    await long.bot.handle(long.message({ voice: { ...voice.voice, duration: 500 } }));
    expect(long.texts().at(-1)?.payload.text).toBe(copy.tooLong);
    expect(long.api.download).not.toHaveBeenCalled();

    const silent = await setup({ heard: ' ' });
    await silent.bot.handle(silent.message(voice));
    expect(silent.texts().map((s) => s.payload.text)).toEqual([copy.noSpeech]);

    const used = await setup({ voiceSec: 5 });
    await used.bot.handle(used.message(voice));
    await used.bot.handle(used.message(voice));
    const last = used.texts().at(-1)!;
    expect(last.payload.text).toBe(copy.limitReached);
    expect(buttons(last.payload)[0].callback_data).toBe('quiz:next');
  });

  it('is not answered twice, nor in a group', async () => {
    const { bot, message, texts } = await setup();
    const update = message(voice);
    await Promise.all([bot.handle(update), bot.handle(update)]);
    expect(texts()).toHaveLength(2);
    await bot.handle(message(voice, 'group'));
    await bot.handle(message({ text: 'hello everybody in this group' }, 'supergroup'));
    expect(texts()).toHaveLength(2);
  });

  it('gets an answer even when something breaks', async () => {
    const { bot, message, texts, api } = await setup();
    vi.mocked(api.download).mockRejectedValueOnce(new Error('offline'));
    await bot.handle(message(voice));
    expect(texts().at(-1)?.payload.text).toBe(BOT_COPY.uz_latn.busy);
  });
});

describe('Word quiz', () => {
  const words = [
    'reliable:ishonchli',
    'commute:qatnamoq',
    'awkward:noqulay',
    'worth:arziydigan',
    'suggest:taklif qilmoq',
  ];
  async function withWords() {
    const context = await setup();
    const user = await context.learner();
    for (const pair of words) {
      const [word, meaningLocalized] = pair.split(':');
      await context.store.upsertVocabWord({
        userId: user.id,
        assignedDate: getTashkentDateKey(),
        word,
        meaningLocalized,
      });
    }
    return { ...context, user };
  }

  it('asks a due word with four different meanings and takes the answer once', async () => {
    const { bot, message, press, texts, store, user } = await withWords();
    await bot.handle(message({ text: '/quiz' }));
    const question = texts().at(-1)!;
    const choices = buttons(question.payload);
    expect(choices).toHaveLength(4);
    expect(new Set(choices.map((c) => c.text)).size).toBe(4);
    const wordId = choices[0].callback_data!.split('|')[1];
    const word = (await store.getVocabWordById(user.id, wordId))!;
    expect(question.payload.text).toContain(word.word);
    expect(choices.map((c) => c.text)).toContain(word.meaningLocalized);

    await bot.handle(press(`q|${wordId}|${wordId}`));
    const shown = texts().at(-1)!;
    expect(shown.method).toBe('editMessageText');
    expect(shown.payload.text).toContain(BOT_COPY.uz_latn.quizRight);
    expect(await store.getVocabWordById(user.id, wordId)).toMatchObject({
      intervalDays: 2,
      status: 'learning',
    });
    await bot.handle(press(`q|${wordId}|${wordId}`));
    expect(await store.getVocabWordById(user.id, wordId)).toMatchObject({ intervalDays: 2 });
  });

  it('teaches after a wrong answer and ends when nothing is due', async () => {
    const { bot, press, texts, store, user } = await withWords();
    const list = await store.listVocabWords(user.id);
    await bot.handle(press(`q|${list[0].id}|${list[1].id}`));
    expect(texts().at(-1)?.payload.text).toContain(list[1].meaningLocalized);
    expect(await store.getVocabWordById(user.id, list[0].id)).toMatchObject({ intervalDays: 1 });
    for (const word of list) await bot.handle(press(`q|${word.id}|${word.id}`));
    await bot.handle(press('quiz:next'));
    expect(texts().at(-1)?.payload.text).toBe(BOT_COPY.uz_latn.quizDone);
  });

  it('brings the words of the day to somebody who never opened the app', async () => {
    const { bot, message, texts, store, learner } = await setup();
    await bot.handle(message({ text: '/quiz' }));
    expect(buttons(texts().at(-1)!.payload)).toHaveLength(4);
    expect((await store.listVocabWords((await learner()).id)).length).toBeGreaterThan(5);
  });
});

describe('Reminders', () => {
  const at = (hour: number, day = '2026-12-25') =>
    new Date(`${day}T${String(hour).padStart(2, '0')}:10:00+05:00`);

  it('are sent only to those who chose an hour, once a day', async () => {
    const { bot, message, press, store, learner, texts, api } = await setup();
    expect((await learner()).reminderHour).toBeNull();
    await bot.handle(message({ text: '/remind' }));
    expect(buttons(texts().at(-1)!.payload).map((b) => b.callback_data)).toEqual([
      'remind:8',
      'remind:13',
      'remind:19',
      'remind:21',
    ]);
    expect(await sendDueReminders({ store, api, now: at(19) })).toBe(0);

    await bot.handle(press('remind:19'));
    expect((await learner()).reminderHour).toBe(19);
    const day = '2027-01-05';
    expect(await sendDueReminders({ store, api, now: at(18, day) })).toBe(0);
    const both = await Promise.all([
      sendDueReminders({ store, api, now: at(19, day) }),
      sendDueReminders({ store, api, now: at(19, day) }),
    ]);
    expect(both[0] + both[1]).toBe(1);
    expect(await sendDueReminders({ store, api, now: at(20, day) })).toBe(0);
    const reminder = texts().at(-1)!;
    expect(reminder.payload.chat_id).toBe(CHAT);
    expect(buttons(reminder.payload).at(-1)?.callback_data).toBe('remind:off');

    await bot.handle(press('remind:off'));
    expect((await learner()).reminderHour).toBeNull();
    expect(await sendDueReminders({ store, api, now: at(19, '2027-01-06') })).toBe(0);
  });

  it('leave alone those who have practised, come late, or blocked the bot', async () => {
    const { store, learner, api } = await setup();
    const user = await learner();
    await store.updateUserProfile(user.id, { reminderHour: 8, lastActiveDate: '2027-01-05' });
    expect(await sendDueReminders({ store, api, now: at(8, '2027-01-05') })).toBe(0);
    expect(await sendDueReminders({ store, api, now: at(11, '2027-01-06') })).toBe(0); // too late in the day
    expect(await sendDueReminders({ store, api, now: at(10, '2027-01-07') })).toBe(1);

    const blocked = fakeTelegram(() => 403);
    expect(await sendDueReminders({ store, api: blocked.api, now: at(8, '2027-01-08') })).toBe(0);
    expect((await learner()).reminderHour).toBeNull();
  });

  it('begin tomorrow when the hour has passed already', async () => {
    const { store, learner, api } = await setup();
    const user = await learner();
    await chooseReminderHour(store, user.id, 8, at(9, '2027-01-05'));
    expect(await sendDueReminders({ store, api, now: at(9, '2027-01-05') })).toBe(0);
    expect(await sendDueReminders({ store, api, now: at(8, '2027-01-06') })).toBe(1);
  });

  it('still comes today when a later hour is chosen after an earlier one', async () => {
    const { store, learner, api } = await setup();
    const user = await learner();
    await chooseReminderHour(store, user.id, 8, at(9, '2027-01-05'));
    await chooseReminderHour(store, user.id, 19, at(9, '2027-01-05'));
    expect(await sendDueReminders({ store, api, now: at(19, '2027-01-05') })).toBe(1);
  });

  it('can be chosen in the app too', async () => {
    const { app, store, learner } = await setup();
    const user = await learner();
    const { buildAuthSessionResponse } = await import('../src/services/accountService.js');
    const { token } = await buildAuthSessionResponse(new QuotaGuard(store, null), user);
    const patch = (reminderHour: unknown) =>
      app.inject({
        method: 'PATCH',
        url: '/api/v1/account/profile',
        headers: { authorization: `Bearer ${token}` },
        payload: { reminderHour },
      });
    expect((await patch(19)).json().user).toMatchObject({ hasTelegram: true, reminderHour: 19 });
    expect((await patch(3)).statusCode).toBe(400);
    expect((await patch(null)).json().user.reminderHour).toBeNull();
  });
});

describe('Telegram calls', () => {
  it('downloads a file in two steps and refuses large ones', async () => {
    const size = { value: 10 };
    const fetchFn = vi.fn(async (url: string) =>
      url.includes('getFile')
        ? Response.json({ ok: true, result: { file_path: 'voice/1.oga', file_size: size.value } })
        : new Response('voice!'),
    );
    const api = createTelegramApi('T0KEN', fetchFn as unknown as typeof fetch);
    expect((await api.download('f1')).toString()).toBe('voice!');
    expect(fetchFn.mock.calls[1][0]).toBe('https://api.telegram.org/file/botT0KEN/voice/1.oga');
    size.value = 50_000_000;
    await expect(api.download('f1')).rejects.toThrow('too large');
  });

  it('stays silent without a token', async () => {
    const fetchFn = vi.fn();
    const api = createTelegramApi('  ', fetchFn as unknown as typeof fetch);
    expect(await api.call('sendMessage', {})).toBe(0);
    expect(await api.sendVoice(1, Buffer.from('x'), {})).toBe(0);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

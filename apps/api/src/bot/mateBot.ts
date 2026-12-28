import {
  ALL_DEBATES,
  ALL_OPINIONS,
  deliveryOf,
  inScript,
  MATE_PEOPLE,
  matePersonOf,
  mixed,
  questionOfTheDay,
  type MateFact,
  type MateMode,
  type MateSide,
  type MateTone,
} from '../domain/mate.js';
import type { UiLang } from '../domain/phonetics.js';
import type { RouteKit } from '../routes/routeKit.js';
import { createMate } from '../services/mateTalk.js';
import { getTashkentDateKey, QuotaExceededError } from '../services/quotaGuard.js';
import type { UserRecord } from '../store/tiloraStore.js';
import { BOT_COPY } from './botCopy.js';
import { escapeHtml, keyboard, type Button } from './botParts.js';
import type { TelegramApi } from './telegramApi.js';

/** After this long the next message is for the English partner again. */
const SAME_TALK_MS = 6 * 60 * 60 * 1000;
const TOPICS_SHOWN = 6;
/** More than this does not fit one message; the app shows all of them. */
const FACTS_SHOWN = 20;
/** A caption has 1024 characters, and the answer matters more than what was heard. */
const QUOTE = 250;

const TOPICS = { opinion: ALL_OPINIONS, debate: ALL_DEBATES };
const PEOPLE_IN_A_ROW = 4;
type TopicMode = keyof typeof TOPICS;
const topicModeOf = (text: string): TopicMode => (text === 'debate' ? 'debate' : 'opinion');

const shorten = (text: string, most: number) =>
  text.length > most ? `${text.slice(0, most).trimEnd()}…` : text;

const inRows = <T>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

/** What the companion waits for: a topic in the learner's own words. */
export interface MateWish {
  person: string;
  mode: TopicMode;
}

/** The companion in Telegram: the same talks and the same memory as in the app. */
export function createMateBot(options: {
  kit: RouteKit;
  api: TelegramApi;
  toVoice: (audio: Buffer) => Promise<Buffer>;
  /** Where the app is: a bot cannot talk on the phone, so live talks are held there. */
  appUrl?: string;
  /** The next message of this chat is a topic. */
  expectTopic: (chatId: number, wish: MateWish) => void;
  /** Says a line of the learner in English. */
  sayInEnglish: (chatId: number, user: UserRecord, text: string) => Promise<void>;
  /** Goes on about a topic with an English partner. */
  talkInEnglish: (chatId: number, user: UserRecord, topic: string) => Promise<void>;
}) {
  const { kit, api } = options;
  const { store } = kit;
  const mate = createMate(kit);
  /** A topic of one's own for a debate, until the side is chosen. */
  const ownTopics = new Map<number, string>();

  const send = (chatId: number, text: string, buttons?: ReturnType<typeof keyboard>) =>
    api.call('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      ...(buttons ? { reply_markup: buttons } : {}),
    });
  const edit = (
    chatId: number,
    message_id: number,
    text: string,
    reply_markup: ReturnType<typeof keyboard> = keyboard(),
  ) =>
    api.call('editMessageText', {
      chat_id: chatId,
      message_id,
      text,
      parse_mode: 'HTML',
      reply_markup,
    });

  /** The companion's line as a voice message, with the words under it. */
  const speak = async (
    chatId: number,
    uiLang: UiLang,
    personId: string,
    { reply: text, tone }: { reply: string; tone: MateTone },
    caption: string,
    buttons: ReturnType<typeof keyboard>,
  ) => {
    // Telegram shows "records a voice message" for five seconds only
    const record = () =>
      void api
        .call('sendChatAction', { chat_id: chatId, action: 'record_voice' })
        .catch(() => undefined);
    const recording = setInterval(record, 4_500);
    try {
      const { buffer } = await kit.speakUzbek({
        text,
        talksFirst: true,
        // Only the script matters: for Russian a Russian voice would read it
        uiLang: uiLang === 'uz_cyrl' ? 'uz_cyrl' : 'uz_latn',
        ...deliveryOf(matePersonOf(personId), tone),
      });
      const status = await api.sendVoice(chatId, await options.toVoice(buffer), {
        caption,
        parse_mode: 'HTML',
        reply_markup: buttons,
      });
      if (status < 400) return;
    } catch (err) {
      console.warn('[MateBot] Ovoz tayyorlanmadi:', err instanceof Error ? err.message : err);
    } finally {
      clearInterval(recording);
    }
    await send(chatId, caption, buttons); // the words matter more than the voice
  };

  /** Runs what counts against the companion's own limit. */
  const within = async (chatId: number, user: UserRecord, work: () => Promise<void>) => {
    try {
      await work();
    } catch (err) {
      const copy = BOT_COPY[user.uiLang];
      if (err instanceof QuotaExceededError) await send(chatId, copy.mateLimit);
      else if ((err as { publicCode?: string }).publicCode === 'WRITE_INSTEAD') {
        await send(chatId, copy.mateWrite);
      } else throw err;
    }
  };

  const menu = async (user: UserRecord, personId?: string) => {
    const copy = BOT_COPY[user.uiLang];
    const [last] = personId ? [] : await store.listChatThreads(user.id, 'mate', 1);
    const person = matePersonOf(personId ?? last?.partner ?? '');
    const nameOf = (it: typeof person) => inScript(it.name, user.uiLang);
    const isPeer = (it: typeof person) => Boolean(it.isYoung) === Boolean(person.isYoung);
    const otherAge = MATE_PEOPLE.find((it) => !isPeer(it));
    return {
      text: `${copy.mateWelcome}\n\n<b>${nameOf(person)}</b>: ${person.about[user.uiLang]}`,
      buttons: keyboard(
        [
          { text: copy.mateFree, callback_data: `m|free|${person.id}` },
          { text: copy.mateOpinion, callback_data: `m|list|${person.id}|opinion|0` },
          { text: copy.mateDebate, callback_data: `m|list|${person.id}|debate|0` },
        ],
        ...(options.appUrl?.startsWith('https://')
          ? [[{ text: copy.mateLive, web_app: { url: `${options.appUrl}/?mate=${person.id}` } }]]
          : []),
        ...inRows(
          MATE_PEOPLE.filter((it) => it.id !== person.id && isPeer(it)).map((it): Button => ({
            text: nameOf(it),
            callback_data: `m|who|${it.id}`,
          })),
          PEOPLE_IN_A_ROW,
        ),
        ...(otherAge
          ? [
              [
                {
                  text: person.isYoung ? copy.mateElders : copy.mateYoung,
                  callback_data: `m|who|${otherAge.id}`,
                },
              ],
            ]
          : []),
        [{ text: copy.mateFacts, callback_data: 'm|facts' }],
      ),
    };
  };

  const topicList = (user: UserRecord, personId: string, mode: TopicMode, from: number) => {
    const copy = BOT_COPY[user.uiLang];
    const topics = TOPICS[mode];
    // The question of the day comes first, the others after it
    const today = mode === 'opinion' ? questionOfTheDay(getTashkentDateKey()) : null;
    const inOrder = [...new Set([...(today ? [today] : []), ...mixed(topics)])];
    const shown = Array.from({ length: TOPICS_SHOWN }, (_, i) =>
      topics.indexOf(inOrder[(from + i) % inOrder.length]),
    );
    const lines = shown.map((at, i) => {
      const text = `<b>${i + 1}.</b> ${escapeHtml(inScript(topics[at], user.uiLang))}`;
      return topics[at] === today ? `${text} (${copy.mateToday})` : text;
    });
    const next = (from + TOPICS_SHOWN) % topics.length;
    return {
      text: `${mode === 'debate' ? copy.mateDebateAsk : copy.mateTopicAsk}\n\n${lines.join('\n')}`,
      buttons: keyboard(
        shown.map((at, i) => ({
          text: String(i + 1),
          callback_data: `m|pick|${personId}|${mode}|${at}`,
        })),
        [
          { text: copy.mateMore, callback_data: `m|list|${personId}|${mode}|${next}` },
          { text: copy.mateOwn, callback_data: `m|own|${personId}|${mode}` },
        ],
      ),
    };
  };

  const begin = (
    chatId: number,
    user: UserRecord,
    talk: { person: string; mode: MateMode; side?: MateSide; topic?: string },
  ) =>
    within(chatId, user, async () => {
      await api.call('sendChatAction', { chat_id: chatId, action: 'record_voice' });
      const copy = BOT_COPY[user.uiLang];
      const { reply, tone } = await mate.open(user, {
        side: 'for',
        topic: '',
        ...talk,
        uiLang: user.uiLang,
        isPrivate: false,
        isOpen: true,
        via: 'bot',
      });
      await speak(
        chatId,
        user.uiLang,
        talk.person,
        { reply, tone },
        escapeHtml(reply),
        keyboard([
          { text: copy.mateChange, callback_data: `m|menu|${talk.person}` },
          { text: copy.mateBack, callback_data: 'talk:new' },
        ]),
      );
    });

  const askSide = (chatId: number, user: UserRecord, person: string, at: string, topic: string) => {
    const copy = BOT_COPY[user.uiLang];
    return send(
      chatId,
      `<b>${escapeHtml(topic)}</b>\n\n${copy.mateSideAsk}`,
      keyboard([
        { text: copy.mateFor, callback_data: `m|side|${person}|${at}|for` },
        { text: copy.mateAgainst, callback_data: `m|side|${person}|${at}|against` },
      ]),
    );
  };

  /** A topic in the learner's own words. */
  const takeTopic = async (chatId: number, user: UserRecord, wish: MateWish, text: string) => {
    const topic = text.trim().slice(0, 200);
    if (wish.mode === 'opinion') return begin(chatId, user, { ...wish, topic });
    ownTopics.set(chatId, topic);
    if (ownTopics.size > 5_000) ownTopics.delete(ownTopics.keys().next().value!);
    await askSide(chatId, user, wish.person, 'own', topic);
  };

  /**
   * The talk with the companion that the next message belongs to, or `null` when it is for the English
   * partner. It is read from the talks themselves, so a new version of the server does not lose it.
   */
  const current = async (user: UserRecord, now = new Date()): Promise<string | null> => {
    const [[thread], [english]] = await Promise.all([
      store.listChatThreads(user.id, 'mate', 1),
      store.listChatThreads(user.id, 'live_coach', 1),
    ]);
    const last = thread?.turnsJson.at(-1);
    if (last?.via !== 'bot') return null; // a talk of the app stays there
    const at = Date.parse(last.createdAt);
    if (now.getTime() - at >= SAME_TALK_MS) return null;
    if (Date.parse(english?.turnsJson.at(-1)?.createdAt ?? '') > at) return null;
    // The daily reminder asks for a line in English, and whoever has practised gets none
    const today = getTashkentDateKey(now);
    if (user.reminderHour !== null && user.lastActiveDate !== today) {
      const reminded = Date.parse(`${today}T00:00:00+05:00`) + user.reminderHour * 3_600_000;
      if (at < reminded && reminded <= now.getTime()) return null;
    }
    return thread.id;
  };

  const converse = (
    chatId: number,
    user: UserRecord,
    threadId: string,
    said: { audio: Buffer | null; mimeType?: string; text: string },
  ) =>
    within(chatId, user, async () => {
      const copy = BOT_COPY[user.uiLang];
      const answer = await mate.turn(user, {
        threadId,
        audio: said.audio,
        mimeType: said.mimeType ?? 'audio/ogg',
        text: said.text,
        uiLang: user.uiLang,
        via: 'bot',
        // The thread knows the rest
        history: [],
        person: '',
        mode: 'free',
        side: 'for',
        topic: '',
        isPrivate: false,
        isOpen: true,
      });
      const quote = said.audio
        ? `${copy.heard}: <i>${escapeHtml(shorten(answer.heard, QUOTE))}</i>\n\n`
        : '';
      await speak(
        chatId,
        user.uiLang,
        answer.person,
        answer,
        `${quote}${escapeHtml(answer.reply)}`,
        keyboard([
          { text: copy.mateEnglish, callback_data: `m|en|${answer.threadId}|${answer.turnId}` },
          ...(answer.linesCount > 1
            ? [{ text: copy.mateEnd, callback_data: `m|end|${answer.threadId}` }]
            : []),
        ]),
      );
      for (const fact of answer.learned) {
        await send(
          chatId,
          `${copy.mateLearned}: <b>${escapeHtml(fact.text)}</b>`,
          keyboard([{ text: copy.mateForget, callback_data: `m|drop|${fact.id}` }]),
        );
      }
    });

  const finish = (chatId: number, user: UserRecord, threadId: string) =>
    within(chatId, user, async () => {
      const copy = BOT_COPY[user.uiLang];
      await api.call('sendChatAction', { chat_id: chatId, action: 'typing' });
      const { summary, view, question, debate } = await mate.recap(user, threadId, user.uiLang);
      const part = (title: string, text: string) => `<b>${title}</b>\n${escapeHtml(text)}`;
      const parts = debate
        ? [
            [
              `<b>${copy.mateScore}: ${debate.total} / 100</b>`,
              `${copy.mateArgument}: ${debate.marks.argument}`,
              `${copy.mateProof}: ${debate.marks.proof}`,
              `${copy.mateAnswering}: ${debate.marks.answering}`,
              `${copy.mateManner}: ${debate.marks.manner}`,
            ].join('\n'),
            escapeHtml(summary),
            part(copy.mateBest, debate.best),
            part(copy.mateWeak, debate.weak),
            part(copy.mateStronger, debate.stronger),
          ]
        : [escapeHtml(summary), part(copy.mateView, view)];
      await send(
        chatId,
        [...parts, part(copy.mateThink, question)].join('\n\n'),
        keyboard(
          [{ text: copy.mateToEnglish, callback_data: `m|say|${threadId}` }],
          [{ text: copy.mateChange, callback_data: 'm|menu|' }],
        ),
      );
    });

  const factList = (facts: readonly MateFact[], uiLang: UiLang) => {
    const copy = BOT_COPY[uiLang];
    if (facts.length === 0) return { text: copy.mateFactsEmpty, buttons: keyboard() };
    const shown = facts.slice(0, FACTS_SHOWN);
    return {
      text: `${copy.mateFactsAsk}\n\n${shown.map((fact, i) => `<b>${i + 1}.</b> ${escapeHtml(fact.text)}`).join('\n')}`,
      buttons: keyboard(
        ...inRows(
          shown.map(({ id }, i): Button => ({ text: String(i + 1), callback_data: `m|cut|${id}` })),
          5,
        ),
        [{ text: copy.mateForgetAll, callback_data: 'm|all' }],
      ),
    };
  };

  /** Everything the companion's buttons ask for. */
  const press = async (chatId: number, messageId: number, user: UserRecord, data: string) => {
    const copy = BOT_COPY[user.uiLang];
    const [, what, a = '', b = '', c = ''] = data.split('|');
    const lineOf = async () => {
      const thread = await store.getChatThread(user.id, a);
      return thread?.kind === 'mate' ? thread : null; // deleted in the app meanwhile
    };
    switch (what) {
      case 'menu': {
        const { text, buttons } = await menu(user, a || undefined);
        await send(chatId, text, buttons);
        return;
      }
      case 'who': {
        const { text, buttons } = await menu(user, a);
        await edit(chatId, messageId, text, buttons);
        return;
      }
      case 'free':
        return begin(chatId, user, { person: a, mode: 'free' });
      case 'list': {
        const { text, buttons } = topicList(user, a, topicModeOf(b), Number(c) || 0);
        await send(chatId, text, buttons);
        return;
      }
      case 'own':
        options.expectTopic(chatId, { person: a, mode: topicModeOf(b) });
        await send(chatId, copy.mateOwnAsk);
        return;
      case 'pick': {
        const mode = topicModeOf(b);
        const found = TOPICS[mode].at(Number(c));
        if (!found) return;
        const topic = inScript(found, user.uiLang);
        if (mode === 'debate') await askSide(chatId, user, a, c, topic);
        else await begin(chatId, user, { person: a, mode, topic });
        return;
      }
      case 'side': {
        const found = b === 'own' ? undefined : ALL_DEBATES.at(Number(b));
        const topic = found ? inScript(found, user.uiLang) : ownTopics.get(chatId);
        if (!topic) {
          // The server has a new version since: the topic has to be written again
          options.expectTopic(chatId, { person: a, mode: 'debate' });
          await send(chatId, copy.mateOwnAsk);
          return;
        }
        const side: MateSide = c === 'against' ? 'against' : 'for';
        return begin(chatId, user, { person: a, mode: 'debate', side, topic });
      }
      case 'en': {
        const said = (await lineOf())?.turnsJson.find((turn) => turn.id === b)?.heardText;
        if (said) await options.sayInEnglish(chatId, user, said.slice(0, 400));
        return;
      }
      case 'end':
        if (await lineOf()) await finish(chatId, user, a);
        return;
      case 'say': {
        const thread = await lineOf();
        if (thread) await options.talkInEnglish(chatId, user, thread.customContext || thread.title);
        return;
      }
      case 'facts': {
        const { text, buttons } = factList(await store.listMateFacts(user.id), user.uiLang);
        await send(chatId, text, buttons);
        return;
      }
      case 'drop':
        await store.deleteMateFacts(user.id, [a]);
        await edit(chatId, messageId, copy.mateForgotten);
        return;
      case 'cut': {
        await store.deleteMateFacts(user.id, [a]);
        const { text, buttons } = factList(await store.listMateFacts(user.id), user.uiLang);
        await edit(chatId, messageId, text, buttons);
        return;
      }
      case 'all': {
        if (a !== 'yes') {
          const yes = { text: copy.mateForgetSure, callback_data: 'm|all|yes' };
          await send(chatId, copy.mateForgetAsk, keyboard([yes]));
          return;
        }
        await store.deleteMateFacts(user.id);
        await edit(chatId, messageId, copy.mateForgotten);
      }
    }
  };

  const showMenu = async (chatId: number, user: UserRecord) => {
    const { text, buttons } = await menu(user);
    await send(chatId, text, buttons);
  };

  return { showMenu, press, current, converse, takeTopic };
}

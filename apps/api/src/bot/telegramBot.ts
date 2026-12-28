import { transcodeToOggInRam } from '../audio/ramTranscoder.js';
import { PARTNERS, partnerOf } from '../domain/partners.js';
import { voiceOfPartner } from '../domain/voices.js';
import { UZBEK_L1_RULES, type UiLang } from '../domain/phonetics.js';
import { computeSm2ReviewUpdate, isVocabWordDueToday } from '../domain/vocabEngine.js';
import type { LiveVoiceAnalysis } from '../integrations/liveVoiceCoach.js';
import { NoSpeechError } from '../integrations/sttRouter.js';
import { explainCorrection } from '../integrations/talkPartner.js';
import type { RouteKit } from '../routes/routeKit.js';
import { createAnonymousSessionUuid, runWithPiiVault } from '../security/piiFilter.js';
import { ensureDailyWords } from '../services/dailyWords.js';
import { readInvitation } from '../services/groups.js';
import { joinAccounts } from '../services/joinAccounts.js';
import { QuotaExceededError, type QuotaGuard } from '../services/quotaGuard.js';
import { fixMistake } from '../services/mistakeFix.js';
import { createHelp } from '../services/talkHelp.js';
import { openTalk } from '../services/talkOpening.js';
import { createTalk, type TalkEvent, type TurnRequest } from '../services/talkTurn.js';
import type { TelegramDoors } from '../services/telegramDoors.js';
import { inThreadOrder } from '../services/talkThread.js';
import type { TiloraStore, UserRecord, UserVocabWordRecord } from '../store/tiloraStore.js';
import { BOT_COPY, inferLang, type BotCopy } from './botCopy.js';
import { escapeHtml, keyboard, type Button } from './botParts.js';
import { createMateBot, type MateWish } from './mateBot.js';
import { chooseReminderHour } from './reminders.js';
import type { TelegramApi } from './telegramApi.js';

interface TelegramPerson {
  id: number;
  first_name?: string;
  language_code?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    chat: { id: number; type: string };
    from?: TelegramPerson;
    text?: string;
    voice?: { file_id: string; duration: number; mime_type?: string; file_size?: number };
  };
  callback_query?: {
    id: string;
    from: TelegramPerson;
    message?: { chat: { id: number }; message_id: number };
    data?: string;
  };
}

export interface BotReplyAction {
  method: 'sendMessage' | 'answerCallbackQuery';
  payload: Record<string, unknown>;
}

const appButton = (copy: BotCopy, url?: string): Button[] =>
  url?.startsWith('https://') ? [{ text: copy.openApp, web_app: { url } }] : [];

function mainKeyboard(lang: UiLang, tmaUrl?: string) {
  const copy = BOT_COPY[lang];
  return keyboard(
    appButton(copy, tmaUrl),
    [
      { text: copy.newTalkBtn, callback_data: 'talk:new' },
      { text: copy.partnerBtn, callback_data: 'partner:ask' },
    ],
    [{ text: copy.mateBtn, callback_data: 'm|menu|' }],
    [
      { text: copy.quizBtn, callback_data: 'quiz:next' },
      { text: copy.remindBtn, callback_data: 'remind:ask' },
    ],
    [
      { text: copy.limitBtn, callback_data: 'cmd:limit' },
      { text: copy.soundsBtn, callback_data: 'cmd:sounds' },
    ],
    [
      { text: 'O‘zbekcha', callback_data: 'lang:uz_latn' },
      { text: 'Ўзбекча', callback_data: 'lang:uz_cyrl' },
      { text: 'Русский', callback_data: 'lang:ru' },
      { text: 'English', callback_data: 'lang:en' },
    ],
  );
}

export interface BotCommandDeps {
  store: TiloraStore;
  quotaGuard: QuotaGuard;
  tmaWebUrl?: string;
  allowDevPro?: boolean;
  doors?: TelegramDoors;
}

const learnerOf = (store: TiloraStore, from: TelegramPerson): Promise<UserRecord> =>
  store.upsertTelegramUser({
    telegramId: BigInt(from.id),
    uiLang: inferLang(from.language_code),
    displayName: from.first_name,
  });

/** What a command or button of the start menu asks for, by either of its names. */
const COMMANDS: Record<string, 'start' | 'limit' | 'sounds' | 'waitlist' | 'devpro'> = {
  '/start': 'start',
  '/help': 'start',
  '/limit': 'limit',
  '/quota': 'limit',
  'cmd:limit': 'limit',
  'cmd:quota': 'limit',
  '/sounds': 'sounds',
  '/rules': 'sounds',
  'cmd:sounds': 'sounds',
  'cmd:rules': 'sounds',
  '/waitlist': 'waitlist',
  'cmd:waitlist': 'waitlist',
  '/devpro': 'devpro',
};

/**
 * Answers commands and the start menu. They need no AI, so they are answered at once. Returns an
 * empty list for everything else: talks, the quiz and reminders belong to `createBot`.
 */
export async function handleTelegramUpdate(
  update: TelegramUpdate,
  deps: BotCommandDeps,
): Promise<BotReplyAction[]> {
  const { store } = deps;
  const query = update.callback_query;
  const message = update.message;
  const from = query?.from ?? message?.from;
  const chatId = query ? (query.message?.chat.id ?? query.from.id) : message?.chat.id;
  const asked = (query ? query.data : message?.text)?.trim() ?? '';
  if (!from || chatId === undefined || !asked) return [];

  const acknowledged: BotReplyAction[] = query
    ? [{ method: 'answerCallbackQuery', payload: { callback_query_id: query.id } }]
    : [];
  const say = (text: string, reply_markup?: object): BotReplyAction[] => [
    ...acknowledged,
    {
      method: 'sendMessage',
      payload: { chat_id: chatId, text, ...(reply_markup ? { reply_markup } : {}) },
    },
  ];

  if (query && asked.startsWith('lang:')) {
    const lang = asked.slice(5) as UiLang;
    if (!BOT_COPY[lang]) return acknowledged;
    // Saved on the account, so later bot replies and the Mini App use it too
    await store.updateUserProfile((await learnerOf(store, from)).id, { uiLang: lang });
    const copy = BOT_COPY[lang];
    return say(`${copy.langUpdated}\n\n${copy.welcome}`, mainKeyboard(lang, deps.tmaWebUrl));
  }

  // A link of a teacher: "/start join_ABC234". Nobody is added before they have agreed.
  const invited = /^\/start(?:@\w+)?\s+join_(\w{4,12})$/.exec(query ? '' : asked)?.[1];
  const agreed = query && asked.startsWith('join|') ? asked.slice(5) : null;
  if (invited || agreed) {
    const user = await learnerOf(store, from);
    const copy = BOT_COPY[user.uiLang];
    const invitation = await readInvitation(store, user.id, invited ?? agreed ?? '');
    if (!invitation.ok) return say(copy.inviteGone);
    const { group, teacherName } = invitation;
    if (invited) {
      return say(
        copy.invite(teacherName, group.name),
        keyboard([{ text: copy.joinBtn, callback_data: `join|${group.code}` }]),
      );
    }
    await store.addMember(group.id, user.id);
    return say(copy.joined(group.name), keyboard(appButton(copy, deps.tmaWebUrl)));
  }

  // Begun on the site or in the app, agreed to here: "/start login_…", "/start link_…"
  const knock = /^\/start(?:@\w+)?\s+(?:login|link)_([\w-]{8,40})$/.exec(query ? '' : asked)?.[1];
  const picked = query ? /^door\|([\w-]{8,40})\|(\d{1,3})$/.exec(asked) : null;
  const code = knock ?? picked?.[1];
  if (deps.doors && code) {
    const { doors } = deps;
    const user = await learnerOf(store, from);
    const copy = BOT_COPY[user.uiLang];
    const door = doors.at(code);
    const owner = door?.kind === 'link' ? await store.getUserById(door.userId) : null;
    if (!door || (door.kind === 'link' && !owner)) return say(copy.doorGone);
    if (!picked) {
      return say(
        owner ? copy.doorLink(owner.displayName) : copy.doorLogin,
        keyboard(
          door.choices.map((n) => ({ text: String(n), callback_data: `door|${code}|${n}` })),
          [{ text: copy.doorNo, callback_data: `door|${code}|0` }],
        ),
      );
    }
    const number = Number(picked[2]);
    if (number !== door.number) {
      doors.close(code);
      return say(number === 0 ? copy.doorClosed : copy.doorWrong);
    }
    if (!owner) {
      doors.openFor(code, user.id);
      return say(copy.doorOpen);
    }
    // Two accounts with a password are two people's, or were made on purpose: they are not made one
    if (user.id !== owner.id && (user.hasPassword || owner.telegramId !== null)) {
      doors.close(code);
      return say(copy.doorTaken);
    }
    const joined = user.id === owner.id ? owner : await joinAccounts(store, user, owner);
    if (!joined) return say(copy.doorGone);
    doors.openFor(code, joined.id);
    return say(
      BOT_COPY[joined.uiLang].doorJoined,
      keyboard(appButton(BOT_COPY[joined.uiLang], deps.tmaWebUrl)),
    );
  }

  // "/start@tiloraAi_bot ref" is the command "/start"
  const command = COMMANDS[query ? asked : asked.split(/[\s@]/)[0].toLowerCase()];
  if (!command) return [];
  const user = await learnerOf(store, from);
  const copy = BOT_COPY[user.uiLang];
  const limit = async (isPro: boolean) => {
    const quota = await deps.quotaGuard.getQuotaState(user.id, isPro);
    return copy.limit(
      quota.accentTestsRemaining,
      quota.voiceSecRemaining,
      isPro,
      quota.mateTurnsRemaining,
    );
  };
  switch (command) {
    case 'start':
      return say(copy.welcome, mainKeyboard(user.uiLang, deps.tmaWebUrl));
    case 'limit':
      return say(await limit(user.isPro));
    case 'sounds':
      return say(
        [
          copy.soundsHeader,
          ...UZBEK_L1_RULES.map((rule) => `${rule.id}. ${rule.title[user.uiLang]}`),
        ].join('\n'),
        keyboard(appButton(copy, deps.tmaWebUrl)),
      );
    case 'waitlist':
      return say(copy.waitlist(await store.getWaitlistCount()));
    case 'devpro':
      if (!deps.allowDevPro) return say(copy.welcome, mainKeyboard(user.uiLang, deps.tmaWebUrl));
      await store.setUserPro?.(user.id, true);
      return say(await limit(true));
  }
}

/** Longest voice message that is taken as one turn. */
const MAX_VOICE_SEC = 120;
/** After this long a question that was not asked is forgotten, and a message is an answer again. */
const HELP_MS = 5 * 60 * 1000;
/** After this long a message begins a new talk instead of going on with the last one. */
const SAME_TALK_MS = 6 * 60 * 60 * 1000;
const REMINDER_HOURS = [8, 13, 19, 21];
const QUIZ_CHOICES = 4;
/** Opens the Uzbek companion. */
const MATE_COMMANDS = new Set(['/suhbatdosh', '/suhbat', '/mate']);

/**
 * The correction that follows an answer: a mistake first, then a sound, then a better way to say it.
 * The answer to a mistake is hidden until it is tapped: who finds it alone remembers it.
 */
export function describeAnalysis(
  analysis: LiveVoiceAnalysis,
  said: string,
  copy: BotCopy,
): { text: string; hasMistake: boolean } {
  const lines: string[] = [];
  const mistake = analysis.mistakes[0];
  if (mistake) {
    lines.push(
      [copy.lookAgain(escapeHtml(mistake.said)), mistake.hint && escapeHtml(mistake.hint)]
        .filter(Boolean)
        .join('\n'),
      `${copy.answer}: <tg-spoiler>${escapeHtml(mistake.correct)}</tg-spoiler>`,
    );
  }
  const heardVoice = analysis.intelligibility_pct !== null;
  const slip = heardVoice ? analysis.pinpoint_fixes[0] : undefined;
  if (slip) {
    lines.push(
      `<b>${escapeHtml(slip.word)}</b> (${escapeHtml(slip.wrong_part)})\n${escapeHtml(slip.how_to_fix_uz)}`,
    );
  }
  const better = analysis.better_native_variant;
  if (!mistake && better && better !== said) {
    lines.push(`${copy.better}: <b>${escapeHtml(better)}</b>`);
  }
  if (lines.length === 0) lines.push(copy.allGood);
  if (heardVoice) lines.push(copy.clear(Math.round(analysis.intelligibility_pct ?? 0)));
  return { text: lines.join('\n\n'), hasMistake: mistake !== undefined };
}

interface Aside {
  since: number;
  /** The turn whose mistake is put right; without one it is "how do I say…?". */
  fix?: { threadId: string; turnId: string };
  /** The message is a topic for the Uzbek companion. */
  topic?: MateWish;
}
type SpeakOptions = { caption?: string; speed?: number } & Record<string, unknown>;

export interface TiloraBot {
  /** Answers one update. Resolves when everything about it has been sent. */
  handle(update: TelegramUpdate): Promise<void>;
}

/** The part of the bot that talks: voice messages, texts, the word quiz and reminders. */
export function createBot(options: {
  kit: RouteKit;
  api: TelegramApi;
  tmaWebUrl?: string;
  allowDevPro?: boolean;
  toVoice?: (audio: Buffer) => Promise<Buffer>;
  random?: () => number;
  /** What was begun on the site or in the app and waits for an answer here. */
  doors?: TelegramDoors;
}): TiloraBot {
  const { kit, api } = options;
  const { store } = kit;
  const talk = createTalk(kit);
  const help = createHelp(kit);
  /** Chats whose next message is no answer: a question, or a mistake put right; and since when. */
  const aside = new Map<number, Aside>();
  const toVoice = options.toVoice ?? transcodeToOggInRam;
  const random = options.random ?? Math.random;

  const send = (chatId: number, text: string, more: Record<string, unknown> = {}) =>
    api.call('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', ...more });

  const speak = async (
    chatId: number,
    user: UserRecord,
    text: string,
    partnerId: string,
    /** `caption` when more is written than said; `speed` when it is said slowly. */
    { caption = escapeHtml(text), speed, ...more }: SpeakOptions = {},
  ) => {
    try {
      const { audioBuffer } = await kit.speakTo(user.id, {
        text,
        targetAccent: user.targetAccent,
        speaker: voiceOfPartner(partnerOf(partnerId), user.voices),
        speed,
      });
      const status = await api.sendVoice(chatId, await toVoice(audioBuffer), {
        caption: caption.slice(0, 1000),
        parse_mode: 'HTML',
        ...more,
      });
      if (status < 400) return;
    } catch (err) {
      console.warn('[TelegramBot] Ovoz tayyorlanmadi:', err instanceof Error ? err.message : err);
    }
    await send(chatId, caption, more); // the words matter more than the voice
  };

  /** Under every line of the partner: "I did not understand" and "how do I say…?". */
  const helpButtons = (copy: BotCopy, threadId: string, turnId: string): Button[] => [
    { text: copy.simplerBtn, callback_data: `simple|${threadId}|${turnId}` },
    { text: copy.howBtn, callback_data: 'how:ask' },
  ];

  /** Begins a new talk: the partner says the first line. */
  const beginTalk = async (chatId: number, user: UserRecord, partner = '', context = '') => {
    await api.call('sendChatAction', { chat_id: chatId, action: 'record_voice' });
    aside.delete(chatId);
    const { text, thread, turnId } = await openTalk(kit, user, {
      partner,
      context,
      targetAccent: user.targetAccent,
      uiLang: user.uiLang,
    });
    const copy = BOT_COPY[user.uiLang];
    await speak(chatId, user, text, thread.partner, {
      reply_markup: keyboard(helpButtons(copy, thread.id, turnId), [
        { text: copy.partnerBtn, callback_data: 'partner:ask' },
      ]),
    });
  };

  /** The line in easier words, slowly; what it means is there for those who tap on it. */
  const saySimpler = async (chatId: number, user: UserRecord, data: string) => {
    const [, threadId, turnId] = data.split('|');
    const thread = await store.getChatThread(user.id, threadId);
    if (!thread?.turnsJson.some((turn) => turn.id === turnId)) return; // deleted, or a later line
    const { text, meaning, words } = await help.simpler(user, {
      threadId,
      turnId,
      targetAccent: user.targetAccent,
      uiLang: user.uiLang,
    });
    const hard = words.map((it) => `<b>${escapeHtml(it.english)}</b>: ${escapeHtml(it.meaning)}`);
    await speak(chatId, user, text, thread.partner, {
      speed: 0.75,
      caption: [escapeHtml(text), ...hard, `<tg-spoiler>${escapeHtml(meaning)}</tg-spoiler>`].join(
        '\n\n',
      ),
    });
  };

  const expect = (chatId: number, fix?: Aside['fix'], topic?: MateWish) => {
    aside.set(chatId, { since: Date.now(), fix, topic });
    if (aside.size > 5_000) aside.delete(aside.keys().next().value!);
  };
  const takeAside = (chatId: number): Aside | null => {
    const found = aside.get(chatId);
    aside.delete(chatId);
    return found && Date.now() - found.since < HELP_MS ? found : null;
  };
  const askHow = async (chatId: number, user: UserRecord) => {
    expect(chatId);
    await send(chatId, BOT_COPY[user.uiLang].howAsk);
  };

  /** The learner's own correction of a mistake, judged. */
  const answerFix = async (
    chatId: number,
    user: UserRecord,
    fix: NonNullable<Aside['fix']>,
    attempt: { audio: Buffer | null; mimeType?: string; text: string },
  ) => {
    const copy = BOT_COPY[user.uiLang];
    const thread = await store.getChatThread(user.id, fix.threadId);
    const mistake = thread?.turnsJson.find((turn) => turn.id === fix.turnId)?.mistakes?.[0];
    if (!mistake) return; // the talk was deleted
    const { by, hint, heard } = await fixMistake(kit, user, {
      ...fix,
      ...attempt,
      mimeType: attempt.mimeType ?? 'audio/ogg',
      giveUp: false,
      targetAccent: user.targetAccent,
      uiLang: user.uiLang,
    });
    if (!by) expect(chatId, fix); // the next message is another try
    const right = `<b>${escapeHtml(mistake.correct)}</b>`;
    await send(
      chatId,
      [
        attempt.audio && `${copy.heard}: <i>${escapeHtml(heard)}</i>`,
        by === 'self'
          ? `${copy.fixRight}: ${right}`
          : by === 'shown'
            ? `${copy.answer}: ${right}\n${escapeHtml(mistake.why)}`
            : `${copy.fixAgain} ${escapeHtml(hint)}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    );
  };

  /** Answers "how do I say…?": two ways, and the learner says one of them. */
  const answerHow = async (
    chatId: number,
    user: UserRecord,
    question: { audio: Buffer | null; mimeType?: string; text: string },
  ) => {
    const copy = BOT_COPY[user.uiLang];
    const [[last], isInUzbek] = await Promise.all([
      store.listChatThreads(user.id, 'live_coach', 1),
      mate.current(user),
    ]);
    try {
      const { heard, phrases, note } = await help.howToSay(user, {
        ...question,
        mimeType: question.mimeType ?? 'audio/ogg',
        threadId: last?.id ?? '',
        targetAccent: user.targetAccent,
        uiLang: user.uiLang,
      });
      const caption = [
        question.audio && `${copy.heard}: <i>${escapeHtml(heard)}</i>`,
        phrases.map((phrase) => `<b>${escapeHtml(phrase.english)}</b>`).join('\n'),
        note && escapeHtml(note),
        !isInUzbek && copy.howNow, // the companion is not waiting for English
      ]
        .filter(Boolean)
        .join('\n\n');
      // Heard first, since the learner is to say it next
      await speak(chatId, user, phrases[0].english, last?.partner || user.partner, { caption });
    } catch (err) {
      const code = (err as { publicCode?: string }).publicCode;
      if (code !== 'WRITE_INSTEAD' && code !== 'NOT_UNDERSTOOD') throw err;
      expect(chatId); // the next message is another try
      await send(chatId, code === 'WRITE_INSTEAD' ? copy.howWrite : copy.howAgain);
    }
  };

  const mate = createMateBot({
    kit,
    api,
    toVoice,
    appUrl: options.tmaWebUrl?.replace(/\/+$/, ''),
    expectTopic: (chatId, wish) => expect(chatId, undefined, wish),
    sayInEnglish: (chatId, user, text) => answerHow(chatId, user, { audio: null, text }),
    talkInEnglish: (chatId, user, topic) => beginTalk(chatId, user, '', `daily_life: ${topic}`),
  });

  const choosePartner = async (chatId: number, user: UserRecord, choice: string) => {
    if (PARTNERS.some((partner) => partner.id === choice)) return beginTalk(chatId, user, choice);
    const copy = BOT_COPY[user.uiLang];
    const lines = PARTNERS.map(({ name, about }) => `<b>${name}</b>: ${about[user.uiLang]}`);
    return send(chatId, `${copy.partnerAsk}\n\n${lines.join('\n')}`, {
      reply_markup: keyboard(
        PARTNERS.map(({ id, name }) => ({ text: name, callback_data: `partner:${id}` })),
      ),
    });
  };

  const converse = async (
    chatId: number,
    user: UserRecord,
    input: Pick<TurnRequest, 'audio' | 'textInput' | 'claimedSec'> & { mimeType?: string },
  ) => {
    const copy = BOT_COPY[user.uiLang];
    const [last] = await store.listChatThreads(user.id, 'live_coach', 1);
    const goesOn = last && Date.now() - Date.parse(last.updatedAt) < SAME_TALK_MS;
    const prepared = await talk.prepare(user, {
      audio: input.audio,
      mimeType: input.mimeType ?? 'audio/ogg',
      textInput: input.textInput,
      claimedSec: input.claimedSec,
      expectedText: '',
      threadId: goesOn ? last.id : '',
      partner: '',
      context: '',
      repairTarget: '',
      history: [],
      targetAccent: user.targetAccent,
      uiLang: user.uiLang,
      optInDataset: false,
      skipTts: true,
    });

    let heard = input.textInput;
    let threadId = '';
    let sending: Promise<unknown> = Promise.resolve();
    const tell = (event: TalkEvent) => {
      if (event.type === 'heard') heard = event.text;
      if (event.type === 'reply') {
        threadId = event.thread.id;
        sending = sending.then(() =>
          speak(chatId, user, event.text, event.thread.partner, {
            reply_markup: keyboard(helpButtons(copy, event.thread.id, event.turnId)),
          }),
        );
      }
      if (event.type === 'analysis' && event.analysis) {
        const { text, hasMistake } = describeAnalysis(event.analysis, heard, copy);
        const quote = input.audio ? `${copy.heard}: <i>${escapeHtml(heard)}</i>\n\n` : '';
        const praise = event.practisedRule ? `${copy.practised(event.practisedRule)}\n\n` : '';
        const why = [
          { text: copy.fixMine, callback_data: `fix|${threadId}|${event.turnId}` },
          { text: copy.why, callback_data: `why|${threadId}|${event.turnId}` },
        ];
        sending = sending.then(() =>
          send(
            chatId,
            `${quote}${praise}${text}`,
            hasMistake ? { reply_markup: keyboard(why) } : {},
          ),
        );
      }
    };
    await talk.run(prepared, tell);
    await sending;
  };

  const explain = async (chatId: number, user: UserRecord, data: string) => {
    const [, threadId, turnId] = data.split('|');
    const turn = (await store.getChatThread(user.id, threadId))?.turnsJson.find(
      (t) => t.id === turnId,
    );
    const mistake = turn?.mistakes?.[0];
    if (!mistake) return;
    await kit.quotaGuard.consume(user.id, user.isPro, 'textTurnsUsed');
    const { answer, examples } = await explainCorrection({
      said: mistake.said,
      better: mistake.correct,
      question: '',
      cefrLevel: user.cefrLevel,
      uiLang: user.uiLang,
      sessionUuid: createAnonymousSessionUuid(),
      generate: kit.generate,
    });
    const shown = examples.map(
      (ex) => `<b>${escapeHtml(ex.english)}</b>\n${escapeHtml(ex.meaning)}`,
    );
    await send(chatId, [escapeHtml(answer), ...shown].join('\n\n'));
  };

  const shuffle = <T>(list: T[]): T[] => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  /** Asks for the meaning of the next word that is due. */
  const askWord = async (chatId: number, user: UserRecord) => {
    const copy = BOT_COPY[user.uiLang];
    await ensureDailyWords(kit, user).catch(() => false); // the words there are will do
    const words = (await store.listVocabWords(user.id)).filter((w) => w.meaningLocalized.trim());
    if (words.length < QUIZ_CHOICES) return send(chatId, copy.quizEmpty);
    const [word] = shuffle(words.filter((w) => isVocabWordDueToday(w)));
    if (!word) return send(chatId, copy.quizDone);
    const others = new Map<string, UserVocabWordRecord>();
    for (const other of shuffle(words)) {
      if (other.meaningLocalized !== word.meaningLocalized)
        others.set(other.meaningLocalized, other);
    }
    const choices = shuffle([word, ...[...others.values()].slice(0, QUIZ_CHOICES - 1)]);
    return send(
      chatId,
      `<b>${escapeHtml(word.word)}</b>  ${escapeHtml(word.ipa)}\n${copy.quizAsk}`,
      {
        reply_markup: keyboard(
          ...choices.map((choice): Button[] => [
            {
              text: choice.meaningLocalized.slice(0, 60),
              callback_data: `q|${word.id}|${choice.id}`,
            },
          ]),
        ),
      },
    );
  };

  const answerWord = async (chatId: number, messageId: number, user: UserRecord, data: string) => {
    const copy = BOT_COPY[user.uiLang];
    const [, wordId, chosenId] = data.split('|');
    const word = await store.getVocabWordById(user.id, wordId);
    if (!word) return;
    const isRight = wordId === chosenId;
    // A second tap on the same question must not count twice
    if (isVocabWordDueToday(word)) {
      const next = computeSm2ReviewUpdate(word, isRight ? 'good' : 'hard');
      await store.upsertVocabWord({
        userId: user.id,
        assignedDate: word.assignedDate,
        word: word.word,
        meaningLocalized: word.meaningLocalized,
        status: next.status,
        easeFactor: next.easeFactor,
        intervalDays: next.intervalDays,
        lastUsedAt: next.lastUsedAt,
      });
    }
    const chosen = isRight ? null : await store.getVocabWordById(user.id, chosenId);
    const verdict = isRight ? copy.quizRight : copy.quizWrong(chosen?.meaningLocalized ?? '');
    await api.call('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      parse_mode: 'HTML',
      text: `<b>${escapeHtml(word.word)}</b> — ${escapeHtml(word.meaningLocalized)}\n${escapeHtml(verdict)}`,
      reply_markup: keyboard([{ text: copy.quizNext, callback_data: 'quiz:next' }]),
    });
  };

  const setReminder = async (chatId: number, user: UserRecord, choice: string) => {
    const copy = BOT_COPY[user.uiLang];
    if (choice === 'ask') {
      const hours = REMINDER_HOURS.map((hour) => ({
        text: `${String(hour).padStart(2, '0')}:00`,
        callback_data: `remind:${hour}`,
      }));
      const off = user.reminderHour !== null && [
        { text: copy.remindStop, callback_data: 'remind:off' },
      ];
      return send(chatId, copy.remindAsk, { reply_markup: keyboard(hours, off) });
    }
    const hour = REMINDER_HOURS.find((item) => String(item) === choice) ?? null;
    if (hour === null) {
      await store.updateUserProfile(user.id, { reminderHour: null });
      return send(chatId, copy.remindOff);
    }
    await chooseReminderHour(store, user.id, hour);
    return send(chatId, copy.remindSet(hour));
  };

  const answer = async (update: TelegramUpdate) => {
    const query = update.callback_query;
    const message = update.message;
    const from = query?.from ?? message?.from;
    const chatId = query ? (query.message?.chat.id ?? query.from.id) : message?.chat.id;
    if (!from || chatId === undefined) return;
    if (message && message.chat.type !== 'private') return; // never answers into a group

    const found = await learnerOf(store, from);
    const user = (await kit.loadUser(found.id)) ?? found;
    const copy = BOT_COPY[user.uiLang];
    try {
      if (query) {
        await api.call('answerCallbackQuery', { callback_query_id: query.id });
        const data = query.data ?? '';
        if (data === 'quiz:next') await askWord(chatId, user);
        else if (data.startsWith('q|') && query.message) {
          await answerWord(chatId, query.message.message_id, user, data);
        } else if (data.startsWith('remind:')) await setReminder(chatId, user, data.slice(7));
        else if (data.startsWith('why|')) await explain(chatId, user, data);
        else if (data === 'talk:new') await beginTalk(chatId, user);
        else if (data === 'how:ask') await askHow(chatId, user);
        else if (data.startsWith('fix|')) {
          const [, threadId, turnId] = data.split('|');
          expect(chatId, { threadId, turnId });
          await send(chatId, copy.fixAsk);
        } else if (data.startsWith('simple|')) await saySimpler(chatId, user, data);
        else if (data.startsWith('m|')) {
          aside.delete(chatId);
          await mate.press(chatId, query.message?.message_id ?? 0, user, data);
        } else if (data.startsWith('partner:')) await choosePartner(chatId, user, data.slice(8));
        return;
      }
      if (message?.voice) {
        if (message.voice.duration > MAX_VOICE_SEC) {
          await send(chatId, copy.tooLong);
          return;
        }
        const instead = takeAside(chatId);
        if (instead?.topic) {
          expect(chatId, undefined, instead.topic);
          await send(chatId, copy.mateOwnAsk); // it has to be written
          return;
        }
        await api.call('sendChatAction', {
          chat_id: chatId,
          action: instead ? 'typing' : 'record_voice',
        });
        const audio = await api.download(message.voice.file_id);
        if (instead) {
          const spoken = { audio, mimeType: message.voice.mime_type, text: '' };
          if (instead.fix) await answerFix(chatId, user, instead.fix, spoken);
          else await answerHow(chatId, user, spoken);
          return;
        }
        const inUzbek = await mate.current(user);
        if (inUzbek) {
          const spoken = { audio, mimeType: message.voice.mime_type, text: '' };
          await mate.converse(chatId, user, inUzbek, spoken);
          return;
        }
        await converse(chatId, user, {
          audio,
          mimeType: message.voice.mime_type,
          textInput: '',
          claimedSec: message.voice.duration,
        });
        return;
      }
      const text = message?.text?.trim() ?? '';
      const command = text.split(/[\s@]/)[0].toLowerCase();
      if (command === '/talk' || command === '/new') await beginTalk(chatId, user);
      else if (command === '/partner') await choosePartner(chatId, user, '');
      else if (MATE_COMMANDS.has(command)) {
        aside.delete(chatId);
        await mate.showMenu(chatId, user);
      } else if (command === '/how') {
        // "/how ertaga kela olmayman" asks at once
        const question = text.replace(/^\S+\s*/, '').slice(0, 400);
        aside.delete(chatId);
        if (question) await answerHow(chatId, user, { audio: null, text: question });
        else await askHow(chatId, user);
      } else if (command === '/quiz') await askWord(chatId, user);
      else if (command === '/remind') await setReminder(chatId, user, 'ask');
      else if (text && !text.startsWith('/')) {
        await api.call('sendChatAction', { chat_id: chatId, action: 'typing' });
        const instead = takeAside(chatId);
        if (instead?.topic) {
          await mate.takeTopic(chatId, user, instead.topic, text);
          return;
        }
        if (instead) {
          const written = { audio: null, text: text.slice(0, 400) };
          if (instead.fix) await answerFix(chatId, user, instead.fix, written);
          else await answerHow(chatId, user, written);
          return;
        }
        const inUzbek = await mate.current(user);
        if (inUzbek) {
          await mate.converse(chatId, user, inUzbek, { audio: null, text: text.slice(0, 1500) });
          return;
        }
        await converse(chatId, user, {
          audio: null,
          textInput: text.slice(0, 1000),
          claimedSec: 0,
        });
      } else {
        await send(chatId, copy.welcome, {
          reply_markup: mainKeyboard(user.uiLang, options.tmaWebUrl),
        });
      }
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        await send(chatId, copy.limitReached, {
          reply_markup: keyboard(
            [{ text: copy.quizBtn, callback_data: 'quiz:next' }],
            appButton(copy, options.tmaWebUrl),
          ),
        });
      } else if (err instanceof NoSpeechError) {
        await send(chatId, copy.noSpeech);
      } else {
        console.error('[TelegramBot]', err instanceof Error ? err.message : err);
        await send(chatId, copy.busy);
      }
    }
  };

  /** Updates already taken: Telegram repeats those it got no answer for. */
  const taken = new Set<number>();
  return {
    handle: async (update) => {
      if (taken.has(update.update_id)) return;
      taken.add(update.update_id);
      if (taken.size > 2000) taken.delete(taken.values().next().value!);

      const quick = await handleTelegramUpdate(update, {
        store,
        quotaGuard: kit.quotaGuard,
        tmaWebUrl: options.tmaWebUrl,
        allowDevPro: options.allowDevPro,
        doors: options.doors,
      });
      if (quick.length > 0) {
        for (const action of quick) await api.call(action.method, action.payload);
        return;
      }
      // One chat, one thing after another; different chats side by side
      const chat = update.message?.chat.id ?? update.callback_query?.from.id ?? 0;
      await inThreadOrder(`telegram:${chat}`, () => runWithPiiVault(() => answer(update)));
    },
  };
}

/** Fills the command menu of the bot in every language. */
export async function publishCommands(api: TelegramApi): Promise<void> {
  const list = (lang: UiLang) =>
    Object.entries(BOT_COPY[lang].commands).map(([command, description]) => ({
      command,
      description,
    }));
  await api.call('setMyCommands', { commands: list('uz_latn') });
  await api.call('setMyCommands', { commands: list('ru'), language_code: 'ru' });
  await api.call('setMyCommands', { commands: list('en'), language_code: 'en' });
}

/** Asks Telegram for updates until `signal` aborts. Used where no public address for a webhook exists. */
export async function startTelegramPolling(params: {
  botToken: string;
  botUsername: string;
  bot: TiloraBot;
  signal: AbortSignal;
}): Promise<void> {
  if (!params.botToken.trim()) return;
  const base = `https://api.telegram.org/bot${params.botToken}`;
  try {
    await fetch(`${base}/deleteWebhook?drop_pending_updates=false`, { signal: params.signal });
  } catch {
    // Non-fatal startup webhook clear
  }

  let offset = 0;
  console.log(`[@${params.botUsername}] Long-polling faollashdi (Telegramda /start yuboring).`);
  while (!params.signal.aborted) {
    try {
      const res = await fetch(`${base}/getUpdates?timeout=25&offset=${offset}`, {
        signal: params.signal,
      });
      if (res.status === 409) {
        console.warn('[TelegramBot] 409 Conflict — boshqa polling/webhook faol, 5s kutilmoqda...');
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }
      const data = (await res.json()) as { ok: boolean; result?: TelegramUpdate[] };
      for (const update of data.result ?? []) {
        offset = update.update_id + 1;
        // Not awaited: a long talk in one chat must not hold up the others
        void params.bot
          .handle(update)
          .catch((err: unknown) =>
            console.error('[TelegramBot]', err instanceof Error ? err.message : err),
          );
      }
    } catch (err) {
      if (params.signal.aborted) break;
      console.error('[TelegramBot] Polling error:', err instanceof Error ? err.message : err);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

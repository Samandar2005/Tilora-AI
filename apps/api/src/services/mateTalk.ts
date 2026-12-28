import { weekdayOf, whenIs } from '../domain/learnerEvents.js';
import {
  chooseFacts,
  ALL_DEBATES,
  ALL_OPINIONS,
  DEBATE_TOPICS,
  FIRST_PEOPLE,
  inScript,
  isOver,
  MATE_PEOPLE,
  mixed,
  matePersonOf,
  OPINION_TOPICS,
  presetOf,
  questionOfTheDay,
  readPreset,
  type MateFact,
  type MateMode,
  type MateRecap,
  type MateSide,
} from '../domain/mate.js';
import type { UiLang } from '../domain/phonetics.js';
import { toCyrillic } from '../domain/uzbekScript.js';
import {
  beginAsMate,
  lookBack,
  replyAsMate,
  type MateLine,
  type Meeting,
  type MateReply,
  type MateSetting,
} from '../integrations/mateTalker.js';
import { NoSpeechError } from '../integrations/sttRouter.js';
import { httpError, type RouteKit } from '../routes/routeKit.js';
import {
  createAnonymousSessionUuid,
  removePiiTokens,
  sanitizeTextForFreeAi,
} from '../security/piiFilter.js';
import type { ChatThreadRecord, UserRecord } from '../store/tiloraStore.js';
import { getTashkentDateKey, type DailyQuotaState } from './quotaGuard.js';
import { partOfDay } from './talkOpening.js';
import { inThreadOrder, newTurn } from './talkThread.js';

/** Spoken for longer, a line counts as several. */
const SECONDS_A_TURN = 20;
/** Lines the companion sees word for word; what the learner said before them comes in short. */
const RECENT_LINES = 16;
const MAX_EARLIER = 25;
const SHORT = 110;
/** What is kept of one talk. */
export const MAX_LINES = 400;
const FACTS_FOR_AI = 40;

/** What a new talk is to be. A talk that is kept has all this with it. */
export interface MateRequest {
  person: string;
  mode: MateMode;
  side: MateSide;
  topic: string;
  uiLang: UiLang;
  /** Nothing of the talk is kept, neither its lines nor what is said in them. */
  isPrivate: boolean;
  /** No subject is closed. */
  isOpen: boolean;
  /** Said in Telegram: the next message there goes on with this talk. */
  via?: 'bot';
}

export interface MateTurnRequest extends MateRequest {
  threadId: string;
  audio: Buffer | null;
  mimeType: string;
  /** What was said, when it was written down while the clip was on its way. */
  early?: string | null;
  text: string;
  /** The lines of a private talk, which only the learner's own device knows. */
  history: readonly MateLine[];
}

const shorten = (text: string) =>
  text.length > SHORT ? `${text.slice(0, SHORT).trimEnd()}…` : text;

/** Without names and contacts, and still a sentence. */
function cleaned(text: string): string {
  const rest = removePiiTokens(sanitizeTextForFreeAi(text).sanitizedText);
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

export const titleOf = (topic: string, firstWords: string) =>
  shorten(topic || firstWords || 'Suhbat').slice(0, 118);

/** When nobody can begin for the companion. */
function preparedLine(request: MateRequest): MateReply {
  const { topic, uiLang, side } = request;
  const [latn, cyrl] =
    request.mode === 'debate'
      ? [
          `Mavzumiz: “${topic}”. Siz bu fikrga ${side === 'for' ? 'tarafdorsiz, men qarshiman' : 'qarshisiz, men tarafdorman'}. Birinchi dalilni sizdan eshitay!`,
          `Мавзумиз: “${topic}”. Сиз бу фикрга ${side === 'for' ? 'тарафдорсиз, мен қаршиман' : 'қаршисиз, мен тарафдорман'}. Биринчи далилни сиздан эшитай!`,
        ]
      : topic
        ? [
            `Keling, shu haqda gaplashamiz: ${topic} Siz nima deb o‘ylaysiz?`,
            `Келинг, шу ҳақда гаплашамиз: ${topic} Сиз нима деб ўйлайсиз?`,
          ]
        : [
            'Assalomu alaykum! Bugun kuningiz qanday o‘tyapti?',
            'Ассалому алайкум! Бугун кунингиз қандай ўтяпти?',
          ];
  return { reply: inScript({ latn, cyrl }, uiLang), tone: 'cheerful', ideas: [], remember: [] };
}

const isAnswered = (thread: ChatThreadRecord) => thread.turnsJson.some((turn) => turn.heardText);

/** Talks in Uzbek: about anything, about a question, or as a debate. */
export function createMate(kit: RouteKit) {
  const { store, quotaGuard } = kit;

  const settingOf = async (
    user: UserRecord,
    request: Pick<MateRequest, 'person' | 'mode' | 'side' | 'topic' | 'uiLang' | 'isOpen'>,
    now: Date,
  ): Promise<{ setting: MateSetting; facts: MateFact[] }> => {
    const today = getTashkentDateKey(now);
    const [all, profile] = await Promise.all([
      store.listMateFacts(user.id),
      store.getLearnerMemoryProfile(user.id),
    ]);
    const facts = all.filter((fact) => !isOver(fact, today)).slice(0, FACTS_FOR_AI);
    return {
      facts,
      setting: {
        person: matePersonOf(request.person),
        mode: request.mode,
        side: request.side,
        topic: request.topic,
        uiLang: request.uiLang,
        isOpen: request.isOpen,
        today: `${today}, ${weekdayOf(today)}`,
        facts: facts.map(({ text, date }) => ({ text, when: date && whenIs(date, today) })),
        alsoKnown: (profile?.knownFacts ?? []).slice(0, 5),
      },
    };
  };

  /** Keeps what was learned. Returns only what is new, for the learner to see at once. */
  const remember = async (
    userId: string,
    seen: readonly MateFact[],
    found: MateReply['remember'],
    now: Date,
    most?: number,
  ): Promise<MateFact[]> => {
    if (found.length === 0) return [];
    const { add, drop } = chooseFacts(
      await store.listMateFacts(userId), // it may have grown meanwhile
      found.map(({ text, date, replaces }) => ({
        text: cleaned(text),
        date,
        replaces: replaces.flatMap((n) => seen[n - 1]?.id ?? []),
      })),
      getTashkentDateKey(now),
      most,
    );
    if (drop.length > 0) await store.deleteMateFacts(userId, drop);
    return store.addMateFacts(userId, add);
  };

  /** What two people know of each other when a talk begins, and talks that nobody has answered. */
  const meet = async (
    user: UserRecord,
    request: Parameters<typeof settingOf>[1],
    now: Date,
  ): Promise<{ meeting: Meeting; facts: MateFact[]; unanswered: ChatThreadRecord[] }> => {
    const [{ setting, facts }, threads] = await Promise.all([
      settingOf(user, request, now),
      store.listChatThreads(user.id, 'mate', 12),
    ]);
    const answered = threads.filter(isAnswered);
    const last = answered.at(0);
    return {
      facts,
      unanswered: threads.filter((thread) => !isAnswered(thread)),
      meeting: {
        setting,
        haveMet: answered.some((thread) => thread.partner === setting.person.id),
        partOfDay: partOfDay(now),
        lastTime: last
          ? {
              when: whenIs(getTashkentDateKey(new Date(last.updatedAt)), getTashkentDateKey(now)),
              topic: last.customContext,
              lines: last.turnsJson
                .map((turn) => turn.heardText)
                .filter(Boolean)
                .slice(-4)
                .map(shorten),
            }
          : null,
      },
    };
  };

  /** Begins a talk; the companion says the first line. */
  const open = async (user: UserRecord, request: MateRequest, now = new Date()) => {
    const quota = await quotaGuard.consume(user.id, user.isPro, 'mateTurnsUsed');
    const { meeting, unanswered } = await meet(user, request, now);
    const { setting } = meeting;
    const answer = await kit
      .refundOnFailure(user.id, { quota, metric: 'mateTurnsUsed', amount: 1 }, () =>
        beginAsMate({
          ...meeting,
          sessionUuid: createAnonymousSessionUuid(),
          generate: kit.generate,
        }),
      )
      .catch((err: unknown) => {
        console.warn(
          '[Mate] Suhbatni AI boshlay olmadi:',
          err instanceof Error ? err.message : err,
        );
        return preparedLine(request);
      });

    let threadId = '';
    if (!request.isPrivate) {
      const thread = await store.upsertChatThread({
        userId: user.id,
        kind: 'mate',
        title: titleOf(request.topic, ''),
        contextPreset: presetOf(request.mode, request.side),
        customContext: request.topic,
        partner: setting.person.id,
        turnsJson: [newTurn('', answer.reply, request.via ? { via: request.via } : {})],
        historyJson: [{ role: 'ai', text: answer.reply }],
      });
      threadId = thread.id;
      // Talks nobody answered are not worth a place in the list
      for (const { id } of unanswered) {
        await inThreadOrder(id, async () => {
          const old = await store.getChatThread(user.id, id);
          if (old && !isAnswered(old)) await store.deleteChatThread(user.id, id);
        });
      }
    }
    return {
      threadId,
      reply: answer.reply,
      tone: answer.tone,
      ideas: answer.ideas,
      quota: await quotaGuard.getQuotaState(user.id, user.isPro),
    };
  };

  /** One line of the learner and the answer to it. Wipes the clip. */
  const turn = async (user: UserRecord, asked: MateTurnRequest, now = new Date()) => {
    const { audio } = asked;
    try {
      const thread = asked.threadId ? await store.getChatThread(user.id, asked.threadId) : null;
      if (asked.threadId && thread?.kind !== 'mate') {
        throw httpError(404, 'Suhbat topilmadi.', 'THREAD_NOT_FOUND');
      }
      const request: MateRequest = thread
        ? {
            ...readPreset(thread.contextPreset),
            person: thread.partner,
            topic: thread.customContext,
            uiLang: asked.uiLang,
            isPrivate: false,
            isOpen: asked.isOpen,
            via: asked.via,
          }
        : asked;
      const seconds = audio ? await kit.measureTurnAudio(audio, asked.mimeType, 1) : 0;
      const amount = Math.max(1, Math.ceil(seconds / SECONDS_A_TURN));
      const quota: DailyQuotaState = await quotaGuard.consume(
        user.id,
        user.isPro,
        'mateTurnsUsed',
        amount,
      );
      const sessionUuid = createAnonymousSessionUuid();
      const { setting, facts } = await settingOf(user, request, now);
      const lines = thread ? thread.historyJson : asked.history;
      const recent = lines.slice(-RECENT_LINES);

      const { heard, answer } = await kit.refundOnFailure(
        user.id,
        { quota, metric: 'mateTurnsUsed', amount },
        async () => {
          let said = asked.text;
          if (audio) {
            const listen = async () => {
              const { transcript } = await kit
                .transcribe({
                  audioBuffer: audio,
                  mimeType: asked.mimeType,
                  language: 'uz',
                  sessionUuid,
                })
                .catch((err: unknown) => {
                  if (err instanceof NoSpeechError) throw err;
                  throw httpError(503, 'Hozir ovozni tushuna olmadim.', 'WRITE_INSTEAD');
                });
              return transcript.trim();
            };
            said = asked.early || (await listen());
            if (!said) throw new NoSpeechError();
            if (request.uiLang === 'uz_cyrl') said = toCyrillic(said);
          }
          return {
            heard: said,
            answer: await replyAsMate({
              setting,
              history: recent,
              earlier: lines
                .slice(0, -RECENT_LINES)
                .filter((line) => line.role === 'user')
                .slice(-MAX_EARLIER)
                .map((line) => shorten(line.text)),
              heard: said,
              isPrivate: request.isPrivate,
              sessionUuid,
              generate: kit.generate,
            }),
          };
        },
      );

      if (request.isPrivate) {
        return {
          threadId: '',
          turnId: '',
          linesCount: 0,
          person: setting.person.id,
          heard,
          reply: answer.reply,
          tone: answer.tone,
          ideas: answer.ideas,
          learned: [],
          quota,
        };
      }
      const said = newTurn(heard, answer.reply, {
        ...(audio ? {} : { typed: true }),
        ...(request.via ? { via: request.via } : {}),
      });
      const save = async () => {
        const before = thread && (await store.getChatThread(user.id, thread.id));
        const isNamed = before?.customContext || before?.turnsJson.some((it) => it.heardText);
        return store.upsertChatThread({
          id: before?.id,
          userId: user.id,
          kind: 'mate',
          title: isNamed ? undefined : titleOf(request.topic, heard),
          contextPreset: presetOf(request.mode, request.side),
          customContext: request.topic,
          partner: setting.person.id,
          turnsJson: [...(before?.turnsJson ?? []), said].slice(-MAX_LINES / 2),
          historyJson: [
            ...(before?.historyJson ?? []),
            { role: 'user' as const, text: heard },
            { role: 'ai' as const, text: answer.reply },
          ].slice(-MAX_LINES),
        });
      };
      const [saved, learned] = await Promise.all([
        thread ? inThreadOrder(thread.id, save) : save(),
        remember(user.id, facts, answer.remember, now),
      ]);
      return {
        threadId: saved.id,
        turnId: said.id,
        linesCount: saved.turnsJson.filter((item) => item.heardText).length,
        person: setting.person.id,
        heard,
        reply: answer.reply,
        tone: answer.tone,
        ideas: answer.ideas,
        learned,
        quota,
      };
    } finally {
      audio?.fill(0);
    }
  };

  /** Looks back on a talk. Written once, it stays until something new is said. */
  const recap = async (user: UserRecord, threadId: string, uiLang: UiLang): Promise<MateRecap> => {
    const thread = await store.getChatThread(user.id, threadId);
    if (thread?.kind !== 'mate') throw httpError(404, 'Suhbat topilmadi.', 'THREAD_NOT_FOUND');
    const linesCount = thread.turnsJson.filter((item) => item.heardText).length;
    if (thread.recap?.linesCount === linesCount) return thread.recap;
    if (linesCount < 2) throw httpError(422, 'Suhbat hali juda qisqa.', 'TALK_TOO_SHORT');
    const quota = await quotaGuard.consume(user.id, user.isPro, 'mateTurnsUsed');
    const written = await kit.refundOnFailure(
      user.id,
      { quota, metric: 'mateTurnsUsed', amount: 1 },
      () =>
        lookBack({
          setting: { ...readPreset(thread.contextPreset), topic: thread.customContext, uiLang },
          lines: thread.historyJson.slice(-60),
          sessionUuid: createAnonymousSessionUuid(),
          generate: kit.generate,
        }),
    );
    const result = { ...written, linesCount };
    await inThreadOrder(threadId, () =>
      store.upsertChatThread({ id: threadId, userId: user.id, recap: result }),
    );
    return result;
  };

  /** Everything the first page of the companion shows. */
  const home = async (
    user: UserRecord,
    uiLang: UiLang,
    /** Whether everybody and every subject is there, or what the mobile app knows. */
    isWhole = false,
    now = new Date(),
  ) => {
    const people = isWhole ? MATE_PEOPLE : FIRST_PEOPLE;
    const today = getTashkentDateKey(now);
    const [threads, facts, quota] = await Promise.all([
      store.listChatThreads(user.id, 'mate', 30),
      store.listMateFacts(user.id),
      quotaGuard.getQuotaState(user.id, user.isPro),
    ]);
    return {
      person: (people.find(({ id }) => id === threads.at(0)?.partner) ?? people[0]).id,
      people: people.map(({ id, name, voice, thing, about, isYoung = false }) => ({
        id,
        isYoung,
        voice,
        thing,
        name: inScript(name, uiLang),
        about: about[uiLang],
      })),
      question: inScript(questionOfTheDay(today), uiLang),
      opinions: (isWhole ? mixed(ALL_OPINIONS) : OPINION_TOPICS).map((topic) =>
        inScript(topic, uiLang),
      ),
      debates: (isWhole ? mixed(ALL_DEBATES) : DEBATE_TOPICS).map((topic) =>
        inScript(topic, uiLang),
      ),
      facts: facts.filter((fact) => !isOver(fact, today)),
      threads: threads
        .filter((thread) => thread.turnsJson.some((item) => item.heardText))
        .map((thread) => ({
          id: thread.id,
          title: thread.title,
          ...readPreset(thread.contextPreset),
          person: matePersonOf(thread.partner).id,
          lastLine: shorten(thread.historyJson.at(-1)?.text ?? ''),
          updatedAt: thread.updatedAt,
        })),
      quota,
    };
  };

  /** A saved talk, to be read and gone on with. */
  const read = async (user: UserRecord, threadId: string) => {
    const thread = await store.getChatThread(user.id, threadId);
    if (thread?.kind !== 'mate') throw httpError(404, 'Suhbat topilmadi.', 'THREAD_NOT_FOUND');
    return {
      id: thread.id,
      title: thread.title,
      topic: thread.customContext,
      ...readPreset(thread.contextPreset),
      person: matePersonOf(thread.partner).id,
      lines: thread.historyJson,
      updatedAt: thread.updatedAt,
    };
  };

  return { home, read, open, turn, recap, settingOf, meet, remember };
}

import {
  describeEvents,
  eventToAskAbout,
  questionAbout,
  whenIs,
  type LearnerEvent,
} from '../domain/learnerEvents.js';
import { plainWords } from '../domain/mistakes.js';
import { partnerOf, type Partner, type Starter } from '../domain/partners.js';
import type { AccentTarget, UiLang } from '../domain/phonetics.js';
import { asIdeas, beginAsPartner, type PartnerReply } from '../integrations/talkPartner.js';
import type { RouteKit } from '../routes/routeKit.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import type {
  ChatThreadRecord,
  TiloraStore,
  UserMemoryProfileRecord,
  UserRecord,
} from '../store/tiloraStore.js';
import { getTashkentDateKey, QuotaExceededError, type DailyQuotaState } from './quotaGuard.js';
import { saveOpening, splitContext } from './talkThread.js';

/** Whether a line has been said before. The AI seldom keeps a prepared one word for word. */
function wasUsed(line: string, usedOpenings: readonly string[]): boolean {
  const words = plainWords(line).split(' ');
  return usedOpenings.some((used) => {
    const said = new Set(plainWords(used).split(' '));
    return words.filter((word) => said.has(word)).length >= words.length * 0.6;
  });
}

/** What the learner said last time, enough to go on from. */
const LAST_LINES = 5;

/** What a partner is told about the learner in every kind of talk. */
export const memoryForTalk = (memory: UserMemoryProfileRecord | null, now = new Date()) =>
  memory && {
    personaSummary: memory.personaSummary,
    knownFacts: memory.knownFacts,
    weaknesses: memory.weaknesses,
    coachDirective: memory.coachDirective,
    agenda: describeEvents(memory.events, getTashkentDateKey(now)),
  };

/** The partner a learner asks for, or the one they had last. A new choice is kept. */
export async function choosePartner(
  store: TiloraStore,
  user: UserRecord,
  asked: string,
): Promise<Partner> {
  const partner = partnerOf(asked || user.partner);
  if (asked && partner.id !== user.partner) {
    await store.updateUserProfile(user.id, { partner: partner.id });
  }
  return partner;
}

/** Notes that an event has been asked about, so that it is not asked in every talk. */
export async function markAsked(
  store: TiloraStore,
  userId: string,
  event: LearnerEvent,
  now = new Date(),
): Promise<void> {
  const memory = await store.getLearnerMemoryProfile(userId); // it may have changed meanwhile
  if (!memory) return;
  await store.upsertLearnerMemoryProfile({
    ...memory,
    events: memory.events.map((item) =>
      item.what === event.what && item.date === event.date
        ? { ...item, askedOn: getTashkentDateKey(now) }
        : item,
    ),
  });
}

export const partOfDay = (now: Date): string => {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit' }).format(now),
  );
  return hour >= 4 && hour < 12 ? 'morning' : hour >= 12 && hour < 18 ? 'afternoon' : 'evening';
};

/** For topics the learner has picked, when no AI can begin the talk. */
const TOPIC_STARTERS: Record<string, Starter> = {
  introduction: {
    tell: 'I always like the first talk with somebody best.',
    ask: 'Where do you live, and what do you do there?',
    ideas: ['I live in Tashkent and I am a student.', 'I work in an office in Samarkand.'],
  },
  work_it: {
    tell: 'I like hearing about other people’s work: every job has its own secrets.',
    ask: 'What are you working on these days?',
    ideas: ['I am learning programming.', 'I am building a website for a client.'],
  },
  travel_visa: {
    tell: 'Packing is my least favourite part of any trip, and I always forget something.',
    ask: 'Where would you like to go next?',
    ideas: ['I would like to visit America.', 'I want to study abroad next year.'],
  },
  dispatch: {
    tell: 'A good dispatcher can save a driver’s whole week.',
    ask: 'What do you find hardest about talking to drivers or brokers?',
    ideas: ['They speak very fast.', 'I find it hard to agree on the price.'],
  },
  ielts_dtm: {
    tell: 'Speaking tests are strange: you talk about your life to a person with a clock.',
    ask: 'Tell me, do you prefer to study in the morning or in the evening?',
    ideas: ['I prefer the morning.', 'In the evening, because it is quiet.'],
  },
};
const OWN_TOPIC_STARTER: Starter = {
  tell: 'You have something on your mind today, and I would like to hear about it.',
  ask: 'How did it begin?',
  ideas: ['It began last week.', 'Let me tell you about it.'],
};

export interface Opening {
  turnId: string;
  text: string;
  ideas: PartnerReply['ideas'];
  thread: ChatThreadRecord;
  quota: DailyQuotaState;
}

/**
 * Begins a new talk with the partner's first line, which is saved like any other. It costs one AI
 * call, so it is counted with the other small helps of the AI and not with the learner's own
 * messages, which show that they have practised. Without an AI, or with nothing left for today, the
 * partner begins with a prepared line: a learner who taps "start" always gets an answer.
 */
export async function openTalk(
  kit: RouteKit,
  user: UserRecord,
  request: { partner: string; context: string; targetAccent: AccentTarget; uiLang: UiLang },
  options: { now?: Date; random?: () => number } = {},
): Promise<Opening> {
  const { store, quotaGuard } = kit;
  const { now = new Date(), random = Math.random } = options;
  const today = getTashkentDateKey(now);
  const context = request.context || 'daily_life';
  const { preset, own } = splitContext(context);
  const [partner, threads, { memory }] = await Promise.all([
    choosePartner(store, user, request.partner),
    store.listChatThreads(user.id, 'live_coach', 12),
    kit.loadPersonalization(user.id),
  ]);

  const answered = threads.filter((thread) => thread.turnsJson.some((turn) => turn.heardText));
  const haveMet = answered.some((thread) => partnerOf(thread.partner).id === partner.id);
  const usedOpenings = threads
    .filter((thread) => partnerOf(thread.partner).id === partner.id)
    .flatMap(({ turnsJson: [first] }) => (first && !first.heardText ? [first.aiReply] : []))
    .slice(0, 4);
  const last = answered.at(0);

  // Somebody who picked a topic wants to talk about that one
  const isOpenTalk = preset === 'daily_life' && !own;
  const event = isOpenTalk ? eventToAskAbout(memory?.events ?? [], today) : null;
  const question = event && questionAbout(event, today);
  const fresh = partner.starters.filter((it) => !wasUsed(it.tell, usedOpenings));
  const choices = fresh.length > 0 ? fresh : partner.starters;
  const starter = isOpenTalk
    ? choices[Math.floor(random() * choices.length)]
    : own
      ? OWN_TOPIC_STARTER
      : (TOPIC_STARTERS[preset] ?? partner.starters[0]);
  const beginWith = event
    ? `Begin with what matters to the learner most now, their ${event.what} (${whenIs(event.date, today)}): ${event.date < today ? 'ask how it went' : 'ask how they feel about it or wish them luck'}.`
    : isOpenTalk
      ? `Begin with a small thing from your own life, for example: "${starter.tell}"`
      : 'Begin with something of your own that belongs to the topic: what you think of it, or what happened to you.';

  const prepared = (): PartnerReply => ({
    reply: [
      `${haveMet ? 'Hi again!' : `Hi! I’m ${partner.name}.`}`,
      question ? question.text : `${starter.tell} ${starter.ask}`,
    ].join(' '),
    ideas: asIdeas((question ?? starter).ideas, user.cefrLevel, request.uiLang),
    provider: 'prepared',
  });

  const ask = async (): Promise<PartnerReply> => {
    const quota = await quotaGuard.consume(user.id, user.isPro, 'vocabAiUsed');
    return kit.refundOnFailure(user.id, { quota, metric: 'vocabAiUsed', amount: 1 }, () =>
      beginAsPartner({
        partner,
        context,
        haveMet,
        partOfDay: partOfDay(now),
        beginWith,
        lastTime: last
          ? {
              when: whenIs(getTashkentDateKey(new Date(last.updatedAt)), today),
              lines: last.turnsJson
                .map((turn) => (turn.intendedEnglish || turn.heardText).slice(0, 160))
                .filter(Boolean)
                .slice(-LAST_LINES),
            }
          : null,
        usedOpenings,
        cefrLevel: user.cefrLevel,
        targetAccent: request.targetAccent,
        uiLang: request.uiLang,
        memory: memoryForTalk(memory, now),
        sessionUuid: createAnonymousSessionUuid(),
        generate: kit.generate,
      }),
    );
  };
  const answer = await ask().then(
    // Asked for something else, it now and then says the same again
    (reply) => (wasUsed(reply.reply, usedOpenings) ? prepared() : reply),
    (err: unknown) => {
      if (!(err instanceof QuotaExceededError)) {
        console.warn('[Talk] Suhbatni AI boshlay olmadi:', err instanceof Error ? err.message : err);
      }
      return prepared();
    },
  );

  if (event) await markAsked(store, user.id, event, now);
  const { thread, turnId } = await saveOpening(store, {
    userId: user.id,
    partner: partner.id,
    context,
    targetAccent: request.targetAccent,
    answer,
    // Talks the learner never answered are not worth a place in the list
    unanswered: threads.filter((it) => !answered.includes(it)).map((it) => it.id),
  });
  return {
    turnId,
    text: answer.reply,
    ideas: answer.ideas,
    thread,
    quota: await quotaGuard.getQuotaState(user.id, user.isPro),
  };
}

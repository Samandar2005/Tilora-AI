import { randomUUID } from 'node:crypto';
import type { AccentTarget } from '../domain/phonetics.js';
import type { LiveVoiceAnalysis } from '../integrations/liveVoiceCoach.js';
import type { Exchange } from '../domain/liveExchanges.js';
import type { PartnerReply } from '../integrations/talkPartner.js';
import type { ChatThreadRecord, ChatTurnRecord, TiloraStore } from '../store/tiloraStore.js';

const MAX_TURNS = 40;
const MAX_LINES = 20;

const queues = new Map<string, Promise<unknown>>();

/**
 * Changes to one conversation, one after another. A partner answers before the analysis of the same
 * turn is ready, so the next turn may be saved while the last one is still being completed.
 */
export function inThreadOrder<T>(threadId: string, work: () => Promise<T>): Promise<T> {
  const before = queues.get(threadId) ?? Promise.resolve();
  const now = before.then(work, work);
  queues.set(threadId, now);
  const clear = () => {
    if (queues.get(threadId) === now) queues.delete(threadId);
  };
  now.then(clear, clear);
  return now;
}

/** Changes one turn of a talk, whatever else is being saved to it at the moment. */
export const changeTurn = (
  store: TiloraStore,
  userId: string,
  threadId: string,
  turnId: string,
  change: (turn: ChatTurnRecord) => void,
): Promise<void> =>
  inThreadOrder(threadId, async () => {
    const thread = await store.getChatThread(userId, threadId);
    const turn = thread?.turnsJson.find((item) => item.id === turnId);
    if (!thread || !turn) return; // deleted meanwhile
    change(turn);
    await store.upsertChatThread({ id: thread.id, userId, turnsJson: thread.turnsJson });
  });

const TOPIC_NAMES: Record<string, string> = {
  daily_life: 'Kundalik hayot',
  introduction: 'Tanishish',
  work_it: 'Ish & IT',
  travel_visa: 'Sayohat / Viza',
  dispatch: 'US Dispatch',
  ielts_dtm: 'IELTS / DTM',
};

/** "work_it: my new job". The mobile app sends a topic of one's own without a preset. */
export function splitContext(context: string): { preset: string; own: string } {
  const [preset, ...own] = context.split(':');
  if (!/^\s*[a-z_]*\s*$/.test(preset)) return { preset: 'daily_life', own: context.trim() };
  return { preset: (preset || 'daily_life').trim(), own: own.join(':').trim() };
}

function titleOf(context: string, firstWords: string): string {
  const { preset, own } = splitContext(context);
  const topic = own || TOPIC_NAMES[preset] || 'English Suhbat';
  const start = firstWords.trim().slice(0, 38);
  return start ? `${topic}: ${start}` : topic;
}

export const newTurn = (
  heard: string,
  reply: string,
  more: Partial<ChatTurnRecord> = {},
): ChatTurnRecord => ({
  id: `turn_${randomUUID().slice(0, 10)}`,
  createdAt: new Date().toISOString(),
  heardText: heard,
  intendedEnglish: heard,
  betterVariant: '',
  upgradeReasonUz: '',
  aiReply: reply,
  turnStatus: 'continue_chat',
  retryTarget: '',
  intelligibilityPct: null,
  cefr: '',
  ...more,
});

const linesOf = (exchanges: readonly Exchange[]) =>
  exchanges.flatMap(({ id, heard, said }) => [
    ...(heard ? [{ id, role: 'user' as const, text: heard }] : []),
    ...(said ? [{ id: undefined, role: 'ai' as const, text: said }] : []),
  ]);

const historyOf = (lines: ReturnType<typeof linesOf>) =>
  lines.map(({ role, text }) => ({ role, text }));

const averageClarity = (turns: readonly ChatTurnRecord[]): number => {
  const ratings = turns.flatMap((turn) => (turn.typed ? [] : (turn.intelligibilityPct ?? [])));
  if (ratings.length === 0) return 0;
  return Math.round((ratings.reduce((sum, pct) => sum + pct, 0) / ratings.length) * 10) / 10;
};

/**
 * Saves a finished live talk as one conversation, which can be summed up and continued in writing.
 * A scene is saved the way the scenes page does it: every line on its own. What the learner said
 * has the id of its exchange.
 */
export async function saveExchanges(
  store: TiloraStore,
  params: {
    userId: string;
    targetAccent: AccentTarget;
    exchanges: readonly Exchange[];
    /** A free talk has a topic, a role-play a scene. */
    context?: string;
    partner?: string;
    scene?: { slug: string; mode: string; title: string };
    goalsDone?: string[];
  },
): Promise<ChatThreadRecord> {
  const { scene, exchanges } = params;
  const first = exchanges.find((item) => item.heard)?.heard ?? '';
  const common = { userId: params.userId, targetAccent: params.targetAccent };
  if (scene) {
    const lines = linesOf(exchanges).slice(-30);
    return store.upsertChatThread({
      ...common,
      kind: 'roleplay',
      title: `${scene.mode}: ${scene.title}`.slice(0, 120),
      contextPreset: scene.slug,
      customContext: scene.mode,
      historyJson: historyOf(lines),
      turnsJson: lines.map(({ id, role, text }, i) =>
        newTurn(role === 'user' ? text : '', role === 'ai' ? text : '', {
          ...(id ? { id } : {}),
          ...(i === lines.length - 1 && params.goalsDone?.length
            ? { goalsDone: params.goalsDone }
            : {}),
        }),
      ),
    });
  }
  const { preset, own } = splitContext(params.context ?? '');
  return store.upsertChatThread({
    ...common,
    kind: 'live_coach',
    title: titleOf(params.context ?? '', first),
    contextPreset: preset,
    customContext: own,
    partner: params.partner,
    turnsJson: exchanges
      .map(({ id, heard, said }) => newTurn(heard, said, { id, live: true }))
      .slice(-MAX_TURNS),
    historyJson: historyOf(linesOf(exchanges)).slice(-MAX_LINES),
  });
}

/** Writes into a saved talk how some of its lines sounded. */
export const rateTurns = (
  store: TiloraStore,
  params: {
    userId: string;
    threadId: string;
    ratings: ReadonlyArray<{
      turnId: string;
      clarityPct: number;
      words: NonNullable<ChatTurnRecord['words']>;
      fixes: NonNullable<ChatTurnRecord['pinpointFixes']>;
    }>;
  },
): Promise<void> =>
  inThreadOrder(params.threadId, async () => {
    const thread = await store.getChatThread(params.userId, params.threadId);
    if (!thread) return; // deleted meanwhile
    for (const { turnId, clarityPct, words, fixes } of params.ratings) {
      const turn = thread.turnsJson.find((item) => item.id === turnId);
      if (turn)
        Object.assign(turn, { intelligibilityPct: clarityPct, words, pinpointFixes: fixes });
    }
    await store.upsertChatThread({
      id: thread.id,
      userId: params.userId,
      turnsJson: thread.turnsJson,
      avgIntelligibility: averageClarity(thread.turnsJson),
    });
  });

/** Saves the first line of a new talk, before the learner has said anything. */
export async function saveOpening(
  store: TiloraStore,
  params: {
    userId: string;
    partner: string;
    context: string;
    targetAccent: AccentTarget;
    answer: PartnerReply;
    /** Earlier openings nobody answered; the new one takes their place. */
    unanswered: readonly string[];
  },
): Promise<{ thread: ChatThreadRecord; turnId: string }> {
  const { userId, answer } = params;
  const { preset, own } = splitContext(params.context);
  const turn = newTurn('', answer.reply, { nextReplyIdeas: answer.ideas });
  const thread = await store.upsertChatThread({
    userId,
    kind: 'live_coach',
    title: titleOf(params.context, ''),
    contextPreset: preset,
    customContext: own,
    partner: params.partner,
    targetAccent: params.targetAccent,
    turnsJson: [turn],
    historyJson: [{ role: 'ai', text: answer.reply }],
  });
  for (const id of params.unanswered) {
    await inThreadOrder(id, async () => {
      const old = await store.getChatThread(userId, id);
      // It may have been answered on another device meanwhile
      if (old?.turnsJson.every((it) => !it.heardText)) await store.deleteChatThread(userId, id);
    });
  }
  return { thread, turnId: turn.id };
}

/** Saves what was said and what the partner answered; the analysis follows with `completeTurn`. */
export async function openTurn(
  store: TiloraStore,
  params: {
    userId: string;
    threadId?: string;
    context: string;
    partner: string;
    targetAccent: AccentTarget;
    heard: string;
    answer: PartnerReply;
    /** The rule the answer leads back to. */
    practises?: string;
    typed: boolean;
  },
): Promise<{ thread: ChatThreadRecord; turnId: string }> {
  const turn = newTurn(params.heard, params.answer.reply, {
    nextReplyIdeas: params.answer.ideas,
    ...(params.practises ? { practises: params.practises } : {}),
    ...(params.typed ? { typed: true } : {}),
  });
  const save = async () => {
    const existing = params.threadId
      ? await store.getChatThread(params.userId, params.threadId)
      : null;
    const { preset, own } = splitContext(params.context);
    // A talk the partner began gets its name from the learner's first words
    const isNamed = existing?.title && existing.turnsJson.some((it) => it.heardText);
    return store.upsertChatThread({
      id: existing?.id,
      userId: params.userId,
      kind: 'live_coach',
      title: isNamed ? existing.title : titleOf(params.context, params.heard),
      contextPreset: existing?.contextPreset ?? preset,
      customContext: existing?.customContext ?? own,
      partner: existing ? undefined : params.partner,
      targetAccent: params.targetAccent,
      turnsJson: [...(existing?.turnsJson ?? []), turn].slice(-MAX_TURNS),
      historyJson: [
        ...(existing?.historyJson ?? []),
        { role: 'user' as const, text: params.heard },
        { role: 'ai' as const, text: params.answer.reply },
      ].slice(-MAX_LINES),
    });
  };
  const thread = params.threadId ? await inThreadOrder(params.threadId, save) : await save();
  return { thread, turnId: turn.id };
}

/** Puts the analysis into a turn that has been answered already. */
export async function completeTurn(
  store: TiloraStore,
  params: {
    userId: string;
    threadId: string;
    turnId: string;
    analysis: LiveVoiceAnalysis;
    latencyMs: number;
  },
): Promise<ChatThreadRecord | null> {
  return inThreadOrder(params.threadId, async () => {
    const thread = await store.getChatThread(params.userId, params.threadId);
    const turn = thread?.turnsJson.find((item) => item.id === params.turnId);
    if (!thread || !turn) return null; // deleted meanwhile
    const a = params.analysis;
    Object.assign(turn, {
      intendedEnglish: a.intended_english || turn.intendedEnglish,
      betterVariant: a.better_native_variant,
      upgradeReasonUz: a.upgrade_reason_uz,
      alternativeVariants: a.alternative_variants,
      pinpointFixes: a.pinpoint_fixes,
      mistakes: a.mistakes,
      words: a.words,
      spokenFeedbackLocalized: a.spoken_feedback_localized,
      turnStatus: a.turn_status,
      retryTarget: a.retry_target,
      intelligibilityPct: a.intelligibility_pct === null ? null : Math.round(a.intelligibility_pct),
      cefr: a.estimated_cefr ?? '',
      latencyMs: params.latencyMs,
    } satisfies Partial<ChatTurnRecord>);
    const isLatest = thread.turnsJson.at(-1)?.id === turn.id;
    return store.upsertChatThread({
      id: thread.id,
      userId: params.userId,
      turnsJson: thread.turnsJson,
      // An older turn must not bring back a request to repeat something
      ...(isLatest
        ? { pendingRepair: a.turn_status === 'needs_repair' ? a.retry_target : '' }
        : {}),
      upgradesCount: thread.upgradesCount + (a.better_native_variant ? 1 : 0),
      repairsFixedCount:
        thread.repairsFixedCount + (a.turn_status === 'fixed_and_continue' ? 1 : 0),
      avgIntelligibility: averageClarity(thread.turnsJson),
      latestCefr: a.estimated_cefr ?? undefined,
    });
  });
}

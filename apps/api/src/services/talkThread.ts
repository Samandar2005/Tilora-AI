import { randomUUID } from 'node:crypto';
import type { AccentTarget } from '../domain/phonetics.js';
import type { LiveVoiceAnalysis } from '../integrations/liveVoiceCoach.js';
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

const TOPIC_NAMES: Record<string, string> = {
  daily_life: 'Kundalik hayot',
  introduction: 'Tanishish',
  work_it: 'Ish & IT',
  travel_visa: 'Sayohat / Viza',
  dispatch: 'US Dispatch',
  ielts_dtm: 'IELTS / DTM',
};

export function splitContext(context: string): { preset: string; own: string } {
  const [preset, ...own] = context.split(':');
  return { preset: (preset || 'daily_life').trim(), own: own.join(':').trim() };
}

function titleOf(context: string, firstWords: string): string {
  const { preset, own } = splitContext(context);
  const topic = own || TOPIC_NAMES[preset] || 'English Suhbat';
  const start = firstWords.trim().slice(0, 38);
  return start ? `${topic}: ${start}` : topic;
}

/** Saves what was said and what the partner answered; the analysis follows with `completeTurn`. */
export async function openTurn(
  store: TiloraStore,
  params: {
    userId: string;
    threadId?: string;
    context: string;
    targetAccent: AccentTarget;
    heard: string;
    answer: PartnerReply;
    typed: boolean;
  },
): Promise<{ thread: ChatThreadRecord; turnId: string }> {
  const turn: ChatTurnRecord = {
    id: `turn_${randomUUID().slice(0, 10)}`,
    createdAt: new Date().toISOString(),
    heardText: params.heard,
    intendedEnglish: params.heard,
    betterVariant: '',
    upgradeReasonUz: '',
    aiReply: params.answer.reply,
    nextReplyIdeas: params.answer.ideas,
    turnStatus: 'continue_chat',
    retryTarget: '',
    intelligibilityPct: null,
    cefr: '',
    ...(params.typed ? { typed: true } : {}),
  };
  const save = async () => {
    const existing = params.threadId
      ? await store.getChatThread(params.userId, params.threadId)
      : null;
    const { preset, own } = splitContext(params.context);
    return store.upsertChatThread({
      id: existing?.id,
      userId: params.userId,
      kind: 'live_coach',
      title: existing?.title || titleOf(params.context, params.heard),
      contextPreset: existing?.contextPreset ?? preset,
      customContext: existing?.customContext ?? own,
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
    const ratings = thread.turnsJson.flatMap((item) =>
      item.typed ? [] : (item.intelligibilityPct ?? []),
    );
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
      avgIntelligibility:
        ratings.length === 0
          ? 0
          : Math.round((ratings.reduce((sum, pct) => sum + pct, 0) / ratings.length) * 10) / 10,
      latestCefr: a.estimated_cefr ?? undefined,
    });
  });
}

import { randomUUID } from 'node:crypto';
import { signTiloraToken } from '../auth/telegramAuth.js';
import { env, type TiloraEnv } from '../config/env.js';
import {
  computeNextUserProgress,
  describeCefrProgress,
  resolveEffectiveDailyStreak,
  type CefrSample,
  type UserProgressSnapshot,
} from '../domain/cefrProgress.js';
import { partnerOf } from '../domain/partners.js';
import type { ChosenVoices } from '../domain/voices.js';
import type { AccentTarget } from '../domain/phonetics.js';
import type { DualVoiceTurnResult } from '../integrations/liveVoiceCoach.js';
import type { DailyQuotaState, QuotaGuard } from './quotaGuard.js';
import type {
  ChatThreadRecord,
  ChatTurnRecord,
  TiloraStore,
  UserRecord,
} from '../store/tiloraStore.js';

export const SEEDED_PRO_ACCOUNT = {
  username: 'samandar_pro',
  email: 'samandar@tilora.uz',
  displayName: 'Samandar (PRO)',
  cefrLevel: 'B1',
  cefrScore: 50,
} as const;

export interface PublicUserPayload {
  id: string;
  username: string | null;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  uiLang: UserRecord['uiLang'];
  targetAccent: AccentTarget;
  cefrLevel: string;
  cefrScore: number;
  learningGoal: string;
  currentStreak: number;
  lastActiveDate: string | null;
  practicedToday: boolean;
  totalXp: number;
  sessionsCount: number;
  avgIntelligibility: number;
  isPro: boolean;
  hasPassword: boolean;
  examDate: string | null;
  levelTestedAt: string | null;
  /** Opened in Telegram, so the bot can write to them. */
  hasTelegram: boolean;
  reminderHour: number | null;
  /** Who they talk to, until they choose somebody else. */
  partner: string;
  voices: ChosenVoices;
  progress: UserProgressSnapshot;
}

export function serializePublicUser(
  user: UserRecord,
  progressOverride?: UserProgressSnapshot,
  now: Date = new Date(),
): PublicUserPayload {
  const streakState = resolveEffectiveDailyStreak(
    user.currentStreak,
    user.lastActiveDate,
    now,
  );
  const progress =
    progressOverride ??
    describeCefrProgress({
      cefrScore: user.cefrScore,
      cefrLevel: user.cefrLevel,
      totalXp: user.totalXp,
      sessionsCount: user.sessionsCount,
      avgIntelligibility: user.avgIntelligibility,
      currentStreak: streakState.currentStreak,
      lastActiveDate: streakState.lastActiveDate,
      practicedToday: streakState.practicedToday,
    });

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    uiLang: user.uiLang,
    targetAccent: user.targetAccent,
    cefrLevel: progress.currentCefr,
    cefrScore: progress.cefrScore,
    learningGoal: user.learningGoal,
    currentStreak: progressOverride ? progressOverride.currentStreak : streakState.currentStreak,
    lastActiveDate: progressOverride ? progressOverride.lastActiveDate : streakState.lastActiveDate,
    practicedToday: progressOverride ? progressOverride.practicedToday : streakState.practicedToday,
    totalXp: user.totalXp,
    sessionsCount: user.sessionsCount,
    avgIntelligibility: Math.round(user.avgIntelligibility * 10) / 10,
    isPro: user.isPro,
    hasPassword: user.hasPassword,
    examDate: user.examDate,
    levelTestedAt: user.levelTestedAt,
    hasTelegram: user.telegramId !== null,
    reminderHour: user.reminderHour,
    partner: partnerOf(user.partner).id,
    voices: user.voices,
    progress,
  };
}

export async function buildAuthSessionResponse(
  quotaGuard: QuotaGuard,
  user: UserRecord,
): Promise<{
  token: string;
  user: PublicUserPayload;
  quota: DailyQuotaState;
}> {
  const quota = await quotaGuard.getQuotaState(user.id, user.isPro);
  const token = signTiloraToken(
    {
      sub: user.id,
      tgId: user.telegramId !== null ? user.telegramId.toString() : undefined,
      isPro: user.isPro,
      uiLang: user.uiLang,
      sv: user.sessionVersion,
    },
    env.JWT_SECRET,
    86_400 * 30, // 30-day persistent login session
  );

  return {
    token,
    user: serializePublicUser(user),
    quota,
  };
}

/**
 * Creates the PRO QA account for local development, using the developer's own `SEED_PRO_PASSWORD`.
 * Returns `null` (and creates nothing) in every other environment or when no password is set.
 */
export async function ensureDefaultProAccount(
  store: TiloraStore,
  config: Pick<TiloraEnv, 'APP_ENV' | 'SEED_PRO_PASSWORD'> = env,
): Promise<UserRecord | null> {
  if (config.APP_ENV !== 'development' || !config.SEED_PRO_PASSWORD.trim()) return null;

  return store.ensureSeededProAccount({
    username: SEEDED_PRO_ACCOUNT.username,
    email: SEEDED_PRO_ACCOUNT.email,
    displayName: SEEDED_PRO_ACCOUNT.displayName,
    password: config.SEED_PRO_PASSWORD,
    uiLang: 'uz_latn',
    cefrLevel: SEEDED_PRO_ACCOUNT.cefrLevel,
    cefrScore: SEEDED_PRO_ACCOUNT.cefrScore,
  });
}

export async function applyUserTurnProgression(
  store: TiloraStore,
  userId: string,
  turnSample: {
    estimatedCefr?: string;
    intelligibilityPct?: number;
    activeSpeechSec?: number;
    turnStatus?: 'needs_repair' | 'fixed_and_continue' | 'continue_chat';
    vocabBonusCount?: number;
    sample?: CefrSample;
    measuredScore?: number;
  },
  now: Date = new Date(),
): Promise<UserProgressSnapshot | null> {
  const user = await store.getUserById(userId);
  if (!user) return null;

  const next = computeNextUserProgress(
    {
      cefrScore: user.cefrScore,
      cefrLevel: user.cefrLevel,
      totalXp: user.totalXp,
      sessionsCount: user.sessionsCount,
      avgIntelligibility: user.avgIntelligibility,
      currentStreak: user.currentStreak,
      lastActiveDate: user.lastActiveDate,
    },
    turnSample,
    now,
  );

  await store.updateUserProfile(userId, {
    cefrLevel: next.currentCefr,
    cefrScore: next.cefrScore,
    currentStreak: next.currentStreak,
    lastActiveDate: next.lastActiveDate,
    totalXp: next.totalXp,
    sessionsCount: next.sessionsCount,
    avgIntelligibility: next.avgIntelligibility,
  });

  return next;
}

function buildThreadTitle(
  contextPreset: string,
  customContext: string,
  firstUtterance: string,
): string {
  const labelMap: Record<string, string> = {
    daily_life: 'Kundalik hayot',
    introduction: 'Tanishish',
    work_it: 'Ish & IT',
    travel_visa: 'Sayohat / Viza',
    dispatch: 'US Dispatch',
    ielts_dtm: 'IELTS / DTM',
  };
  const prefix = customContext.trim() || labelMap[contextPreset] || 'English Suhbat';
  const snippet = firstUtterance.trim().slice(0, 38);
  return snippet ? `${prefix}: ${snippet}` : prefix;
}

export async function appendLiveCoachTurnToThread(
  store: TiloraStore,
  params: {
    userId: string;
    threadId?: string;
    conversationContext: string;
    targetAccent: AccentTarget;
    analysis: DualVoiceTurnResult['analysis'];
    latencyMs: number;
    typed?: boolean;
  },
): Promise<ChatThreadRecord> {
  const existing = params.threadId
    ? await store.getChatThread(params.userId, params.threadId)
    : null;

  const [presetPart, ...customParts] = params.conversationContext.split(':');
  const contextPreset = (presetPart || 'daily_life').trim();
  const customContext = customParts.join(':').trim();

  const a = params.analysis;
  const userUtterance = a.intended_english || a.heard_transcript;

  const newTurn: ChatTurnRecord = {
    id: `turn_${randomUUID().slice(0, 10)}`,
    createdAt: new Date().toISOString(),
    heardText: a.heard_transcript,
    intendedEnglish: a.intended_english,
    betterVariant: a.better_native_variant,
    upgradeReasonUz: a.upgrade_reason_uz,
    alternativeVariants: a.alternative_variants,
    pinpointFixes: a.pinpoint_fixes,
    words: a.words,
    spokenFeedbackLocalized: a.spoken_feedback_localized,
    nativeDemoPhrase: a.native_demo_phrase,
    aiReply: a.ai_partner_reply,
    nextReplyIdeas: a.next_reply_ideas,
    turnStatus: a.turn_status,
    retryTarget: a.retry_target,
    intelligibilityPct: a.intelligibility_pct === null ? null : Math.round(a.intelligibility_pct),
    cefr: a.estimated_cefr ?? '',
    latencyMs: params.latencyMs,
    ...(params.typed ? { typed: true } : {}),
  };

  const turnsJson = [...(existing?.turnsJson ?? []), newTurn].slice(-40);
  const historyJson = [...(existing?.historyJson ?? [])];
  historyJson.push({ role: 'user', text: userUtterance });
  if (a.turn_status !== 'needs_repair' && a.ai_partner_reply) {
    historyJson.push({ role: 'ai', text: a.ai_partner_reply });
  }

  const nextPendingRepair =
    a.turn_status === 'needs_repair' && a.retry_target ? a.retry_target : '';
  const upgradesCount =
    (existing?.upgradesCount ?? 0) + (a.better_native_variant ? 1 : 0);
  const repairsFixedCount =
    (existing?.repairsFixedCount ?? 0) + (a.turn_status === 'fixed_and_continue' ? 1 : 0);

  const ratings = turnsJson.flatMap((item) => (item.typed ? [] : (item.intelligibilityPct ?? [])));
  const avgIntelligibility =
    ratings.reduce((sum, pct) => sum + pct, 0) / Math.max(1, ratings.length);

  return store.upsertChatThread({
    id: existing?.id,
    userId: params.userId,
    kind: 'live_coach',
    title:
      existing?.title ||
      buildThreadTitle(contextPreset, customContext, userUtterance || a.heard_transcript),
    contextPreset: existing?.contextPreset ?? contextPreset,
    customContext: existing?.customContext ?? customContext,
    targetAccent: params.targetAccent,
    pendingRepair: nextPendingRepair,
    upgradesCount,
    repairsFixedCount,
    avgIntelligibility: Math.round(avgIntelligibility * 10) / 10,
    latestCefr: a.estimated_cefr ?? undefined,
    turnsJson,
    historyJson: historyJson.slice(-20),
  });
}

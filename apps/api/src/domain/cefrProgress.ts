import { getTashkentDateKey } from '../services/quotaGuard.js';

export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export interface CefrBand {
  level: CefrLevel;
  minScore: number;
  maxScore: number;
  targetValue: number;
}

export const CEFR_BANDS: CefrBand[] = [
  { level: 'A1', minScore: 0, maxScore: 24, targetValue: 18 },
  { level: 'A2', minScore: 25, maxScore: 42, targetValue: 34 },
  { level: 'B1', minScore: 43, maxScore: 62, targetValue: 53 },
  { level: 'B2', minScore: 63, maxScore: 78, targetValue: 71 },
  { level: 'C1', minScore: 79, maxScore: 91, targetValue: 85 },
  { level: 'C2', minScore: 92, maxScore: 100, targetValue: 96 },
];

export interface UserProgressSnapshot {
  previousCefr: CefrLevel;
  currentCefr: CefrLevel;
  cefrScore: number;
  levelDelta: number;
  xpEarned: number;
  totalXp: number;
  leveledUp: boolean;
  avgIntelligibility: number;
  sessionsCount: number;
  nextLevel: CefrLevel | null;
  nextLevelThreshold: number;
  progressWithinLevelPct: number;
  pointsToNextLevel: number;
  currentStreak: number;
  streakIncremented: boolean;
  lastActiveDate: string | null;
  practicedToday: boolean;
}

export interface DailyStreakState {
  currentStreak: number;
  lastActiveDate: string | null;
  practicedToday: boolean;
}

export interface DailyStreakUpdate extends DailyStreakState {
  streakIncremented: boolean;
}

export function shiftDateKeyDays(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return dateKey;
  }
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

/**
 * Resolves the learner's currently valid streak for UI/session reads using Asia/Tashkent (UTC+5).
 * Keeps the streak alive through today and tomorrow until a full calendar day is missed.
 */
export function resolveEffectiveDailyStreak(
  currentStreak: number,
  lastActiveDate?: string | null,
  now: Date = new Date(),
): DailyStreakState {
  const normalized = Math.max(0, Math.floor(currentStreak || 0));
  if (!lastActiveDate) {
    return {
      currentStreak: normalized,
      lastActiveDate: null,
      practicedToday: false,
    };
  }

  const todayKey = getTashkentDateKey(now);
  const yesterdayKey = shiftDateKeyDays(todayKey, -1);

  if (lastActiveDate === todayKey) {
    return {
      currentStreak: Math.max(1, normalized),
      lastActiveDate,
      practicedToday: true,
    };
  }
  if (lastActiveDate === yesterdayKey || lastActiveDate > todayKey) {
    return {
      currentStreak: normalized,
      lastActiveDate,
      practicedToday: false,
    };
  }
  return {
    currentStreak: 0,
    lastActiveDate,
    practicedToday: false,
  };
}

/**
 * Advances daily consecutive streak on a completed speaking/practice turn in Asia/Tashkent (UTC+5).
 */
export function computeNextDailyStreak(
  currentStreak: number,
  lastActiveDate?: string | null,
  now: Date = new Date(),
): DailyStreakUpdate {
  const normalized = Math.max(0, Math.floor(currentStreak || 0));
  const todayKey = getTashkentDateKey(now);
  const yesterdayKey = shiftDateKeyDays(todayKey, -1);

  if (!lastActiveDate) {
    const nextStreak = Math.max(1, normalized);
    return {
      currentStreak: nextStreak,
      lastActiveDate: todayKey,
      streakIncremented: normalized === 0,
      practicedToday: true,
    };
  }

  if (lastActiveDate === todayKey) {
    return {
      currentStreak: Math.max(1, normalized),
      lastActiveDate: todayKey,
      streakIncremented: false,
      practicedToday: true,
    };
  }

  if (lastActiveDate === yesterdayKey) {
    return {
      currentStreak: normalized + 1,
      lastActiveDate: todayKey,
      streakIncremented: true,
      practicedToday: true,
    };
  }

  if (lastActiveDate > todayKey) {
    return {
      currentStreak: Math.max(1, normalized),
      lastActiveDate,
      streakIncremented: false,
      practicedToday: false,
    };
  }

  return {
    currentStreak: 1,
    lastActiveDate: todayKey,
    streakIncremented: true,
    practicedToday: true,
  };
}

/** Reads the `estimated_cefr` an AI partner or examiner returned; anything unusable is `undefined`. */
export function parseCefrEstimate(value: unknown): CefrLevel | undefined {
  if (typeof value !== 'string') return undefined;
  const upper = value.trim().toUpperCase();
  return CEFR_BANDS.find((b) => b.level === upper)?.level;
}

export function normalizeCefrLevel(raw?: string | null): CefrLevel {
  const upper = (raw ?? 'A2').trim().toUpperCase();
  const match = CEFR_BANDS.find((b) => b.level === upper);
  return match?.level ?? 'A2';
}

export function cefrLevelToDefaultScore(level: string): number {
  const norm = normalizeCefrLevel(level);
  return CEFR_BANDS.find((b) => b.level === norm)?.targetValue ?? 34;
}

export function scoreToCefrLevel(score: number): CefrLevel {
  const clamped = Math.max(0, Math.min(100, score));
  for (let i = CEFR_BANDS.length - 1; i >= 0; i -= 1) {
    if (clamped >= CEFR_BANDS[i].minScore) {
      return CEFR_BANDS[i].level;
    }
  }
  return 'A1';
}

export function describeCefrProgress(params: {
  cefrScore: number;
  cefrLevel: string;
  totalXp: number;
  sessionsCount: number;
  avgIntelligibility: number;
  previousCefr?: string;
  levelDelta?: number;
  xpEarned?: number;
  currentStreak?: number;
  streakIncremented?: boolean;
  lastActiveDate?: string | null;
  practicedToday?: boolean;
}): UserProgressSnapshot {
  const clamped = Math.round(Math.max(5, Math.min(100, params.cefrScore)) * 10) / 10;
  const currentCefr = scoreToCefrLevel(clamped);
  const previousCefr = normalizeCefrLevel(params.previousCefr ?? params.cefrLevel);
  const bandIdx = CEFR_BANDS.findIndex((b) => b.level === currentCefr);
  const band = CEFR_BANDS[bandIdx] ?? CEFR_BANDS[1];
  const nextBand = bandIdx >= 0 && bandIdx < CEFR_BANDS.length - 1 ? CEFR_BANDS[bandIdx + 1] : null;

  const span = Math.max(1, (nextBand ? nextBand.minScore : 100) - band.minScore);
  const within = Math.max(0, Math.min(100, Math.round(((clamped - band.minScore) / span) * 100)));
  const pointsToNext = nextBand ? Math.max(0, Math.round((nextBand.minScore - clamped) * 10) / 10) : 0;

  const prevRank = CEFR_BANDS.findIndex((b) => b.level === previousCefr);
  const curRank = CEFR_BANDS.findIndex((b) => b.level === currentCefr);

  return {
    previousCefr,
    currentCefr,
    cefrScore: clamped,
    levelDelta: params.levelDelta ?? 0,
    xpEarned: params.xpEarned ?? 0,
    totalXp: params.totalXp,
    leveledUp: curRank > prevRank,
    avgIntelligibility: Math.round(params.avgIntelligibility * 10) / 10,
    sessionsCount: params.sessionsCount,
    nextLevel: nextBand?.level ?? null,
    nextLevelThreshold: nextBand?.minScore ?? 100,
    progressWithinLevelPct: within,
    pointsToNextLevel: pointsToNext,
    currentStreak: params.currentStreak ?? 0,
    streakIncremented: params.streakIncremented ?? false,
    lastActiveDate: params.lastActiveDate ?? null,
    practicedToday: params.practicedToday ?? false,
  };
}

/**
 * How far one sample moves the score towards the level it showed. After single turns the score is
 * roughly an average of the last 5-10; a whole exam says as much as many of them.
 */
const CEFR_SAMPLES = {
  turn: { weight: 0.2, maxStep: 6 },
  exam: { weight: 0.6, maxStep: 20 },
} as const;
export type CefrSample = keyof typeof CEFR_SAMPLES;

/**
 * Moves the score toward the level this turn was rated at. Clear pronunciation, repairs and new
 * vocabulary only decide the position *inside* that level, so they can never lift a learner above it.
 */
function nextCefrScore(
  prevScore: number,
  level: CefrLevel,
  turn: {
    clarityPct: number | null;
    repaired: boolean;
    vocabBonusCount: number;
    sample: CefrSample;
  },
): number {
  const band = CEFR_BANDS.find((b) => b.level === level) ?? CEFR_BANDS[1];
  const clarity =
    turn.clarityPct === null ? 0.5 : Math.max(0, Math.min(1, (turn.clarityPct - 50) / 50));
  const bonus = (turn.repaired ? 3.5 : 0) + Math.min(4, turn.vocabBonusCount * 1.2);
  const target = Math.min(
    band.maxScore,
    band.minScore + (band.maxScore - band.minScore) * (0.2 + 0.7 * clarity) + bonus,
  );
  const { weight, maxStep } = CEFR_SAMPLES[turn.sample];
  const step = (target - prevScore) * weight;
  return prevScore + Math.max(-maxStep, Math.min(maxStep, step));
}

/**
 * Applies one completed turn: XP and daily streak always; the CEFR score only when the turn carries
 * a rating of the learner's own language (`estimatedCefr`), and the average clarity only when real
 * audio was scored (`intelligibilityPct`).
 */
export function computeNextUserProgress(
  current: {
    cefrScore: number;
    cefrLevel: string;
    totalXp: number;
    sessionsCount: number;
    avgIntelligibility: number;
    currentStreak?: number;
    lastActiveDate?: string | null;
  },
  turn: {
    estimatedCefr?: string;
    intelligibilityPct?: number;
    activeSpeechSec?: number;
    turnStatus?: 'needs_repair' | 'fixed_and_continue' | 'continue_chat';
    vocabBonusCount?: number;
    sample?: CefrSample;
    /** Result of a level test: the score becomes this, instead of moving towards it. */
    measuredScore?: number;
  },
  now: Date = new Date(),
): UserProgressSnapshot {
  const prevScore =
    Number.isFinite(current.cefrScore) && current.cefrScore > 0
      ? current.cefrScore
      : cefrLevelToDefaultScore(current.cefrLevel);

  const prevCefr = scoreToCefrLevel(prevScore);
  const clarityPct =
    turn.intelligibilityPct === undefined
      ? null
      : Math.max(0, Math.min(100, turn.intelligibilityPct));
  const vocabBonusCount = turn.vocabBonusCount ?? 0;

  const ratedLevel = parseCefrEstimate(turn.estimatedCefr);
  const movedScore = ratedLevel
    ? Math.round(
        nextCefrScore(prevScore, ratedLevel, {
          clarityPct,
          repaired: turn.turnStatus === 'fixed_and_continue',
          vocabBonusCount,
          sample: turn.sample ?? 'turn',
        }) * 10,
      ) / 10
    : prevScore;
  const nextScore = turn.measuredScore ?? movedScore;
  const levelDelta = Math.round((nextScore - prevScore) * 10) / 10;

  const xpEarned =
    10 +
    Math.round((clarityPct ?? 0) / 10) +
    (turn.turnStatus === 'fixed_and_continue' ? 8 : 0) +
    Math.min(18, vocabBonusCount * 6) +
    Math.min(12, Math.floor((turn.activeSpeechSec ?? 8) / 5));

  const nextSessionsCount = current.sessionsCount + 1;
  let nextAvgIntell = current.avgIntelligibility;
  if (clarityPct !== null) {
    nextAvgIntell =
      current.sessionsCount === 0 || current.avgIntelligibility <= 0
        ? clarityPct
        : (current.avgIntelligibility * current.sessionsCount + clarityPct) / nextSessionsCount;
  }

  const streak = computeNextDailyStreak(
    current.currentStreak ?? 0,
    current.lastActiveDate ?? null,
    now,
  );

  return describeCefrProgress({
    cefrScore: nextScore,
    cefrLevel: scoreToCefrLevel(nextScore),
    totalXp: current.totalXp + xpEarned,
    sessionsCount: nextSessionsCount,
    avgIntelligibility: nextAvgIntell,
    previousCefr: prevCefr,
    levelDelta,
    xpEarned,
    currentStreak: streak.currentStreak,
    streakIncremented: streak.streakIncremented,
    lastActiveDate: streak.lastActiveDate,
    practicedToday: streak.practicedToday,
  });
}

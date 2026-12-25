import { shiftDateKeyDays } from './cefrProgress.js';
import { getTashkentDateKey } from '../services/quotaGuard.js';

export interface Activity {
  at: string;
  /** Seconds of the learner's own speech; 0 for typed turns. */
  seconds: number;
  clarityPct: number | null;
}

export interface WeekReport {
  /** The last seven days, today last. */
  days: Array<{ dateKey: string; seconds: number }>;
  seconds: number;
  /** The seven days before, to compare with. */
  secondsBefore: number;
  activeDays: number;
  turns: number;
  wordsReviewed: number;
  mistakesReviewed: number;
  clarityPct: number | null;
  clarityBefore: number | null;
}

const average = (list: number[]): number | null =>
  list.length === 0 ? null : Math.round(list.reduce((sum, value) => sum + value, 0) / list.length);

/** What the learner did in the last seven Tashkent days, next to the seven before. */
export function buildWeekReport(input: {
  activity: readonly Activity[];
  /** When each word and each mistake was last reviewed. */
  wordReviews: ReadonlyArray<string | null>;
  mistakeReviews: ReadonlyArray<string | null>;
  now?: Date;
}): WeekReport {
  const today = getTashkentDateKey(input.now);
  const dateKeys = Array.from({ length: 7 }, (_, i) => shiftDateKeyDays(today, i - 6));
  const firstBefore = shiftDateKeyDays(today, -13);
  const days = new Map(dateKeys.map((dateKey) => [dateKey, 0]));
  const active = new Set<string>();
  const clarity: { now: number[]; before: number[] } = { now: [], before: [] };
  let secondsBefore = 0;
  let turns = 0;

  for (const { at, seconds, clarityPct } of input.activity) {
    const dateKey = getTashkentDateKey(new Date(at));
    const soFar = days.get(dateKey);
    if (soFar !== undefined) {
      days.set(dateKey, soFar + seconds);
      active.add(dateKey);
      turns += 1;
      if (clarityPct !== null) clarity.now.push(clarityPct);
    } else if (dateKey >= firstBefore && dateKey < dateKeys[0]) {
      secondsBefore += seconds;
      if (clarityPct !== null) clarity.before.push(clarityPct);
    }
  }
  const thisWeek = (reviewed: string | null) =>
    reviewed !== null && days.has(getTashkentDateKey(new Date(reviewed)));

  return {
    days: dateKeys.map((dateKey) => ({ dateKey, seconds: Math.round(days.get(dateKey) ?? 0) })),
    seconds: Math.round([...days.values()].reduce((sum, seconds) => sum + seconds, 0)),
    secondsBefore: Math.round(secondsBefore),
    activeDays: active.size,
    turns,
    wordsReviewed: input.wordReviews.filter(thisWeek).length,
    mistakesReviewed: input.mistakeReviews.filter(thisWeek).length,
    clarityPct: average(clarity.now),
    clarityBefore: average(clarity.before),
  };
}

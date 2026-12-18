import type { UserVocabWord, VocabReviewGrade } from '../types.ts';

function toTashkentDateKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function shiftDateKeyDays(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return dateKey;
  }
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

export function isVocabWordDueOnDate(word: UserVocabWord, todayKey: string): boolean {
  if (!word.lastUsedAt) {
    return word.status !== 'mastered';
  }
  const parsed = new Date(word.lastUsedAt);
  if (Number.isNaN(parsed.getTime())) {
    return word.status !== 'mastered';
  }
  const lastDateKey = toTashkentDateKey(parsed);
  const interval = Math.max(1, Math.round(word.intervalDays || 1));
  return shiftDateKeyDays(lastDateKey, interval) <= todayKey;
}

export function previewSm2NextIntervals(
  word: Pick<UserVocabWord, 'easeFactor' | 'intervalDays' | 'lastUsedAt'>,
): Record<VocabReviewGrade, number> {
  const baseEase =
    typeof word.easeFactor === 'number' && Number.isFinite(word.easeFactor)
      ? Math.max(1.3, Math.min(3.0, word.easeFactor))
      : 2.5;
  const currentInterval =
    typeof word.intervalDays === 'number' && Number.isFinite(word.intervalDays)
      ? Math.max(1, Math.round(word.intervalDays))
      : 1;
  const isFirstReview = !word.lastUsedAt;

  return {
    hard: 1,
    good: isFirstReview
      ? 2
      : currentInterval <= 2
        ? 6
        : Math.max(1, Math.min(365, Math.round(currentInterval * baseEase))),
    easy: isFirstReview
      ? 4
      : currentInterval <= 2
        ? 9
        : Math.max(1, Math.min(365, Math.round(currentInterval * baseEase * 1.3))),
  };
}

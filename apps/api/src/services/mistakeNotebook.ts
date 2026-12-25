import type { MistakeSource, SpottedMistake } from '../domain/mistakes.js';
import {
  computeSm2ReviewUpdate,
  isVocabWordDueToday,
  reviewMoment,
  type VocabReviewGrade,
} from '../domain/vocabEngine.js';
import type { LearnerMistakeRecord, TiloraStore } from '../store/tiloraStore.js';
import { getTashkentDateKey } from './quotaGuard.js';

/** Old, learned entries make room: nobody goes through a notebook of thousands. */
const MAX_ENTRIES = 300;

export type NotebookEntry = LearnerMistakeRecord & { due: boolean };

/** Adds mistakes to the notebook. One that comes back is due again tomorrow. */
export async function noteMistakes(
  store: TiloraStore,
  userId: string,
  mistakes: readonly SpottedMistake[],
  source: MistakeSource,
): Promise<LearnerMistakeRecord[]> {
  const saved: LearnerMistakeRecord[] = [];
  for (const mistake of mistakes) {
    saved.push(await store.noteMistake(userId, { ...mistake, source }));
  }
  if (saved.length > 0) await store.trimMistakes(userId, MAX_ENTRIES);
  return saved;
}

export async function readNotebook(store: TiloraStore, userId: string): Promise<NotebookEntry[]> {
  const todayKey = getTashkentDateKey();
  return (await store.listMistakes(userId)).map((mistake) => ({
    ...mistake,
    due: isVocabWordDueToday(mistake, todayKey),
  }));
}

export async function reviewMistake(
  store: TiloraStore,
  userId: string,
  id: string,
  grade: VocabReviewGrade,
  /** When it was done, if that was without a connection. */
  doneAt?: string,
): Promise<NotebookEntry | null> {
  const mistake = (await store.listMistakes(userId)).find((item) => item.id === id);
  if (!mistake) return null;
  const at = reviewMoment(doneAt, mistake.lastUsedAt);
  if (!at) return { ...mistake, due: isVocabWordDueToday(mistake) };
  const next = computeSm2ReviewUpdate(mistake, grade, at);
  const saved = await store.updateMistake(userId, id, {
    easeFactor: next.easeFactor,
    intervalDays: next.intervalDays,
    lastUsedAt: next.lastUsedAt,
    status: next.status,
  });
  return saved && { ...saved, due: isVocabWordDueToday(saved) };
}

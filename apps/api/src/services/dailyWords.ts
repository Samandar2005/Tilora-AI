import { generateDailyVocabularyBatch } from '../domain/vocabEngine.js';
import type { RouteKit } from '../routes/routeKit.js';
import type { UserRecord } from '../store/tiloraStore.js';
import { getTashkentDateKey, QuotaExceededError } from './quotaGuard.js';

const running = new Map<string, Promise<boolean>>();

/**
 * Brings the ten words of the day, once a day, whichever client asks first. Returns whether new
 * words were added. Without quota for it the learner keeps the words they have.
 */
export function ensureDailyWords(
  kit: Pick<RouteKit, 'store' | 'quotaGuard' | 'generate'>,
  user: UserRecord,
  topic?: string,
): Promise<boolean> {
  const job =
    running.get(user.id) ?? bringWords(kit, user, topic).finally(() => running.delete(user.id));
  running.set(user.id, job);
  return job;
}

async function bringWords(
  { store, quotaGuard, generate }: Pick<RouteKit, 'store' | 'quotaGuard' | 'generate'>,
  user: UserRecord,
  topic: string | undefined,
): Promise<boolean> {
  const todayKey = getTashkentDateKey();
  const existing = await store.listVocabWords(user.id);
  if (existing.some((word) => word.assignedDate === todayKey && word.source === 'daily'))
    return false;
  try {
    await quotaGuard.consume(user.id, user.isPro, 'vocabAiUsed');
  } catch (err) {
    if (err instanceof QuotaExceededError) return false;
    throw err;
  }
  const words = await generateDailyVocabularyBatch({
    cefrLevel: user.cefrLevel,
    learningGoal: user.learningGoal,
    customTopic: topic,
    uiLang: user.uiLang,
    existingWords: existing.map((word) => word.word),
    memoryProfile: await store.getLearnerMemoryProfile(user.id),
    count: 10,
    generateFn: generate,
  });
  for (const word of words) {
    await store.upsertVocabWord({
      userId: user.id,
      assignedDate: todayKey,
      word: word.word,
      ipa: word.ipa,
      partOfSpeech: word.partOfSpeech,
      cefrLevel: word.cefrLevel,
      topic: word.topic,
      meaningLocalized: word.meaningLocalized,
    });
  }
  return words.length > 0;
}

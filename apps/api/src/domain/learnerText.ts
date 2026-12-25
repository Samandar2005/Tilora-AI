/** Fewer different words than this say nothing reliable about a CEFR level. */
const MIN_DISTINCT_WORDS_FOR_CEFR = 4;

function normalizeWords(text: string): string[] {
  return text.toLowerCase().replace(/[’‘`]/g, "'").match(/[\p{L}\p{N}']+/gu) ?? [];
}

/**
 * Speaking time a typed message stands for (~150 words per minute, at least 3 seconds).
 * Long strings without spaces are counted by length so they cannot pass as one word.
 */
export function estimateSpeechSecFromText(text: string): number {
  const words = Math.max(normalizeWords(text).length, text.trim().length / 8);
  return Math.max(3, Math.ceil(words / 2.5));
}

/**
 * Whether two services that listened to one clip have heard the same thing. A few words may differ;
 * with less than half in common one of them was not listening to it.
 */
export function isSameSpeech(one: string, other: string): boolean {
  const [a, b] = [new Set(normalizeWords(one)), new Set(normalizeWords(other))];
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared >= Math.max(a.size, b.size) / 2;
}

/**
 * Whether a turn shows the learner's own level: long enough, and not one of the phrases the app
 * itself offered (reply ideas, better variants, repair targets).
 */
export function isOwnLanguageSample(
  learnerText: string,
  offeredPhrases: ReadonlyArray<string | undefined> = [],
): boolean {
  const words = normalizeWords(learnerText);
  if (new Set(words).size < MIN_DISTINCT_WORDS_FOR_CEFR) return false;
  const spoken = words.join(' ');
  return !offeredPhrases.some((phrase) => phrase && normalizeWords(phrase).join(' ') === spoken);
}

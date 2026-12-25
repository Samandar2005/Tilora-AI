import type { WordAssessment } from '../types.ts';

export interface MarkedWord {
  text: string;
  assessment: WordAssessment | null;
}

const normalize = (word: string) =>
  word
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}']/gu, '');

/**
 * Puts pronunciation scores back onto the sentence as it was said. The AI may skip or merge words,
 * so each score is matched to the next occurrence of its word instead of by position.
 */
export function markWords(sentence: string, words: WordAssessment[] = []): MarkedWord[] {
  let from = 0;
  return sentence
    .split(/\s+/)
    .filter(Boolean)
    .map((text) => {
      const key = normalize(text);
      const at = key ? words.findIndex((w, i) => i >= from && normalize(w.word) === key) : -1;
      if (at < 0) return { text, assessment: null };
      from = at + 1;
      return { text, assessment: words[at] };
    });
}

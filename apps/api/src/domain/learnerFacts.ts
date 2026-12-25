import { plainWords } from './mistakes.js';

/** Endings differ from one telling to the next, so words are compared by their beginnings. */
const stem = (word: string) => word.slice(0, 5);

const stems = (text: string) =>
  new Set(plainWords(text).split(' ').filter((word) => word.length > 2).map(stem));

/**
 * Whether two sentences tell the same fact in other words: most words of the shorter one are in the
 * longer one.
 */
export function isSameFact(a: string, b: string): boolean {
  if (plainWords(a) === plainWords(b)) return true;
  const [left, right] = [stems(a), stems(b)];
  const shorter = Math.min(left.size, right.size);
  if (shorter === 0) return false;
  const shared = [...left].filter((word) => right.has(word)).length;
  return shared / shorter >= 0.75;
}

/** Leaves out what the learner asked to forget. */
export const withoutForgotten = (facts: readonly string[], forgotten: readonly string[]): string[] =>
  facts.filter((fact) => !forgotten.some((gone) => isSameFact(fact, gone)));

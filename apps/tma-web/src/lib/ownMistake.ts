import type { ChatTurnItem, SpottedMistake } from '../types.ts';

/**
 * The mistake of a turn that the learner may still find on their own. Until then nothing on the
 * screen tells the answer. Older talks have no hints, so their mistakes are shown as they are.
 */
export function openMistake(turn: ChatTurnItem): SpottedMistake | null {
  const mistake = turn.mistakes?.[0];
  return mistake?.hint && !turn.fix?.by ? mistake : null;
}

const plain = (word: string) =>
  word
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^\p{L}\p{N}']/gu, '');

/** Where in a sentence the wrong words stand, counted like `markWords` counts them. */
export function wrongWords(sentence: string, said: string): Set<number> {
  const words = sentence.split(/\s+/).filter(Boolean).map(plain);
  const wrong = said.split(/\s+/).map(plain).filter(Boolean);
  if (wrong.length === 0) return new Set();
  const at = words.findIndex((_, i) => wrong.every((word, j) => words[i + j] === word));
  return new Set(at < 0 ? [] : wrong.map((_, j) => at + j));
}

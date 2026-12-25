import { z } from 'zod';
import { ruleOf } from './grammarRules.js';

/** Where the learner made a mistake. */
export type MistakeSource = 'talk' | 'exam' | 'scene' | 'sentence' | 'homework';

export interface SpottedMistake {
  /** The learner's own words. */
  said: string;
  correct: string;
  why: string;
  kind: 'grammar' | 'word';
  /** What went wrong, see `grammarRules.ts`; empty when it fits no rule. */
  rule?: string;
  /** Makes the learner think without telling the answer. Only in talks. */
  hint?: string;
}

const TEXT = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .transform((text) => text.slice(0, max));

const MistakeSchema = z.object({
  said: TEXT(160),
  correct: TEXT(160),
  why: TEXT(300).catch(''),
  kind: z.enum(['grammar', 'word']).catch('grammar'),
  rule: z
    .string()
    .transform((id) => ruleOf(id.trim())?.id)
    .optional()
    .catch(undefined),
  hint: TEXT(200).optional().catch(undefined),
});

/** Mistakes in an AI answer. Items that are not whole are left out, never completed. */
export const MistakeListSchema = z
  .array(z.unknown())
  .catch([])
  .transform((items) =>
    items.flatMap((item): SpottedMistake[] => {
      const mistake = MistakeSchema.safeParse(item);
      if (!mistake.success) return [];
      const { rule, hint, ...rest } = mistake.data;
      return [{ ...rest, ...(rule ? { rule } : {}), ...(hint ? { hint } : {}) }];
    }),
  );

/** Words only: how something was said, without punctuation and capitals. */
export const plainWords = (text: string): string =>
  (
    text
      .toLowerCase()
      .replace(/[’‘`]/g, "'")
      .match(/[\p{L}\p{N}']+/gu) ?? []
  ).join(' ');

export const wasSaid = (words: string, transcript: string): boolean => {
  const phrase = plainWords(words);
  return phrase !== '' && ` ${plainWords(transcript)} `.includes(` ${phrase} `);
};

/**
 * Keeps mistakes the learner really made: the words must be in what they said, and the correction
 * must change more than a comma.
 */
export function realMistakes<T extends SpottedMistake>(
  found: readonly T[],
  transcript: string,
  max: number,
): T[] {
  const taken = new Set<string>();
  return found
    .filter((mistake) => {
      const words = plainWords(mistake.said);
      if (taken.has(words) || words === plainWords(mistake.correct)) return false;
      if (!wasSaid(mistake.said, transcript)) return false;
      taken.add(words);
      return true;
    })
    .slice(0, max);
}

/** The same slip said again is one entry of the notebook. */
export const mistakeKey = (mistake: Pick<SpottedMistake, 'said' | 'correct'>): string =>
  `${plainWords(mistake.said)} > ${plainWords(mistake.correct)}`.slice(0, 200);

/** Mistakes for one sitting: the ones made most often first, then the oldest. */
export function mistakesToReview<T extends { seenCount: number; createdAt: string; due: boolean }>(
  mistakes: readonly T[],
  max = 10,
): T[] {
  return mistakes
    .filter((mistake) => mistake.due)
    .sort((a, b) => b.seenCount - a.seenCount || a.createdAt.localeCompare(b.createdAt))
    .slice(0, max);
}

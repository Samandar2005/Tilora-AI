import type { CourseStep, Speaker } from '../types.ts';

export const COURSE_STEPS: readonly CourseStep[] = ['listen', 'tell', 'word', 'sentence', 'talk'];
const SPEAKERS: readonly Speaker[] = [
  'woman',
  'man',
  'woman2',
  'man2',
  'woman3',
  'man3',
  'woman4',
  'man4',
];

/** Where to go on: the first step that is not passed, or the last one when all are. */
export const nextStep = (passed: readonly CourseStep[]): CourseStep =>
  COURSE_STEPS.find((step) => !passed.includes(step)) ?? 'talk';

export function shuffled<T>(list: readonly T[], random: () => number = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Some places of a list, in their order; others than `not` as far as there are enough. */
export function pickSome(
  length: number,
  count: number,
  not: readonly number[] = [],
  random: () => number = Math.random,
): number[] {
  const all = shuffled(
    Array.from({ length }, (_, i) => i),
    random,
  );
  const others = all.filter((i) => !not.includes(i));
  return [...others, ...all.filter((i) => not.includes(i))]
    .slice(0, Math.min(count, length))
    .sort((a, b) => a - b);
}

export interface QuizRound {
  pair: [string, string];
  /** Which of the two is said. */
  said: 0 | 1;
  /** Another person every time: whoever can tell the sounds apart from eight can from anybody. */
  speaker: Speaker;
}

/** Rounds in which each side is said equally often, never more than twice in a row. */
export function quizOf(
  pairs: ReadonlyArray<[string, string]>,
  count: number,
  random: () => number = Math.random,
): QuizRound[] {
  const chosen = shuffled(pairs, random).slice(0, count);
  let sides: Array<0 | 1>;
  do {
    sides = shuffled(
      chosen.map((_, i) => (i % 2) as 0 | 1),
      random,
    );
  } while (sides.some((side, i) => i > 1 && side === sides[i - 1] && side === sides[i - 2]));
  const voices = shuffled(SPEAKERS, random);
  return chosen.map((pair, i) => ({ pair, said: sides[i], speaker: voices[i % voices.length] }));
}

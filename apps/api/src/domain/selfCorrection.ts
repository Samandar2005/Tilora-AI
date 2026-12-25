import { ruleOf } from './grammarRules.js';
import { plainWords, type SpottedMistake } from './mistakes.js';
import type { UiLang } from './phonetics.js';

/** How a mistake of a talk ended: the learner put it right, or was shown the answer. */
export interface MistakeFix {
  by: 'self' | 'shown' | null;
  tries: number;
}

/** After this many wrong tries the answer is shown: a riddle must not stop the talk. */
export const MAX_TRIES = 2;

/**
 * The one mistake to talk about. One the learner keeps making comes first, because that is a rule
 * they have not got yet and not a slip; otherwise the order is that of the AI.
 */
export function chooseMistake<T extends SpottedMistake>(
  found: readonly T[],
  notebook: ReadonlyArray<Pick<SpottedMistake, 'rule'> & { seenCount: number; status: string }>,
): T | null {
  const weight = ({ rule }: T) =>
    rule
      ? notebook
          .filter((item) => item.rule === rule && item.status !== 'mastered')
          .reduce((sum, item) => sum + item.seenCount, 0)
      : 0;
  return found.reduce<T | null>(
    (best, item) => (best === null || weight(item) > weight(best) ? item : best),
    null,
  );
}

const wordsOf = (text: string) => plainWords(text).split(' ').filter(Boolean);

/** Words of the right version that the learner did not use. */
const missingWords = ({ said, correct }: SpottedMistake): Set<string> => {
  const used = new Set(wordsOf(said));
  return new Set(wordsOf(correct).filter((word) => !used.has(word)));
};

const GENERAL: Record<SpottedMistake['kind'], Record<UiLang, string>> = {
  grammar: {
    uz_latn: 'Bu yerda shakl boshqacha bo‘ladi',
    uz_cyrl: 'Бу ерда шакл бошқача бўлади',
    ru: 'Здесь нужна другая форма',
    en: 'This needs another form',
  },
  word: {
    uz_latn: 'Bu yerda boshqa so‘z ishlatiladi',
    uz_cyrl: 'Бу ерда бошқа сўз ишлатилади',
    ru: 'Здесь говорят другое слово',
    en: 'Another word is used here',
  },
};

/** A hint that makes the learner think. One that gives the answer away is replaced. */
export function hintFor(mistake: SpottedMistake, uiLang: UiLang): string {
  const hint = mistake.hint?.trim() ?? '';
  const answer = missingWords(mistake);
  const tells = wordsOf(hint).some((word) => word.length > 1 && answer.has(word));
  if (hint && !tells) return hint;
  return ruleOf(mistake.rule)?.name[uiLang] ?? GENERAL[mistake.kind][uiLang];
}

/**
 * Whether advice about sounds tells the right version of a mistake. The model puts grammar there as well
 * now and then ("go: say went"), and the learner is still to find that alone.
 */
export function givesAway(
  advice: string,
  heard: string,
  mistakes: readonly SpottedMistake[],
): boolean {
  const said = new Set(wordsOf(heard));
  const answers = new Set(mistakes.flatMap((mistake) => [...missingWords(mistake)]));
  return wordsOf(advice).some((word) => word.length > 1 && answers.has(word) && !said.has(word));
}

/** The next hint shows how the answer is built: "I w… to the market". */
export function closerHint(mistake: SpottedMistake, uiLang: UiLang): string {
  const answer = missingWords(mistake);
  const built = mistake.correct
    .trim()
    .split(/\s+/)
    .map((word) => (answer.has(plainWords(word)) ? `${word.length > 1 ? word[0] : ''}…` : word))
    .join(' ');
  const name = ruleOf(mistake.rule)?.name[uiLang];
  return name ? `${name}: ${built}` : built;
}

const SHORT_FORMS: ReadonlyArray<[RegExp, string]> = [
  [/\bcan't\b/g, 'can not'],
  [/\bcannot\b/g, 'can not'],
  [/\bwon't\b/g, 'will not'],
  [/n't\b/g, ' not'],
  [/'m\b/g, ' am'],
  [/'re\b/g, ' are'],
  [/'ve\b/g, ' have'],
  [/'ll\b/g, ' will'],
  [/\b(he|she|it|that|there|what|where|who)'s\b/g, '$1 is'],
  [/\bgonna\b/g, 'going to'],
];
/** "I'm" and "I am" are the same answer. */
const spelledOut = (text: string) =>
  ` ${SHORT_FORMS.reduce((out, [short, long]) => out.replace(short, long), plainWords(text))} `;

/**
 * Whether the learner put it right, as far as words can tell. `unsure` is for the AI: there is more
 * than one right way to say most things.
 */
export function judgeFix(mistake: SpottedMistake, attempt: string): 'right' | 'same' | 'unsure' {
  const [tried, right, wrong] = [attempt, mistake.correct, mistake.said].map(spelledOut);
  if (tried.includes(right)) return 'right';
  if (tried.includes(wrong)) return 'same';
  return 'unsure';
}

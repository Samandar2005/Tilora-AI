import { normalizeCefrLevel } from './cefrProgress.js';
import { practiceMove, type Practice } from './rulePractice.js';
import type { LiveCoachTurnMessage } from './uzbekAccentCalibration.js';

/** An answer of this many words gives a partner little to go on. */
const BRIEF_WORDS = 4;

const wordsIn = (text: string) => text.match(/[\p{L}\p{N}'’]+/gu)?.length ?? 0;
const asksAtTheEnd = (text: string) => /\?["'”’)\s]*$/.test(text);

/** Speech recognition often leaves out the question mark. */
const asksSomething = (text: string) =>
  text.includes('?') ||
  /^\W*(?:(?:and|so|but|ok|okay|well)\W+)?(?:what|where|when|why|who|which|how|(?:do|did|are|were|have|can|could|would|will) you|is it|tell me about you)\b/i.test(
    text,
  ) ||
  /\b(?:and you|what about you|how about you)\W*$/i.test(text);

/**
 * What the partner does next. A person who asks a question after every sentence interviews, so
 * after a few of them the partner only tells something. Counted here because models do not count.
 */
export function nextMove(params: {
  history: readonly LiveCoachTurnMessage[];
  heard: string;
  cefrLevel: string;
  /** A rule to bring the learner back to; it needs a question, whatever came before. */
  practice?: Practice | null;
}): string {
  const said = params.history.filter((line) => line.role === 'ai').map((line) => line.text);
  let askedInARow = 0;
  while (askedInARow < said.length && asksAtTheEnd(said[said.length - 1 - askedInARow])) {
    askedInARow += 1;
  }
  const before = params.history.filter((line) => line.role === 'user').at(-1);
  const isBrief =
    before !== undefined && [before.text, params.heard].every((it) => wordsIn(it) <= BRIEF_WORDS);
  // Beginners find it harder to go on without a question
  const patience = ['A1', 'A2'].includes(normalizeCefrLevel(params.cefrLevel)) ? 3 : 2;

  const answerFirst = asksSomething(params.heard)
    ? 'The learner asks you something: answer it first, from your own life. '
    : '';
  if (params.practice) return `${answerFirst}${practiceMove(params.practice)}`;
  if (isBrief) {
    return `${answerFirst}The learner answers in a few words. Make it easier: tell one small thing about yourself, then offer a simple choice between two things.`;
  }
  if (askedInARow >= patience) {
    return `${answerFirst}You have ended ${askedInARow} times in a row with a question. This time do NOT ask anything: say what you think, or tell something that happened to you, so that the learner wants to react.`;
  }
  return `${answerFirst}End with one question that is easy to answer and has not been answered yet, or with an opinion the learner may disagree with.`;
}

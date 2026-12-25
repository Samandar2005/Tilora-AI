import { ruleOf, type GrammarRule } from './grammarRules.js';
import { mistakesToReview, type SpottedMistake } from './mistakes.js';
import { getTashkentDateKey } from '../services/quotaGuard.js';

/** A rule the partner leads the learner back to, without saying so. */
export interface Practice {
  rule: GrammarRule;
  said: string;
  correct: string;
}

interface PastTurn {
  heardText: string;
  mistakes?: SpottedMistake[];
  /** The rule this line of the partner asked for. */
  practises?: string;
  simpler?: unknown;
}

/** At least one other answer lies between a mistake and its return: repeating at once is no test. */
const GAP = 2;
/** At most one line in so many: a talk, not a drill. */
const REST = 3;
const MOST_IN_A_TALK = 2;
/** Answers before something from an earlier day is brought up. */
const WARM_UP = 2;

/**
 * Which rule, if any, the partner's next question should need. First what went wrong in this talk,
 * then what is due from the notebook, whose schedule is the one the cards follow.
 */
export function ruleToPractise(params: {
  turns: readonly PastTurn[];
  /** Every mistake there is, with whether it is due. Those of today are left for another day. */
  notebook: ReadonlyArray<SpottedMistake & { due: boolean; seenCount: number; createdAt: string }>;
  today?: string;
}): Practice | null {
  const { turns, notebook, today = getTashkentDateKey() } = params;
  const last = turns.at(-1);
  // Somebody who did not understand the last line has enough to do
  if (!last || last.simpler) return null;
  if (turns.slice(-REST).some((turn) => turn.practises)) return null;
  const timesOf = (id: string) => turns.filter((turn) => turn.practises === id).length;

  const pick = (mistake: SpottedMistake | undefined): Practice | null => {
    const rule = ruleOf(mistake?.rule);
    return mistake && rule && timesOf(rule.id) < MOST_IN_A_TALK
      ? { rule, said: mistake.said, correct: mistake.correct }
      : null;
  };

  for (let i = turns.length - GAP; i >= 0; i -= 1) {
    const mistake = turns[i].mistakes?.[0];
    if (!mistake?.rule || turns.slice(i + 1).some((turn) => turn.practises === mistake.rule)) {
      continue;
    }
    const practice = pick(mistake);
    if (practice) return practice;
  }
  if (turns.filter((turn) => turn.heardText).length < WARM_UP) return null;
  const due = mistakesToReview(
    notebook.filter(
      (item) =>
        item.rule &&
        timesOf(item.rule) === 0 &&
        last.mistakes?.[0]?.rule !== item.rule &&
        getTashkentDateKey(new Date(item.createdAt)) < today,
    ),
    1,
  );
  return pick(due[0]);
}

/** What the partner does with it. The learner must never notice that they are being tested. */
export const practiceMove = ({ rule, said, correct }: Practice): string =>
  `${
    rule.ask
      ? `End with a question about ${rule.ask}, so that the answer needs ${rule.en}`
      : `Bring the talk to where "${correct}" is the natural thing to say, and end with a question about it`
  }. The learner once said "${said}" for "${correct}". It must sound like plain interest and fit what was just said: never mention the rule, the mistake or that you are practising, and do not say "${correct}" yourself.`;

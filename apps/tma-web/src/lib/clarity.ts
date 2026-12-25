import type { ChatTurnItem } from '../types.ts';

/** From here on a word came out well. */
const CLEAR = 80;

/** How clear a turn sounded, or `null` when it was typed or the AI only got its words. */
export function clarityOf(turn: Pick<ChatTurnItem, 'typed' | 'intelligibilityPct'>): number | null {
  return turn.typed ? null : turn.intelligibilityPct;
}

/** How clear a talk was altogether; `null` when no turn of it was heard. */
export function averageClarity(turns: Array<Parameters<typeof clarityOf>[0]>): number | null {
  const heard = turns.flatMap((turn) => clarityOf(turn) ?? []);
  return heard.length > 0
    ? Math.round(heard.reduce((sum, pct) => sum + pct, 0) / heard.length)
    : null;
}

/** One of the 12 sounds that slipped in a talk, and the words in which it did. */
export interface Slip {
  ruleId: number;
  /** "θ", when the sound itself was measured. */
  sound: string | null;
  tip: string;
  words: string[];
}

/** What to practise after a talk: the sounds that slipped most often first, then other words. */
export function unclearIn(
  turns: ReadonlyArray<Pick<ChatTurnItem, 'typed' | 'intelligibilityPct' | 'words'>>,
): { slips: Slip[]; others: string[] } {
  const weak = turns
    .flatMap((turn) => (clarityOf(turn) === null ? [] : (turn.words ?? [])))
    .filter((item) => item.score < CLEAR)
    .sort((a, b) => a.score - b.score);
  const slips = new Map<number, Slip>();
  const others: string[] = [];
  const add = (list: string[], word: string) => {
    if (!list.some((known) => known.toLowerCase() === word.toLowerCase())) list.push(word);
  };
  for (const { word, uz_rule_id: ruleId, sound, tip_localized: tip } of weak) {
    if (!ruleId) {
      add(others, word);
      continue;
    }
    const slip = slips.get(ruleId) ?? { ruleId, sound: sound?.expected ?? null, tip, words: [] };
    slip.tip ||= tip;
    add(slip.words, word);
    slips.set(ruleId, slip);
  }
  return {
    slips: [...slips.values()].sort((a, b) => b.words.length - a.words.length).slice(0, 3),
    others: others.slice(0, 6),
  };
}

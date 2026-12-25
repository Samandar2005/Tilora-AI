import type { ChatTurnItem } from '../types.ts';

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

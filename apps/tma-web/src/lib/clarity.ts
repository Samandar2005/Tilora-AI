import type { ChatTurnItem } from '../types.ts';

/** How clear a turn sounded, or `null` when it was typed or the AI only got its words. */
export function clarityOf(turn: Pick<ChatTurnItem, 'typed' | 'intelligibilityPct'>): number | null {
  return turn.typed ? null : turn.intelligibilityPct;
}

import type { ChatThreadRecord } from '../store/tiloraStore.js';
import type { LiveCoachTurnMessage } from './uzbekAccentCalibration.js';

/** Lines of a talk the partner sees word for word. */
export const RECENT_TALK_LINES = 12;
const MAX_EARLIER_CHARS = 90;

/**
 * What the partner should still know of a talk: the latest lines as they were said, and everything
 * the learner said before them in short form, so a long talk stays cheap to send with every turn.
 */
export function recallTalk(thread: Pick<ChatThreadRecord, 'historyJson' | 'turnsJson'>): {
  history: LiveCoachTurnMessage[];
  earlier: string[];
} {
  const history = thread.historyJson.slice(-RECENT_TALK_LINES);
  const recentAnswers = history.filter((line) => line.role === 'user').length;
  const earlier = thread.turnsJson
    .slice(0, Math.max(0, thread.turnsJson.length - recentAnswers))
    .map((turn) => (turn.intendedEnglish || turn.heardText).trim())
    .filter(Boolean)
    .map((text) =>
      text.length > MAX_EARLIER_CHARS ? `${text.slice(0, MAX_EARLIER_CHARS).trimEnd()}…` : text,
    );
  return { history, earlier };
}

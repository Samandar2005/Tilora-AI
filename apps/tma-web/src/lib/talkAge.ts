/** After this long a talk is over, as in the Telegram bot: next time the partner begins a new one. */
const SAME_TALK_MS = 6 * 60 * 60 * 1000;

export const isRunning = (talk: { updatedAt: string }, now = Date.now()): boolean =>
  now - Date.parse(talk.updatedAt) < SAME_TALK_MS;

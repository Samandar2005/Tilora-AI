import { isVocabWordDueToday } from '../domain/vocabEngine.js';
import { countOpenHomework } from '../services/homework.js';
import { getTashkentDateKey } from '../services/quotaGuard.js';
import type { TiloraStore } from '../store/tiloraStore.js';
import { BOT_COPY } from './botCopy.js';
import type { TelegramApi } from './telegramApi.js';

/** A reminder that could not be sent in time is dropped: nobody wants it in the middle of the night. */
const LATEST_HOURS = 2;
const AT_ONCE = 200;

const tashkentHour = (now: Date) => (now.getUTCHours() + 5) % 24;

/** Saves the hour. The first reminder comes today, or tomorrow when the hour has passed already. */
export async function chooseReminderHour(
  store: TiloraStore,
  userId: string,
  hour: number,
  now: Date = new Date(),
): Promise<void> {
  const passed = hour <= tashkentHour(now);
  const day = passed ? now : new Date(now.getTime() - 24 * 60 * 60 * 1000);
  await store.claimReminder(userId, getTashkentDateKey(day)); // the last day that is done with
  await store.updateUserProfile(userId, { reminderHour: hour });
}

/**
 * Sends today's reminders to learners who asked for one at this hour. Each goes out once a day,
 * also when several servers run, and not to those who have practised already.
 */
export async function sendDueReminders(params: {
  store: TiloraStore;
  api: TelegramApi;
  tmaWebUrl?: string;
  now?: Date;
}): Promise<number> {
  const { store, api, now = new Date() } = params;
  const hour = tashkentHour(now);
  const todayKey = getTashkentDateKey(now);
  const learners = await store.listDueReminders(
    { from: Math.max(0, hour - LATEST_HOURS), to: hour, todayKey },
    AT_ONCE,
  );
  let sent = 0;
  for (const user of learners) {
    if (user.telegramId === null || !(await store.claimReminder(user.id, todayKey))) continue;
    if (user.lastActiveDate === todayKey) continue;
    const [words, mistakes, homework] = await Promise.all([
      store.listVocabWords(user.id),
      store.listMistakes(user.id),
      countOpenHomework(store, user.id),
    ]);
    const due = (list: Array<Parameters<typeof isVocabWordDueToday>[0]>) =>
      list.filter((item) => isVocabWordDueToday(item, todayKey)).length;
    const copy = BOT_COPY[user.uiLang];
    const url = params.tmaWebUrl;
    const status = await api
      .call('sendMessage', {
        chat_id: Number(user.telegramId),
        text: copy.remind(due(words), due(mistakes), homework),
        reply_markup: {
          inline_keyboard: [
            [{ text: copy.quizBtn, callback_data: 'quiz:next' }],
            ...(url?.startsWith('https://') ? [[{ text: copy.openApp, web_app: { url } }]] : []),
            [{ text: copy.remindStop, callback_data: 'remind:off' }],
          ],
        },
      })
      .catch(() => 0);
    if (status === 403) {
      await store.updateUserProfile(user.id, { reminderHour: null }); // blocked the bot
    } else if (status > 0 && status < 400) sent += 1;
  }
  return sent;
}

/** Looks once a minute whether somebody is to be reminded. Returns how to stop it. */
export function startReminders(
  params: Omit<Parameters<typeof sendDueReminders>[0], 'now'>,
): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await sendDueReminders(params);
    } catch (err) {
      console.error('[Reminders]', err instanceof Error ? err.message : err);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), 60_000);
  timer.unref();
  return () => clearInterval(timer);
}

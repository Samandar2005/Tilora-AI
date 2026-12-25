import { shiftDateKeyDays } from './cefrProgress.js';
import { daysBetween } from './dailyPlan.js';
import { isSameFact } from './learnerFacts.js';
import { plainWords } from './mistakes.js';

/** Something with a day in the learner's life that a friend would ask about. */
export interface LearnerEvent {
  /** In English, as it follows "your": "job interview", "trip to Samarkand". */
  what: string;
  /** Tashkent day, YYYY-MM-DD. */
  date: string;
  /** The day a partner last asked about it. */
  askedOn: string | null;
}

export interface FoundEvent {
  what: string;
  date: string;
  /** The learner has already told how it went. */
  told: boolean;
}

const MAX_EVENTS = 8;
/** After this many days it is no longer news. */
const KEPT_DAYS = 14;
const FARTHEST_DAYS = 400;

const isDateKey = (text: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && shiftDateKeyDays(text, 0) === text;

/** How a deleted event is written into the list of forgotten things: only this one, not every later one. */
export const forgottenEvent = (event: Pick<LearnerEvent, 'what' | 'date'>): string =>
  `${event.what} (${event.date})`;

const isForgotten = (event: Pick<LearnerEvent, 'what' | 'date'>, forgotten: readonly string[]) =>
  forgotten.some((entry) => {
    const [, what, date] = /^(.*) \((\d{4}-\d{2}-\d{2})\)$/.exec(entry) ?? [];
    return what
      ? date === event.date && isSameFact(what, event.what)
      : isSameFact(entry, event.what);
  });

/** Whether the learner spoke of it: at least one of its longer words is in what they said. */
const wasMentioned = (what: string, lines: readonly string[]) => {
  const said = ` ${plainWords(lines.join(' '))}`;
  return plainWords(what)
    .split(' ')
    .some((word) => word.length > 3 && said.includes(` ${word.slice(0, 5)}`));
};

/** Puts newly found events to the known ones, and drops what is over, forgotten or made up. */
export function mergeEvents(params: {
  known: readonly LearnerEvent[];
  found: readonly FoundEvent[];
  /** What the learner said in their own talks. */
  lines: readonly string[];
  forgotten: readonly string[];
  today: string;
}): LearnerEvent[] {
  const { today, forgotten } = params;
  const events = params.known.map((event) => ({ ...event }));
  for (const { what: raw, date, told } of params.found) {
    const what = raw
      .trim()
      .replace(/^(?:my|the|an?)\s+/i, '')
      .replace(/[.!?]+$/, '');
    if (what.length < 3 || what.length > 80 || !isDateKey(date)) continue;
    const askedOn = told && date <= today ? today : null;
    const same = events.find((event) => isSameFact(event.what, what));
    if (same) {
      if (same.date !== date)
        Object.assign(same, { date, askedOn }); // it was moved
      else if (askedOn) same.askedOn = askedOn;
    } else if (wasMentioned(what, params.lines)) {
      events.push({ what, date, askedOn });
    }
  }
  return events
    .filter((event) => {
      const ahead = daysBetween(today, event.date);
      return ahead >= -KEPT_DAYS && ahead <= FARTHEST_DAYS && !isForgotten(event, forgotten);
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, MAX_EVENTS);
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayOf = (date: string): string =>
  WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

/** "tomorrow", "in 3 days, on Friday", "2 days ago". */
export function whenIs(date: string, today: string): string {
  const ahead = daysBetween(today, date);
  if (ahead === 0) return 'today';
  if (ahead === 1) return 'tomorrow';
  if (ahead === -1) return 'yesterday';
  if (ahead < 0) return `${-ahead} days ago`;
  return ahead < 7 ? `in ${ahead} days, on ${weekdayOf(date)}` : `in ${ahead} days`;
}

export const describeEvents = (events: readonly LearnerEvent[], today: string): string[] =>
  events.map(
    (event) =>
      `${event.what} (${whenIs(event.date, today)}${event.askedOn && event.askedOn > event.date ? ', already talked about' : ''})`,
  );

/**
 * What a partner should bring up at the beginning of a talk. Once before the day and once after it:
 * a friend wishes good luck and then asks how it went, but does not ask every time.
 */
export function eventToAskAbout(
  events: readonly LearnerEvent[],
  today: string,
): LearnerEvent | null {
  const isOver = (event: LearnerEvent) => event.date < today;
  const due = events.filter((event) =>
    isOver(event)
      ? event.askedOn === null || event.askedOn <= event.date
      : event.askedOn === null && daysBetween(today, event.date) <= 1,
  );
  return due.filter(isOver).at(-1) ?? due.at(0) ?? null;
}

/** The question about an event in plain words, with two ways to answer it. */
export function questionAbout(
  event: LearnerEvent,
  today: string,
): { text: string; ideas: [string, string] } {
  if (event.date < today) {
    return {
      text: `How was your ${event.what}? I have been thinking about it.`,
      ideas: ['It went well, thank you.', 'It was harder than I expected.'],
    };
  }
  return event.date === today
    ? {
        text: `Today is the day of your ${event.what}. How do you feel?`,
        ideas: ['I am a little nervous.', 'I feel ready for it.'],
      }
    : {
        text: `Your ${event.what} is tomorrow, right? Are you ready?`,
        ideas: ['Yes, I am ready.', 'Not yet. I still have a lot to do.'],
      };
}

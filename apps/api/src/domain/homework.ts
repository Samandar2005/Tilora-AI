import type { SpottedMistake } from './mistakes.js';

export interface HomeworkWord {
  word: string;
  meaning: string;
  ipa: string;
  partOfSpeech: string;
  cefr: string;
  example: { english: string; meaning: string } | null;
}

/** What a teacher can give. Every kind is marked by the app itself, 0-100. */
export type HomeworkTask =
  /** A question to be answered aloud. */
  | { kind: 'speak'; question: string }
  /** A role-play: how many of its goals were reached. */
  | { kind: 'scene'; slug: string }
  /** The course of a sound: how many of its steps were passed. */
  | { kind: 'sound'; ruleId: number }
  /** A whole mock exam. */
  | { kind: 'exam'; exam: 'MULTILEVEL' | 'IELTS' }
  /** Words to learn: how many were reviewed or used in a sentence. */
  | { kind: 'words'; words: HomeworkWord[] };

export interface HomeworkRecord {
  id: string;
  groupId: string;
  task: HomeworkTask;
  /** The teacher's own words to the group. */
  note: string;
  /** The last day, Tashkent time. */
  dueDate: string;
  createdAt: string;
}

/** A marked spoken answer, as the teacher and the student see it. */
export interface SpokenHomework {
  transcript: string;
  marks: { content: number; grammar: number; vocabulary: number };
  /** `null` when nothing could listen to the voice. */
  clarityPct: number | null;
  mistakes: SpottedMistake[];
  comment: string;
}

export interface HomeworkResultRecord {
  homeworkId: string;
  userId: string;
  /** The best result so far. */
  score: number;
  detail: SpokenHomework | null;
  attempts: number;
  /** When the best result was reached. */
  submittedAt: string;
}

const MAX_MARK = 10;
/** An answer to another question cannot be a good one, however fine its language is. */
const OFF_TOPIC_CAP = 40;
const CLARITY_SHARE = 0.25;

/** The AI judges only the language; the marks are added up here. */
export function scoreOfSpeaking(
  marks: SpokenHomework['marks'],
  clarityPct: number | null,
  isOnTopic: boolean,
): number {
  const language = ((marks.content + marks.grammar + marks.vocabulary) / (3 * MAX_MARK)) * 100;
  const all =
    clarityPct === null ? language : language * (1 - CLARITY_SHARE) + clarityPct * CLARITY_SHARE;
  return Math.round(isOnTopic ? all : Math.min(OFF_TOPIC_CAP, all));
}

/** Share of the given words that the student has worked with since they were given. */
export function scoreOfWords(
  words: readonly HomeworkWord[],
  vocab: ReadonlyArray<{ word: string; lastUsedAt: string | null; ownSentence: string | null }>,
  since: string,
): number {
  const known = new Map(vocab.map((item) => [item.word.toLowerCase(), item]));
  const done = words.filter(({ word }) => {
    const item = known.get(word.toLowerCase());
    return item && (item.ownSentence !== null || (item.lastUsedAt ?? '') > since);
  });
  return words.length === 0 ? 0 : Math.round((done.length / words.length) * 100);
}

/** Something a student finished in the app, which may be somebody's homework. */
export type HomeworkDone =
  | { kind: 'scene'; slug: string; score: number }
  | { kind: 'sound'; ruleId: number; score: number }
  | { kind: 'exam'; exam: string; score: number };

export function isHomework(task: HomeworkTask, done: HomeworkDone): boolean {
  if (task.kind === 'scene') return done.kind === 'scene' && done.slug === task.slug;
  if (task.kind === 'sound') return done.kind === 'sound' && done.ruleId === task.ruleId;
  if (task.kind === 'exam') return done.kind === 'exam' && done.exam === task.exam;
  return false;
}

/** Letters and digits nobody mixes up when a code is read aloud or copied from a board. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;

export const newJoinCode = (randomInt: (max: number) => number): string =>
  Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');

/** What was typed, as a code: capitals, without spaces and dashes. */
export const readJoinCode = (typed: string): string =>
  typed
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);

export interface GroupRecord {
  id: string;
  teacherId: string;
  name: string;
  /** Students join with it. */
  code: string;
  createdAt: string;
}

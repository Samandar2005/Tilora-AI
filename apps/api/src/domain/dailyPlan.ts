import { shiftDateKeyDays } from './cefrProgress.js';
import type { ExamKind } from './exams.js';

export type PlanStepKind = 'level' | 'mistakes' | 'words' | 'sound' | 'talk' | 'exam';

export interface PlanStep {
  kind: PlanStepKind;
  /** How many words or mistakes wait. */
  count?: number;
  /** The sound to practise; without it the step is the reading test. */
  ruleId?: number;
  exam?: 'MULTILEVEL' | 'IELTS';
}

const STEPS_A_DAY = 4;
const REVIEW_AT_ONCE = 10;

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** The exam somebody prepares for; other goals have no mock exam of their own. */
export function examOfGoal(goal: string): 'MULTILEVEL' | 'IELTS' | null {
  if (goal === 'IELTS') return 'IELTS';
  return goal.startsWith('DTM') ? 'MULTILEVEL' : null;
}

/** How many days may pass between two mock exams: fewer as the real one comes closer. */
function daysBetweenMocks(daysToExam: number | null): number {
  if (daysToExam === null || daysToExam < 0) return 14;
  if (daysToExam <= 14) return 3;
  return daysToExam <= 45 ? 7 : 14;
}

export interface PlanInput {
  todayKey: string;
  goal: string;
  examDate: string | null;
  levelTested: boolean;
  turnsSoFar: number;
  dueWords: number;
  dueMistakes: number;
  /** Rated sounds below 80%, weakest first. */
  weakSounds: number[];
  lastMock: { kind: ExamKind; dateKey: string } | null;
}

/**
 * Up to four steps for today, the most useful ones for this learner, in the order to do them.
 * The same input always gives the same plan.
 */
export function buildDailyPlan(input: PlanInput): PlanStep[] {
  const daysToExam = input.examDate ? daysBetween(input.todayKey, input.examDate) : null;
  const exam = examOfGoal(input.goal);
  const isNew = !input.levelTested && input.turnsSoFar < 15;
  const mockIsDue =
    exam !== null &&
    !isNew &&
    (input.lastMock === null ||
      daysBetween(input.lastMock.dateKey, input.todayKey) >= daysBetweenMocks(daysToExam));

  // By how much each step helps; the last ones are left out on a full day
  const byUse: Array<PlanStep | false> = [
    isNew && { kind: 'level' },
    mockIsDue && { kind: 'exam', exam: exam ?? undefined },
    { kind: 'talk' },
    input.dueMistakes > 0 && {
      kind: 'mistakes',
      count: Math.min(REVIEW_AT_ONCE, input.dueMistakes),
    },
    input.dueWords > 0 && { kind: 'words', count: input.dueWords },
    { kind: 'sound', ...(input.weakSounds[0] ? { ruleId: input.weakSounds[0] } : {}) },
  ];
  const order: PlanStepKind[] = ['level', 'mistakes', 'words', 'sound', 'talk', 'exam'];
  return byUse
    .filter((step): step is PlanStep => step !== false)
    .slice(0, STEPS_A_DAY)
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** What the learner has done today, from the counters that exist anyway. */
export interface DoneToday {
  dueWords: number;
  dueMistakes: number;
  mistakesReviewed: number;
  voiceSec: number;
  textTurns: number;
  soundTests: number;
  /** Did a step of a sound's course. */
  soundCourse: boolean;
  examFinished: boolean;
  levelTested: boolean;
}

const TALK_SEC = 20;
const TALK_TEXTS = 3;

export function isStepDone(step: PlanStep, today: DoneToday): boolean {
  switch (step.kind) {
    case 'level':
      return today.levelTested;
    case 'mistakes':
      return today.dueMistakes === 0 || today.mistakesReviewed >= (step.count ?? 1);
    case 'words':
      return today.dueWords === 0;
    case 'sound':
      return today.soundTests > 0 || today.soundCourse;
    case 'talk':
      return today.voiceSec >= TALK_SEC || today.textTurns >= TALK_TEXTS;
    case 'exam':
      return today.examFinished;
  }
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day from today up to two years ahead. */
export function isExamDate(value: string, todayKey: string): boolean {
  return (
    DATE_KEY.test(value) &&
    shiftDateKeyDays(value, 0) === value &&
    value >= todayKey &&
    value <= shiftDateKeyDays(todayKey, 730)
  );
}

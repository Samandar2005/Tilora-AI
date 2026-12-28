import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Prisma, PrismaClient, SessionMode } from '@prisma/client';
import {
  hashPassword,
  normalizeEmail,
  normalizeUsername,
  parseLoginIdentifier,
  verifyPassword,
} from '../auth/passwordAuth.js';
import { cefrLevelToDefaultScore } from '../domain/cefrProgress.js';
import type { PlanStep } from '../domain/dailyPlan.js';
import type { ExamKind, ExamTask } from '../domain/exams.js';
import type { LearnerEvent } from '../domain/learnerEvents.js';
import { mistakeKey, type MistakeSource, type SpottedMistake } from '../domain/mistakes.js';
import type { AccentTarget, UiLang } from '../domain/phonetics.js';
import { chosenVoices, type ChosenVoices } from '../domain/voices.js';
import { SCENARIO_SEEDS } from '../domain/scenarios.js';
import type { MistakeFix } from '../domain/selfCorrection.js';
import { addSoundScore } from '../domain/sounds.js';
import type {
  GroupRecord,
  HomeworkRecord,
  HomeworkResultRecord,
  HomeworkTask,
  SpokenHomework,
} from '../domain/homework.js';
import type { MateFact, MateRecap } from '../domain/mate.js';
import type { OwnSceneRecord, ScenarioRecord } from '../domain/scenes.js';
import type { CourseBest, SoundCourseRecord } from '../domain/soundCourse.js';
import type { Activity } from '../domain/weekReport.js';
import type { ExamAnswer, ExamReport } from '../integrations/examGrader.js';
import type { SimplerLine } from '../integrations/talkHelper.js';
import type { TalkSummary } from '../integrations/talkPartner.js';
import {
  EMPTY_DAILY_USAGE,
  QUOTA_METRICS,
  type DailyUsage,
  type QuotaMetric,
  type QuotaPersistenceAdapter,
} from '../services/quotaGuard.js';

/**
 * Everything that belongs to a learner. `same` tells which rows are about one thing and cannot stand
 * twice for one learner ("one": a single row each), and `worth` which of two such rows stays.
 */
const OWNED_TABLES: ReadonlyArray<{ table: string; same?: string; worth?: string }> = [
  { table: 'ChatThread' },
  { table: 'ConversationSession' },
  { table: 'Subscription' },
  { table: 'OwnScene' },
  { table: 'MateFact' },
  { table: 'ExamAttempt' },
  { table: 'StudyGroup' },
  { table: 'UserVocabWord', same: 'word', worth: 'intervalDays' },
  { table: 'LearnerMistake', same: 'key', worth: 'seenCount' },
  { table: 'PhonemeStat', same: 'ruleId', worth: 'attempts' },
  { table: 'SoundCourse', same: 'ruleId', worth: 'updatedAt' },
  { table: 'DailyQuota', same: 'dateKey' },
  { table: 'DailyPlan', same: 'dateKey' },
  { table: 'GroupMember', same: 'groupId' },
  { table: 'HomeworkResult', same: 'homeworkId', worth: 'score' },
  { table: 'UserMemoryProfile', same: 'one', worth: 'analyzedTurnsCount' },
  { table: 'WaitlistEntry', same: 'one' },
];

export interface UserRecord {
  id: string;
  telegramId: bigint | null;
  username: string | null;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  cefrLevel: string;
  cefrScore: number;
  learningGoal: string;
  region: string | null;
  currentStreak: number;
  lastActiveDate: string | null;
  totalXp: number;
  sessionsCount: number;
  avgIntelligibility: number;
  isPro: boolean;
  /** Signs in with a username or email; accounts that only use Telegram have no password. */
  hasPassword: boolean;
  sessionVersion: number;
  /** Day of the exam or interview the learner prepares for. */
  examDate: string | null;
  levelTestedAt: string | null;
  /** Tashkent hour of the daily Telegram reminder; `null` unless the learner asked for one. */
  reminderHour: number | null;
  /** The partner they talked to last, or empty. */
  partner: string;
  /** Voices other than the usual ones, see `voices.ts`. */
  voices: ChosenVoices;
}

/** What deciding on a session or a password needs to know about an account. */
export interface AccountAuthState {
  passwordHash: string | null;
  sessionVersion: number;
}

export interface ChatTurnRecord {
  /** Role-plays: goals reached by the end of the saved lines. */
  goalsDone?: string[];
  /** Said in a live talk, where single sentences are not analysed. */
  live?: boolean;
  /** Where a line for the Uzbek companion came from, when it was not the app. */
  via?: 'bot';
  id: string;
  createdAt: string;
  heardText: string;
  intendedEnglish: string;
  betterVariant: string;
  upgradeReasonUz: string;
  alternativeVariants?: Array<{ style: string; english: string }>;
  pinpointFixes?: Array<{ word: string; wrong_part: string; how_to_fix_uz: string }>;
  mistakes?: SpottedMistake[];
  words?: Array<{
    word: string;
    score: number;
    color: 'green' | 'yellow' | 'red';
    uz_rule_id: number | null;
    tip_localized: string;
    /** The sound that slipped and the one heard instead, when that was measured. */
    sound?: { expected: string; heard: string };
  }>;
  spokenFeedbackLocalized?: string;
  nativeDemoPhrase?: string;
  aiReply: string;
  nextReplyIdeas?: Array<{ label_localized: string; english: string; level: string }>;
  /** How the mistake of this turn ended; missing while nobody has tried. */
  fix?: MistakeFix;
  /** The rule the partner's line asks for, see `rulePractice.ts`. */
  practises?: string;
  /** The partner's line in easier words, once the learner has asked for it. */
  simpler?: SimplerLine;
  /** What the learner was told to say after "how do I say this?". */
  givenPhrases?: string[];
  turnStatus: 'needs_repair' | 'fixed_and_continue' | 'continue_chat';
  retryTarget: string;
  /** `null` when the pronunciation was not rated: typed, or the AI only got the words. */
  intelligibilityPct: number | null;
  /** Level this turn showed, or empty when it could not be told. */
  cefr: string;
  latencyMs?: number;
  typed?: boolean;
}

/** `mate` is a talk in Uzbek with the companion, see `domain/mate.ts`. */
export type ThreadKind = 'live_coach' | 'roleplay' | 'mate';

export interface ChatThreadRecord {
  id: string;
  userId: string;
  kind: ThreadKind;
  title: string;
  contextPreset: string;
  customContext: string;
  /** Who the talk is with, see `partners.ts`. Empty in role-plays and in older talks. */
  partner: string;
  targetAccent: AccentTarget;
  pendingRepair: string;
  upgradesCount: number;
  repairsFixedCount: number;
  avgIntelligibility: number;
  latestCefr: string;
  turnsJson: ChatTurnRecord[];
  historyJson: Array<{ role: 'user' | 'ai'; text: string }>;
  summary: TalkSummary | null;
  /** The look back on a talk with the companion, which has no summary. */
  recap: MateRecap | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertChatThreadInput {
  id?: string;
  userId: string;
  kind?: ThreadKind;
  title?: string;
  contextPreset?: string;
  customContext?: string;
  partner?: string;
  targetAccent?: AccentTarget;
  pendingRepair?: string;
  upgradesCount?: number;
  repairsFixedCount?: number;
  avgIntelligibility?: number;
  latestCefr?: string;
  turnsJson?: ChatTurnRecord[];
  historyJson?: Array<{ role: 'user' | 'ai'; text: string }>;
  summary?: TalkSummary;
  recap?: MateRecap;
}

export interface CreateLocalAccountParams {
  username: string;
  email?: string | null;
  displayName: string;
  password: string;
  uiLang?: UiLang;
  targetAccent?: AccentTarget;
  learningGoal?: string;
  avatarUrl?: string | null;
  isPro?: boolean;
}

export interface SeedProAccountParams {
  username: string;
  email?: string | null;
  displayName: string;
  password: string;
  uiLang?: UiLang;
  cefrLevel?: string;
  cefrScore?: number;
}

export interface UserProfilePatch {
  displayName?: string;
  avatarUrl?: string | null;
  uiLang?: UiLang;
  targetAccent?: AccentTarget;
  learningGoal?: string;
  cefrLevel?: string;
  cefrScore?: number;
  currentStreak?: number;
  lastActiveDate?: string | null;
  totalXp?: number;
  sessionsCount?: number;
  avgIntelligibility?: number;
  examDate?: string | null;
  levelTestedAt?: string;
  reminderHour?: number | null;
  partner?: string;
  voices?: ChosenVoices;
}

export interface PhonemeStatRecord {
  ruleId: number;
  attempts: number;
  avgScore: number;
  lastScore: number | null;
}


export interface VocabExampleSentence {
  english: string;
  localized: string;
}

export interface UserVocabWordRecord {
  id: string;
  userId: string;
  assignedDate: string;
  word: string;
  ipa: string;
  partOfSpeech: string;
  cefrLevel: string;
  topic: string;
  meaningLocalized: string;
  /** From the daily set, or added by the learner. */
  source: 'daily' | 'own';
  examplesJson: VocabExampleSentence[];
  /** The learner's own sentence with the word, once it was checked. */
  ownSentence: string | null;
  status: 'new' | 'learning' | 'mastered';
  usageCountInChat: number;
  targetUseCount: number;
  easeFactor: number;
  intervalDays: number;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertVocabWordInput {
  id?: string;
  userId: string;
  assignedDate: string;
  word: string;
  ipa?: string;
  partOfSpeech?: string;
  cefrLevel?: string;
  topic?: string;
  meaningLocalized: string;
  source?: 'daily' | 'own';
  examplesJson?: VocabExampleSentence[];
  ownSentence?: string;
  status?: 'new' | 'learning' | 'mastered';
  usageCountInChat?: number;
  targetUseCount?: number;
  easeFactor?: number;
  intervalDays?: number;
  lastUsedAt?: string | null;
}

export interface UserMemoryProfileRecord {
  userId: string;
  personaSummary: string;
  knownFacts: string[];
  strengths: string[];
  weaknesses: string[];
  recurringInterests: string[];
  recommendedFocus: string[];
  coachDirective: string;
  summaryLocalized: string;
  /** What the learner deleted or corrected; the AI must not write it again. */
  forgotten: string[];
  /** What is coming up in the learner's life, and what has just been. */
  events: LearnerEvent[];
  analyzedTurnsCount: number;
  lastAnalyzedAt: string | null;
  updatedAt: string;
}

export interface UpsertMemoryProfileInput {
  userId: string;
  personaSummary: string;
  knownFacts: string[];
  strengths: string[];
  weaknesses: string[];
  recurringInterests: string[];
  recommendedFocus: string[];
  coachDirective: string;
  summaryLocalized: string;
  /** Kept as it is when left out. */
  forgotten?: string[];
  events?: LearnerEvent[];
  analyzedTurnsCount: number;
  lastAnalyzedAt?: string | null;
}

export interface ConversationSessionInput {
  userId: string;
  mode: SessionMode;
  scenarioSlug?: string | null;
  llmProvider: string;
  accentProvider: string;
  activeSpeechSec: number;
  overallScore?: number | null;
  examBandScore?: string | null;
  feedbackJson?: unknown;
}

export interface ExamAttemptSummary {
  id: string;
  userId: string;
  kind: ExamKind;
  setId: string;
  score: number | null;
  cefr: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface ExamAttemptRecord extends ExamAttemptSummary {
  /** The questions as they were asked: sets may change later. */
  tasks: ExamTask[];
  answers: ExamAnswer[];
  report: ExamReport | null;
}

export interface LearnerMistakeRecord extends SpottedMistake {
  id: string;
  source: MistakeSource;
  /** How often it was made. */
  seenCount: number;
  status: 'new' | 'learning' | 'mastered';
  easeFactor: number;
  intervalDays: number;
  /** Last review, named as in the word list: both follow one schedule. */
  lastUsedAt: string | null;
  createdAt: string;
}

export type MistakeReviewPatch = Pick<
  LearnerMistakeRecord,
  'easeFactor' | 'intervalDays' | 'lastUsedAt' | 'status'
>;

/** Single words are kept in lower case; a phrase stays as it is written ("I'm afraid not"). */
const vocabKey = (word: string): string => {
  const clean = word.trim().replace(/\s+/g, ' ');
  return clean.includes(' ') ? clean : clean.toLowerCase();
};

export interface TiloraStore extends QuotaPersistenceAdapter {
  upsertTelegramUser(params: {
    telegramId: bigint;
    uiLang?: UiLang;
    displayName?: string;
    username?: string;
  }): Promise<UserRecord>;
  createLocalAccount(params: CreateLocalAccountParams): Promise<UserRecord>;
  authenticateLocalAccount(identifier: string, password: string): Promise<UserRecord | null>;
  ensureSeededProAccount(params: SeedProAccountParams): Promise<UserRecord>;
  updateUserProfile(userId: string, patch: UserProfilePatch): Promise<UserRecord | null>;
  getUserById(userId: string): Promise<UserRecord | null>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  /** `null` when the account does not exist (any more). */
  getAuthState(userId: string): Promise<AccountAuthState | null>;
  /**
   * Sets a password and ends every earlier session. Returns `null` when `sessionVersion` is no
   * longer current, so the same reset link cannot be used twice at the same moment.
   */
  setPassword(userId: string, password: string, sessionVersion: number): Promise<UserRecord | null>;
  setEmail(userId: string, email: string): Promise<UserRecord | null>;
  /** Deletes the account with everything that belongs to it. */
  deleteUser(userId: string): Promise<boolean>;
  /**
   * Makes one account of two: `into` gets the Telegram of `from` and everything that belongs to it, and
   * `from` is gone. Of two rows about the same thing the one with more behind it stays.
   */
  joinAccounts(fromId: string, intoId: string): Promise<UserRecord | null>;
  setUserPro?(userId: string, isPro: boolean): Promise<void> | void;
  listScenarios(mode?: SessionMode): Promise<ScenarioRecord[]>;
  getScenarioBySlug(slug: string): Promise<ScenarioRecord | null>;
  listPhonemeStats(userId: string): Promise<PhonemeStatRecord[]>;
  upsertPhonemeStat(userId: string, ruleId: number, score: number): Promise<void>;
  createConversationSession(input: ConversationSessionInput): Promise<{ id: string }>;
  listChatThreads(
    userId: string,
    kind?: ThreadKind,
    limit?: number,
  ): Promise<ChatThreadRecord[]>;
  getChatThread(userId: string, threadId: string): Promise<ChatThreadRecord | null>;
  upsertChatThread(input: UpsertChatThreadInput): Promise<ChatThreadRecord>;
  deleteChatThread(userId: string, threadId: string): Promise<boolean>;
  listVocabWords(userId: string, assignedDate?: string): Promise<UserVocabWordRecord[]>;
  getVocabWordById(userId: string, wordId: string): Promise<UserVocabWordRecord | null>;
  upsertVocabWord(input: UpsertVocabWordInput): Promise<UserVocabWordRecord>;
  incrementVocabUsageInChat(
    userId: string,
    wordIds: string[],
  ): Promise<UserVocabWordRecord[]>;
  getLearnerMemoryProfile(userId: string): Promise<UserMemoryProfileRecord | null>;
  upsertLearnerMemoryProfile(
    input: UpsertMemoryProfileInput,
  ): Promise<UserMemoryProfileRecord>;
  addWaitlistEntry(params: {
    userId: string;
    desiredPlan: string;
    note?: string;
  }): Promise<{ id: string; totalCount: number }>;
  /** Adds a mistake, or counts it once more and brings it back into the review. */
  noteMistake(
    userId: string,
    mistake: SpottedMistake & { source: MistakeSource },
  ): Promise<LearnerMistakeRecord>;
  /** Newest first. */
  listMistakes(userId: string): Promise<LearnerMistakeRecord[]>;
  updateMistake(
    userId: string,
    id: string,
    patch: MistakeReviewPatch,
  ): Promise<LearnerMistakeRecord | null>;
  deleteMistake(userId: string, id: string): Promise<boolean>;
  /** Drops the oldest entries beyond `max`, learned ones first. */
  trimMistakes(userId: string, max: number): Promise<void>;
  getDailyPlan(userId: string, dateKey: string): Promise<PlanStep[] | null>;
  /** Saves the first plan of a day; when two requests make one, both get the one that was saved. */
  saveDailyPlan(userId: string, dateKey: string, steps: PlanStep[]): Promise<PlanStep[]>;
  /** Telegram learners whose reminder falls into these hours and has not gone out today. */
  listDueReminders(
    when: { from: number; to: number; todayKey: string },
    limit: number,
  ): Promise<UserRecord[]>;
  /** Marks today's reminder as sent. Only the first caller of a day gets `true`. */
  claimReminder(userId: string, todayKey: string): Promise<boolean>;
  /** A teacher's groups, oldest first. */
  listGroups(teacherId: string): Promise<Array<GroupRecord & { studentsCount: number }>>;
  getGroup(id: string): Promise<GroupRecord | null>;
  getGroupByCode(code: string): Promise<GroupRecord | null>;
  createGroup(teacherId: string, name: string, code: string): Promise<GroupRecord>;
  updateGroup(id: string, patch: { name?: string; code?: string }): Promise<GroupRecord>;
  deleteGroup(id: string): Promise<void>;
  listMembers(groupId: string): Promise<UserRecord[]>;
  /** Groups a student has joined. */
  listMemberships(userId: string): Promise<Array<GroupRecord & { teacherName: string }>>;
  addMember(groupId: string, userId: string): Promise<void>;
  removeMember(groupId: string, userId: string): Promise<boolean>;
  /** Homework of some groups, by its last day. */
  listHomework(groupIds: readonly string[]): Promise<HomeworkRecord[]>;
  getHomework(id: string): Promise<HomeworkRecord | null>;
  createHomework(input: Omit<HomeworkRecord, 'id' | 'createdAt'>): Promise<HomeworkRecord>;
  deleteHomework(id: string): Promise<void>;
  listHomeworkResults(
    homeworkIds: readonly string[],
    userId?: string,
  ): Promise<HomeworkResultRecord[]>;
  /** Counts an attempt and keeps the best one. Returns what is kept. */
  saveHomeworkResult(
    input: Pick<HomeworkResultRecord, 'homeworkId' | 'userId' | 'score' | 'detail'>,
  ): Promise<HomeworkResultRecord>;
  /** Scenes the learner made, newest first. */
  listOwnScenes(userId: string): Promise<OwnSceneRecord[]>;
  getOwnScene(userId: string, id: string): Promise<OwnSceneRecord | null>;
  createOwnScene(
    userId: string,
    input: Pick<OwnSceneRecord, 'request' | 'scene'>,
  ): Promise<OwnSceneRecord>;
  deleteOwnScene(userId: string, id: string): Promise<boolean>;

  /** What the Uzbek companion has been told, newest first. */
  listMateFacts(userId: string): Promise<MateFact[]>;
  addMateFacts(
    userId: string,
    facts: ReadonlyArray<Pick<MateFact, 'text' | 'date'>>,
  ): Promise<MateFact[]>;
  /** Deletes the given ones, or all of them. Returns how many are gone. */
  deleteMateFacts(userId: string, ids?: readonly string[]): Promise<number>;
  /** Courses of single sounds the learner has begun. */
  listSoundCourses(userId: string): Promise<SoundCourseRecord[]>;
  saveSoundCourse(userId: string, ruleId: number, best: CourseBest): Promise<void>;
  /** Practice since a moment, oldest first. */
  listActivity(userId: string, since: Date): Promise<Activity[]>;
  createExamAttempt(input: {
    userId: string;
    kind: ExamKind;
    setId: string;
    tasks: ExamTask[];
  }): Promise<ExamAttemptRecord>;
  getExamAttempt(userId: string, id: string): Promise<ExamAttemptRecord | null>;
  /** Newest first. */
  listExamAttempts(userId: string, limit?: number): Promise<ExamAttemptSummary[]>;
  /** Answers arrive side by side: each is a row of its own, and a repeated one replaces itself. */
  saveExamAnswer(userId: string, attemptId: string, answer: ExamAnswer): Promise<void>;
  finishExamAttempt(
    userId: string,
    id: string,
    result: { report: ExamReport; score: number; cefr: string },
  ): Promise<ExamAttemptRecord | null>;
  getWaitlistCount(): Promise<number>;
}

function conflictError(message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = 409;
  return err;
}

const EMAIL_TAKEN = 'Bu email boshqa akkauntga ulangan.';

/** Learned entries first, then by age: the order in which a full notebook lets go of them. */
function oldestFirst<T extends { status: string; createdAt: string }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      Number(b.status === 'mastered') - Number(a.status === 'mastered') ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

/**
 * PostgreSQL-backed store via Prisma Client.
 */
const groupOf = (row: {
  id: string;
  teacherId: string;
  name: string;
  code: string;
  createdAt: Date;
}): GroupRecord => ({
  id: row.id,
  teacherId: row.teacherId,
  name: row.name,
  code: row.code,
  createdAt: row.createdAt.toISOString(),
});
const homeworkOf = (row: {
  id: string;
  groupId: string;
  taskJson: Prisma.JsonValue;
  note: string;
  dueDate: string;
  createdAt: Date;
}): HomeworkRecord => ({
  id: row.id,
  groupId: row.groupId,
  task: row.taskJson as unknown as HomeworkTask,
  note: row.note,
  dueDate: row.dueDate,
  createdAt: row.createdAt.toISOString(),
});
const resultOf = (row: {
  homeworkId: string;
  userId: string;
  score: number;
  detailJson: Prisma.JsonValue;
  attempts: number;
  submittedAt: Date;
}): HomeworkResultRecord => ({
  homeworkId: row.homeworkId,
  userId: row.userId,
  score: row.score,
  detail: row.detailJson as unknown as SpokenHomework | null,
  attempts: row.attempts,
  submittedAt: row.submittedAt.toISOString(),
});

export class PrismaTiloraStore implements TiloraStore {
  constructor(private readonly prisma: PrismaClient) {}

  private mapUser(
    user: {
      id: string;
      telegramId: bigint | null;
      username: string | null;
      email: string | null;
      displayName: string;
      avatarUrl: string | null;
      uiLang: UiLang;
      targetAccent: AccentTarget;
      cefrLevel: string;
      cefrScore: number;
      learningGoal: string;
      region: string | null;
      currentStreak: number;
      lastActiveDate: string | null;
      totalXp: number;
      sessionsCount: number;
      avgIntelligibility: number;
      passwordHash: string | null;
      sessionVersion: number;
      examDate: string | null;
      levelTestedAt: Date | null;
      reminderHour: number | null;
      partner: string;
      voicesJson: Prisma.JsonValue;
    },
    isPro: boolean,
  ): UserRecord {
    return {
      id: user.id,
      telegramId: user.telegramId,
      username: user.username,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      uiLang: user.uiLang,
      targetAccent: user.targetAccent,
      cefrLevel: user.cefrLevel,
      cefrScore: user.cefrScore,
      learningGoal: user.learningGoal,
      region: user.region,
      currentStreak: user.currentStreak,
      lastActiveDate: user.lastActiveDate ?? null,
      totalXp: user.totalXp,
      sessionsCount: user.sessionsCount,
      avgIntelligibility: user.avgIntelligibility,
      isPro,
      hasPassword: user.passwordHash !== null,
      sessionVersion: user.sessionVersion,
      examDate: user.examDate,
      levelTestedAt: user.levelTestedAt?.toISOString() ?? null,
      reminderHour: user.reminderHour,
      partner: user.partner,
      voices: chosenVoices(user.voicesJson),
    };
  }

  private mapVocabWord(row: {
    id: string;
    userId: string;
    assignedDate: string;
    word: string;
    ipa: string;
    partOfSpeech: string;
    cefrLevel: string;
    topic: string;
    meaningLocalized: string;
    source: string;
    examplesJson: Prisma.JsonValue;
    ownSentence: string | null;
    status: string;
    usageCountInChat: number;
    targetUseCount: number;
    easeFactor: number;
    intervalDays: number;
    lastUsedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }): UserVocabWordRecord {
    const status =
      row.status === 'mastered' || row.status === 'learning' ? row.status : 'new';
    return {
      id: row.id,
      userId: row.userId,
      assignedDate: row.assignedDate,
      word: row.word,
      ipa: row.ipa,
      partOfSpeech: row.partOfSpeech,
      cefrLevel: row.cefrLevel,
      topic: row.topic,
      meaningLocalized: row.meaningLocalized,
      source: row.source === 'own' ? 'own' : 'daily',
      examplesJson: Array.isArray(row.examplesJson)
        ? (row.examplesJson as unknown as VocabExampleSentence[])
        : [],
      ownSentence: row.ownSentence,
      status,
      usageCountInChat: row.usageCountInChat,
      targetUseCount: row.targetUseCount,
      easeFactor: row.easeFactor,
      intervalDays: row.intervalDays,
      lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private mapMemoryProfile(row: {
    userId: string;
    personaSummary: string;
    knownFactsJson: Prisma.JsonValue;
    strengthsJson: Prisma.JsonValue;
    weaknessesJson: Prisma.JsonValue;
    recurringInterestsJson: Prisma.JsonValue;
    recommendedFocusJson: Prisma.JsonValue;
    forgottenJson: Prisma.JsonValue;
    eventsJson: Prisma.JsonValue;
    coachDirective: string;
    summaryLocalized: string;
    analyzedTurnsCount: number;
    lastAnalyzedAt: Date | null;
    updatedAt: Date;
  }): UserMemoryProfileRecord {
    const toList = (v: Prisma.JsonValue): string[] =>
      Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : [];
    return {
      userId: row.userId,
      personaSummary: row.personaSummary,
      knownFacts: toList(row.knownFactsJson),
      strengths: toList(row.strengthsJson),
      weaknesses: toList(row.weaknessesJson),
      recurringInterests: toList(row.recurringInterestsJson),
      recommendedFocus: toList(row.recommendedFocusJson),
      forgotten: toList(row.forgottenJson),
      events: row.eventsJson as unknown as LearnerEvent[],
      coachDirective: row.coachDirective,
      summaryLocalized: row.summaryLocalized,
      analyzedTurnsCount: row.analyzedTurnsCount,
      lastAnalyzedAt: row.lastAnalyzedAt ? row.lastAnalyzedAt.toISOString() : null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private mapThread(row: {
    id: string;
    userId: string;
    kind: string;
    title: string;
    contextPreset: string;
    customContext: string;
    partner: string;
    targetAccent: AccentTarget;
    pendingRepair: string;
    upgradesCount: number;
    repairsFixedCount: number;
    avgIntelligibility: number;
    latestCefr: string;
    turnsJson: Prisma.JsonValue;
    historyJson: Prisma.JsonValue;
    summaryJson: Prisma.JsonValue;
    createdAt: Date;
    updatedAt: Date;
  }): ChatThreadRecord {
    return {
      id: row.id,
      userId: row.userId,
      kind: row.kind === 'roleplay' || row.kind === 'mate' ? row.kind : 'live_coach',
      title: row.title,
      contextPreset: row.contextPreset,
      customContext: row.customContext,
      partner: row.partner,
      targetAccent: row.targetAccent,
      pendingRepair: row.pendingRepair,
      upgradesCount: row.upgradesCount,
      repairsFixedCount: row.repairsFixedCount,
      avgIntelligibility: row.avgIntelligibility,
      latestCefr: row.latestCefr,
      turnsJson: Array.isArray(row.turnsJson) ? (row.turnsJson as unknown as ChatTurnRecord[]) : [],
      historyJson: Array.isArray(row.historyJson)
        ? (row.historyJson as unknown as Array<{ role: 'user' | 'ai'; text: string }>)
        : [],
      summary: row.kind === 'mate' ? null : (row.summaryJson as unknown as TalkSummary | null),
      recap: row.kind === 'mate' ? (row.summaryJson as unknown as MateRecap | null) : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async hasActiveSubscription(userId: string): Promise<boolean> {
    const active = await this.prisma.subscription.findFirst({
      where: {
        userId,
        status: 'ACTIVE',
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    return Boolean(active);
  }

  public async upsertTelegramUser(params: {
    telegramId: bigint;
    uiLang?: UiLang;
    displayName?: string;
    username?: string;
  }): Promise<UserRecord> {
    const user = await this.prisma.user.upsert({
      where: { telegramId: params.telegramId },
      create: {
        telegramId: params.telegramId,
        uiLang: params.uiLang ?? 'uz_latn',
        displayName: params.displayName?.trim() || `User ${params.telegramId.toString().slice(-4)}`,
      },
      update: {},
    });

    const isPro = await this.hasActiveSubscription(user.id);
    return this.mapUser(user, isPro);
  }

  public async createLocalAccount(params: CreateLocalAccountParams): Promise<UserRecord> {
    const username = normalizeUsername(params.username);
    if (username.length < 3) {
      throw conflictError('Foydalanuvchi nomi kamida 3 ta belgidan iborat bo‘lishi kerak.');
    }
    const email = params.email ? normalizeEmail(params.email) : null;

    const existing = await this.prisma.user.findFirst({
      where: {
        OR: email ? [{ username }, { email }] : [{ username }],
      },
      select: { id: true },
    });
    if (existing) {
      throw conflictError('Bu foydalanuvchi nomi yoki email allaqachon ro‘yxatdan o‘tgan.');
    }

    const user = await this.prisma.user.create({
      data: {
        username,
        email,
        displayName: params.displayName.trim() || username,
        passwordHash: await hashPassword(params.password),
        avatarUrl: params.avatarUrl ?? null,
        uiLang: params.uiLang ?? 'uz_latn',
        targetAccent: params.targetAccent ?? 'US',
        learningGoal: params.learningGoal ?? 'IELTS',
        cefrLevel: 'A2',
        cefrScore: 35,
      },
    });

    if (params.isPro) {
      await this.setUserPro(user.id, true);
    }

    const isPro = params.isPro || (await this.hasActiveSubscription(user.id));
    return this.mapUser(user, isPro);
  }

  public async authenticateLocalAccount(
    identifier: string,
    password: string,
  ): Promise<UserRecord | null> {
    if (!identifier.trim() || !password) return null;

    const user = await this.prisma.user.findUnique({ where: parseLoginIdentifier(identifier) });
    const passwordOk = await verifyPassword(password, user?.passwordHash);
    if (!user || !passwordOk) return null;

    const isPro = await this.hasActiveSubscription(user.id);
    return this.mapUser(user, isPro);
  }

  public async ensureSeededProAccount(params: SeedProAccountParams): Promise<UserRecord> {
    const username = normalizeUsername(params.username);
    const email = params.email ? normalizeEmail(params.email) : null;
    const existing = await this.prisma.user.findFirst({
      where: {
        OR: email ? [{ username }, { email }] : [{ username }],
      },
    });

    if (existing) {
      await this.setUserPro(existing.id, true);
      return this.mapUser(existing, true);
    }

    const cefrLevel = params.cefrLevel ?? 'B1';
    const cefrScore = params.cefrScore ?? cefrLevelToDefaultScore(cefrLevel);
    const created = await this.prisma.user.create({
      data: {
        username,
        email,
        displayName: params.displayName,
        passwordHash: await hashPassword(params.password),
        uiLang: params.uiLang ?? 'uz_latn',
        cefrLevel,
        cefrScore,
        learningGoal: 'IELTS',
      },
    });
    await this.setUserPro(created.id, true);
    return this.mapUser(created, true);
  }

  public async updateUserProfile(
    userId: string,
    patch: UserProfilePatch,
  ): Promise<UserRecord | null> {
    const existing = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!existing) return null;

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        displayName: patch.displayName?.trim() || undefined,
        avatarUrl: patch.avatarUrl !== undefined ? patch.avatarUrl : undefined,
        uiLang: patch.uiLang ?? undefined,
        targetAccent: patch.targetAccent ?? undefined,
        learningGoal: patch.learningGoal ?? undefined,
        cefrLevel: patch.cefrLevel ?? undefined,
        cefrScore: patch.cefrScore ?? undefined,
        currentStreak: patch.currentStreak ?? undefined,
        lastActiveDate: patch.lastActiveDate !== undefined ? patch.lastActiveDate : undefined,
        totalXp: patch.totalXp ?? undefined,
        sessionsCount: patch.sessionsCount ?? undefined,
        avgIntelligibility: patch.avgIntelligibility ?? undefined,
        examDate: patch.examDate,
        levelTestedAt: patch.levelTestedAt,
        reminderHour: patch.reminderHour,
        partner: patch.partner,
        voicesJson: patch.voices,
      },
    });
    const isPro = await this.hasActiveSubscription(userId);
    return this.mapUser(updated, isPro);
  }

  public async getUserById(userId: string): Promise<UserRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return null;
    const isPro = await this.hasActiveSubscription(user.id);
    return this.mapUser(user, isPro);
  }

  public async findUserByEmail(email: string): Promise<UserRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { email: normalizeEmail(email) } });
    return user ? this.mapUser(user, await this.hasActiveSubscription(user.id)) : null;
  }

  public async getAuthState(userId: string): Promise<AccountAuthState | null> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true, sessionVersion: true },
    });
  }

  public async setPassword(
    userId: string,
    password: string,
    sessionVersion: number,
  ): Promise<UserRecord | null> {
    const { count } = await this.prisma.user.updateMany({
      where: { id: userId, sessionVersion },
      data: { passwordHash: await hashPassword(password), sessionVersion: { increment: 1 } },
    });
    return count > 0 ? this.getUserById(userId) : null;
  }

  public async setEmail(userId: string, email: string): Promise<UserRecord | null> {
    const normalized = normalizeEmail(email);
    const owner = await this.prisma.user.findUnique({
      where: { email: normalized },
      select: { id: true },
    });
    if (owner && owner.id !== userId) throw conflictError(EMAIL_TAKEN);
    try {
      await this.prisma.user.updateMany({ where: { id: userId }, data: { email: normalized } });
    } catch (err) {
      // Someone else took it between the check and the update
      if ((err as { code?: string }).code === 'P2002') throw conflictError(EMAIL_TAKEN);
      throw err;
    }
    return this.getUserById(userId);
  }

  public async deleteUser(userId: string): Promise<boolean> {
    // Every table that refers to a user is declared with ON DELETE CASCADE
    const { count } = await this.prisma.user.deleteMany({ where: { id: userId } });
    return count > 0;
  }

  public async joinAccounts(fromId: string, intoId: string): Promise<UserRecord | null> {
    const isDone = await this.prisma.$transaction(async (tx) => {
      const from = await tx.user.findUnique({ where: { id: fromId } });
      const into = await tx.user.findUnique({ where: { id: intoId } });
      if (!from || !into || fromId === intoId) return false;

      // What was used today by either counts against the one account
      const sums = Object.keys(EMPTY_DAILY_USAGE)
        .map((column) => `"${column}" = i."${column}" + f."${column}"`)
        .join(', ');
      await tx.$executeRawUnsafe(
        `UPDATE "DailyQuota" i SET ${sums} FROM "DailyQuota" f
         WHERE f."userId" = $1 AND i."userId" = $2 AND i."dateKey" = f."dateKey"`,
        fromId,
        intoId,
      );
      // Raw, since an update through the client would make every talk look like one of today
      for (const { table, same, worth } of OWNED_TABLES) {
        if (same) {
          await tx.$executeRawUnsafe(
            `DELETE FROM "${table}" a USING "${table}" b
             WHERE a."userId" IN ($1, $2) AND b."userId" IN ($1, $2) AND a."userId" <> b."userId"
               AND ${same === 'one' ? 'TRUE' : `a."${same}" = b."${same}"`}
               AND (${worth ? `a."${worth}" < b."${worth}" OR (a."${worth}" = b."${worth}" AND a."userId" = $1)` : `a."userId" = $1`})`,
            fromId,
            intoId,
          );
        }
        const owner = table === 'StudyGroup' ? 'teacherId' : 'userId';
        await tx.$executeRawUnsafe(
          `UPDATE "${table}" SET "${owner}" = $2 WHERE "${owner}" = $1`,
          fromId,
          intoId,
        );
      }
      await tx.user.delete({ where: { id: fromId } });
      await tx.user.update({
        where: { id: intoId },
        data: {
          telegramId: into.telegramId ?? from.telegramId,
          lastReminderDate: from.lastReminderDate ?? into.lastReminderDate,
        },
      });
      return true;
    });
    return isDone ? this.getUserById(intoId) : null;
  }

  public async setUserPro(userId: string, isPro: boolean): Promise<void> {
    if (!isPro) {
      await this.prisma.subscription.updateMany({
        where: { userId, status: 'ACTIVE' },
        data: { status: 'CANCELLED' },
      });
      return;
    }

    const active = await this.hasActiveSubscription(userId);
    if (active) return;

    const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    await this.prisma.subscription.create({
      data: {
        userId,
        provider: 'B2B_INVOICE',
        planCode: 'UZ_MONTHLY',
        status: 'ACTIVE',
        expiresAt,
      },
    });
  }

  public async listScenarios(mode?: SessionMode): Promise<ScenarioRecord[]> {
    const rows = await this.prisma.scenario.findMany({
      where: mode ? { mode } : undefined,
      orderBy: { sortOrder: 'asc' },
    });
    return rows.map((r) => ({
      slug: r.slug,
      mode: r.mode,
      cefrTarget: r.cefrTarget,
      isFreeTier: r.isFreeTier,
      sortOrder: r.sortOrder,
      titleJson: r.titleJson as Record<string, string>,
      descriptionJson: r.descriptionJson as Record<string, string>,
      personaPrompt: r.personaPrompt,
      missionTasks: r.missionTasks,
    }));
  }

  public async getScenarioBySlug(slug: string): Promise<ScenarioRecord | null> {
    const r = await this.prisma.scenario.findUnique({ where: { slug } });
    if (!r) return null;
    return {
      slug: r.slug,
      mode: r.mode,
      cefrTarget: r.cefrTarget,
      isFreeTier: r.isFreeTier,
      sortOrder: r.sortOrder,
      titleJson: r.titleJson as Record<string, string>,
      descriptionJson: r.descriptionJson as Record<string, string>,
      personaPrompt: r.personaPrompt,
      missionTasks: r.missionTasks,
    };
  }

  public async listPhonemeStats(userId: string): Promise<PhonemeStatRecord[]> {
    const rows = await this.prisma.phonemeStat.findMany({
      where: { userId },
      orderBy: { ruleId: 'asc' },
    });
    return rows.map((r) => ({
      ruleId: r.ruleId,
      attempts: r.attempts,
      avgScore: r.avgScore,
      lastScore: r.lastScore,
    }));
  }

  public async upsertPhonemeStat(userId: string, ruleId: number, score: number): Promise<void> {
    const where = { userId_ruleId: { userId, ruleId } };
    const next = addSoundScore(await this.prisma.phonemeStat.findUnique({ where }), score);
    await this.prisma.phonemeStat.upsert({
      where,
      create: { userId, ruleId, ...next },
      update: next,
    });
  }

  public async createConversationSession(input: ConversationSessionInput): Promise<{ id: string }> {
    const row = await this.prisma.conversationSession.create({
      data: {
        userId: input.userId,
        mode: input.mode,
        scenarioSlug: input.scenarioSlug ?? null,
        llmProvider: input.llmProvider,
        accentProvider: input.accentProvider,
        activeSpeechSec: input.activeSpeechSec,
        overallScore: input.overallScore ?? null,
        examBandScore: input.examBandScore ?? null,
        feedbackJson: (input.feedbackJson ?? undefined) as Prisma.InputJsonValue | undefined,
      },
      select: { id: true },
    });
    return row;
  }

  public async listChatThreads(
    userId: string,
    kind?: ThreadKind,
    limit = 30,
  ): Promise<ChatThreadRecord[]> {
    const rows = await this.prisma.chatThread.findMany({
      where: { userId, ...(kind ? { kind } : {}) },
      orderBy: { updatedAt: 'desc' },
      take: limit,
    });
    return rows.map((r) => this.mapThread(r));
  }

  public async getChatThread(userId: string, threadId: string): Promise<ChatThreadRecord | null> {
    const row = await this.prisma.chatThread.findFirst({
      where: { id: threadId, userId },
    });
    return row ? this.mapThread(row) : null;
  }

  public async upsertChatThread(input: UpsertChatThreadInput): Promise<ChatThreadRecord> {
    if (input.id) {
      const existing = await this.prisma.chatThread.findFirst({
        where: { id: input.id, userId: input.userId },
      });
      if (existing) {
        const updated = await this.prisma.chatThread.update({
          where: { id: existing.id },
          data: {
            title: input.title ?? existing.title,
            contextPreset: input.contextPreset ?? existing.contextPreset,
            customContext: input.customContext ?? existing.customContext,
            partner: input.partner ?? existing.partner,
            targetAccent: input.targetAccent ?? existing.targetAccent,
            pendingRepair: input.pendingRepair ?? existing.pendingRepair,
            upgradesCount: input.upgradesCount ?? existing.upgradesCount,
            repairsFixedCount: input.repairsFixedCount ?? existing.repairsFixedCount,
            avgIntelligibility: input.avgIntelligibility ?? existing.avgIntelligibility,
            latestCefr: input.latestCefr ?? existing.latestCefr,
            turnsJson: (input.turnsJson ?? existing.turnsJson) as unknown as Prisma.InputJsonValue,
            historyJson: (input.historyJson ??
              existing.historyJson) as unknown as Prisma.InputJsonValue,
            summaryJson: (input.recap ?? input.summary) as unknown as
              | Prisma.InputJsonValue
              | undefined,
          },
        });
        return this.mapThread(updated);
      }
    }

    const created = await this.prisma.chatThread.create({
      data: {
        userId: input.userId,
        kind: input.kind ?? 'live_coach',
        title: input.title?.trim() || 'English Voice Session',
        contextPreset: input.contextPreset ?? 'daily_life',
        customContext: input.customContext ?? '',
        partner: input.partner ?? '',
        targetAccent: input.targetAccent ?? 'US',
        pendingRepair: input.pendingRepair ?? '',
        upgradesCount: input.upgradesCount ?? 0,
        repairsFixedCount: input.repairsFixedCount ?? 0,
        avgIntelligibility: input.avgIntelligibility ?? 0,
        latestCefr: input.latestCefr ?? 'A2',
        turnsJson: (input.turnsJson ?? []) as unknown as Prisma.InputJsonValue,
        historyJson: (input.historyJson ?? []) as unknown as Prisma.InputJsonValue,
      },
    });
    return this.mapThread(created);
  }

  public async deleteChatThread(userId: string, threadId: string): Promise<boolean> {
    const res = await this.prisma.chatThread.deleteMany({
      where: { id: threadId, userId },
    });
    return res.count > 0;
  }

  private mapMistake(row: Prisma.LearnerMistakeGetPayload<object>): LearnerMistakeRecord {
    return {
      id: row.id,
      said: row.said,
      correct: row.correct,
      why: row.why,
      kind: row.kind === 'word' ? 'word' : 'grammar',
      rule: row.rule,
      source: row.source as MistakeSource,
      seenCount: row.seenCount,
      status: row.status === 'mastered' || row.status === 'learning' ? row.status : 'new',
      easeFactor: row.easeFactor,
      intervalDays: row.intervalDays,
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  public async noteMistake(
    userId: string,
    { hint: _hint, ...mistake }: SpottedMistake & { source: MistakeSource },
  ): Promise<LearnerMistakeRecord> {
    const key = mistakeKey(mistake);
    const row = await this.prisma.learnerMistake.upsert({
      where: { userId_key: { userId, key } },
      create: { userId, key, ...mistake },
      update: {
        seenCount: { increment: 1 },
        intervalDays: 1,
        status: 'learning',
        why: mistake.why,
        rule: mistake.rule || undefined,
      },
    });
    return this.mapMistake(row);
  }

  public async listMistakes(userId: string): Promise<LearnerMistakeRecord[]> {
    const rows = await this.prisma.learnerMistake.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapMistake(row));
  }

  public async updateMistake(
    userId: string,
    id: string,
    patch: MistakeReviewPatch,
  ): Promise<LearnerMistakeRecord | null> {
    const { count } = await this.prisma.learnerMistake.updateMany({
      where: { id, userId },
      data: patch,
    });
    if (count === 0) return null;
    return this.mapMistake(await this.prisma.learnerMistake.findUniqueOrThrow({ where: { id } }));
  }

  public async deleteMistake(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.learnerMistake.deleteMany({ where: { id, userId } });
    return count > 0;
  }

  public async trimMistakes(userId: string, max: number): Promise<void> {
    const extra = (await this.prisma.learnerMistake.count({ where: { userId } })) - max;
    if (extra <= 0) return;
    const rows = await this.prisma.learnerMistake.findMany({
      where: { userId },
      select: { id: true, status: true, createdAt: true },
    });
    const ids = oldestFirst(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })))
      .slice(0, extra)
      .map((row) => row.id);
    await this.prisma.learnerMistake.deleteMany({ where: { id: { in: ids } } });
  }

  public async getDailyPlan(userId: string, dateKey: string): Promise<PlanStep[] | null> {
    const row = await this.prisma.dailyPlan.findUnique({
      where: { userId_dateKey: { userId, dateKey } },
    });
    return row && (row.stepsJson as unknown as PlanStep[]);
  }

  public async saveDailyPlan(
    userId: string,
    dateKey: string,
    steps: PlanStep[],
  ): Promise<PlanStep[]> {
    await this.prisma.dailyPlan.createMany({
      data: [{ userId, dateKey, stepsJson: steps as unknown as Prisma.InputJsonValue }],
      skipDuplicates: true,
    });
    return (await this.getDailyPlan(userId, dateKey)) ?? steps;
  }

  public async listGroups(teacherId: string) {
    const rows = await this.prisma.studyGroup.findMany({
      where: { teacherId },
      orderBy: { createdAt: 'asc' },
      include: { _count: { select: { members: true } } },
    });
    return rows.map(({ _count, ...row }) => ({ ...groupOf(row), studentsCount: _count.members }));
  }

  public async getGroup(id: string): Promise<GroupRecord | null> {
    const row = await this.prisma.studyGroup.findUnique({ where: { id } });
    return row && groupOf(row);
  }

  public async getGroupByCode(code: string): Promise<GroupRecord | null> {
    const row = await this.prisma.studyGroup.findUnique({ where: { code } });
    return row && groupOf(row);
  }

  public async createGroup(teacherId: string, name: string, code: string): Promise<GroupRecord> {
    return groupOf(await this.prisma.studyGroup.create({ data: { teacherId, name, code } }));
  }

  public async updateGroup(id: string, patch: { name?: string; code?: string }) {
    return groupOf(await this.prisma.studyGroup.update({ where: { id }, data: patch }));
  }

  public async deleteGroup(id: string): Promise<void> {
    await this.prisma.studyGroup.deleteMany({ where: { id } });
  }

  public async listMembers(groupId: string): Promise<UserRecord[]> {
    const rows = await this.prisma.groupMember.findMany({
      where: { groupId },
      orderBy: { joinedAt: 'asc' },
      include: { user: true },
    });
    return rows.map((row) => this.mapUser(row.user, false));
  }

  public async listMemberships(userId: string) {
    const rows = await this.prisma.groupMember.findMany({
      where: { userId },
      orderBy: { joinedAt: 'asc' },
      include: { group: { include: { teacher: { select: { displayName: true } } } } },
    });
    return rows.map(({ group: { teacher, ...group } }) => ({
      ...groupOf(group),
      teacherName: teacher.displayName,
    }));
  }

  public async addMember(groupId: string, userId: string): Promise<void> {
    await this.prisma.groupMember.createMany({
      data: [{ groupId, userId }],
      skipDuplicates: true,
    });
  }

  public async removeMember(groupId: string, userId: string): Promise<boolean> {
    return (await this.prisma.groupMember.deleteMany({ where: { groupId, userId } })).count > 0;
  }

  public async listHomework(groupIds: readonly string[]): Promise<HomeworkRecord[]> {
    if (groupIds.length === 0) return [];
    const rows = await this.prisma.homework.findMany({
      where: { groupId: { in: [...groupIds] } },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(homeworkOf);
  }

  public async getHomework(id: string): Promise<HomeworkRecord | null> {
    const row = await this.prisma.homework.findUnique({ where: { id } });
    return row && homeworkOf(row);
  }

  public async createHomework(
    input: Omit<HomeworkRecord, 'id' | 'createdAt'>,
  ): Promise<HomeworkRecord> {
    const { task, ...data } = input;
    return homeworkOf(
      await this.prisma.homework.create({
        data: { ...data, taskJson: task as unknown as Prisma.InputJsonValue },
      }),
    );
  }

  public async deleteHomework(id: string): Promise<void> {
    await this.prisma.homework.deleteMany({ where: { id } });
  }

  public async listHomeworkResults(
    homeworkIds: readonly string[],
    userId?: string,
  ): Promise<HomeworkResultRecord[]> {
    if (homeworkIds.length === 0) return [];
    const rows = await this.prisma.homeworkResult.findMany({
      where: { homeworkId: { in: [...homeworkIds] }, userId },
    });
    return rows.map(resultOf);
  }

  public async saveHomeworkResult(
    input: Pick<HomeworkResultRecord, 'homeworkId' | 'userId' | 'score' | 'detail'>,
  ): Promise<HomeworkResultRecord> {
    const { homeworkId, userId, score, detail } = input;
    const where = { homeworkId_userId: { homeworkId, userId } };
    const detailJson = (detail ?? undefined) as Prisma.InputJsonValue | undefined;
    const row = await this.prisma.homeworkResult.upsert({
      where,
      create: { homeworkId, userId, score, detailJson },
      update: { attempts: { increment: 1 } },
    });
    if (row.attempts === 1 || row.score >= score) return resultOf(row);
    // Only a better one replaces it, also when two arrive together
    await this.prisma.homeworkResult.updateMany({
      where: { homeworkId, userId, score: { lt: score } },
      data: { score, detailJson, submittedAt: new Date() },
    });
    return resultOf(await this.prisma.homeworkResult.findUniqueOrThrow({ where }));
  }

  public async listOwnScenes(userId: string): Promise<OwnSceneRecord[]> {
    const rows = await this.prisma.ownScene.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapOwnScene(row));
  }

  public async getOwnScene(userId: string, id: string): Promise<OwnSceneRecord | null> {
    const row = await this.prisma.ownScene.findFirst({ where: { id, userId } });
    return row && this.mapOwnScene(row);
  }

  public async createOwnScene(
    userId: string,
    input: Pick<OwnSceneRecord, 'request' | 'scene'>,
  ): Promise<OwnSceneRecord> {
    const row = await this.prisma.ownScene.create({
      data: {
        userId,
        request: input.request,
        sceneJson: input.scene as unknown as Prisma.InputJsonValue,
      },
    });
    return this.mapOwnScene(row);
  }

  public async deleteOwnScene(userId: string, id: string): Promise<boolean> {
    return (await this.prisma.ownScene.deleteMany({ where: { id, userId } })).count > 0;
  }

  public async listMateFacts(userId: string): Promise<MateFact[]> {
    const rows = await this.prisma.mateFact.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => this.mapMateFact(row));
  }

  public async addMateFacts(
    userId: string,
    facts: ReadonlyArray<Pick<MateFact, 'text' | 'date'>>,
  ): Promise<MateFact[]> {
    const added: MateFact[] = [];
    for (const { text, date } of facts) {
      added.push(this.mapMateFact(await this.prisma.mateFact.create({ data: { userId, text, date } })));
    }
    return added;
  }

  public async deleteMateFacts(userId: string, ids?: readonly string[]): Promise<number> {
    const where = { userId, ...(ids ? { id: { in: [...ids] } } : {}) };
    return (await this.prisma.mateFact.deleteMany({ where })).count;
  }

  private mapMateFact(row: {
    id: string;
    text: string;
    date: string | null;
    createdAt: Date;
  }): MateFact {
    return { id: row.id, text: row.text, date: row.date, createdAt: row.createdAt.toISOString() };
  }

  private mapOwnScene(row: {
    id: string;
    request: string;
    sceneJson: Prisma.JsonValue;
    createdAt: Date;
  }): OwnSceneRecord {
    return {
      id: row.id,
      request: row.request,
      scene: row.sceneJson as unknown as OwnSceneRecord['scene'],
      createdAt: row.createdAt.toISOString(),
    };
  }

  public async listSoundCourses(userId: string): Promise<SoundCourseRecord[]> {
    const rows = await this.prisma.soundCourse.findMany({
      where: { userId },
      orderBy: { ruleId: 'asc' },
    });
    return rows.map((row) => ({
      ruleId: row.ruleId,
      best: row.bestJson as CourseBest,
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  public async saveSoundCourse(userId: string, ruleId: number, best: CourseBest): Promise<void> {
    await this.prisma.soundCourse.upsert({
      where: { userId_ruleId: { userId, ruleId } },
      create: { userId, ruleId, bestJson: best },
      update: { bestJson: best },
    });
  }

  public async listDueReminders(
    when: { from: number; to: number; todayKey: string },
    limit: number,
  ): Promise<UserRecord[]> {
    const rows = await this.prisma.user.findMany({
      where: {
        reminderHour: { gte: when.from, lte: when.to },
        telegramId: { not: null },
        OR: [{ lastReminderDate: null }, { lastReminderDate: { not: when.todayKey } }],
      },
      take: limit,
    });
    return rows.map((row) => this.mapUser(row, false));
  }

  public async claimReminder(userId: string, todayKey: string): Promise<boolean> {
    const { count } = await this.prisma.user.updateMany({
      where: {
        id: userId,
        OR: [{ lastReminderDate: null }, { lastReminderDate: { not: todayKey } }],
      },
      data: { lastReminderDate: todayKey },
    });
    return count === 1;
  }

  public async listActivity(userId: string, since: Date): Promise<Activity[]> {
    const rows = await this.prisma.conversationSession.findMany({
      where: { userId, createdAt: { gte: since } },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true, activeSpeechSec: true, overallScore: true },
    });
    return rows.map((row) => ({
      at: row.createdAt.toISOString(),
      seconds: row.activeSpeechSec,
      clarityPct: row.overallScore,
    }));
  }

  private mapExam(row: Prisma.ExamAttemptGetPayload<{ include: { answers: true } }>): ExamAttemptRecord {
    return {
      id: row.id,
      userId: row.userId,
      kind: row.kind as ExamKind,
      setId: row.setId,
      tasks: row.tasksJson as unknown as ExamTask[],
      answers: row.answers.map((answer) => ({
        taskId: answer.taskId,
        transcript: answer.transcript,
        seconds: answer.seconds,
        rhythm: answer.rhythmJson as unknown as ExamAnswer['rhythm'],
        clarityPct: answer.clarityPct,
      })),
      report: row.reportJson as unknown as ExamReport | null,
      score: row.score,
      cefr: row.cefr,
      startedAt: row.startedAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
    };
  }

  public async createExamAttempt(input: {
    userId: string;
    kind: ExamKind;
    setId: string;
    tasks: ExamTask[];
  }): Promise<ExamAttemptRecord> {
    return this.mapExam(
      await this.prisma.examAttempt.create({
        data: {
          userId: input.userId,
          kind: input.kind,
          setId: input.setId,
          tasksJson: input.tasks as unknown as Prisma.InputJsonValue,
        },
        include: { answers: true },
      }),
    );
  }

  public async getExamAttempt(userId: string, id: string): Promise<ExamAttemptRecord | null> {
    const row = await this.prisma.examAttempt.findFirst({
      where: { id, userId },
      include: { answers: { orderBy: { createdAt: 'asc' } } },
    });
    return row && this.mapExam(row);
  }

  public async listExamAttempts(userId: string, limit = 40): Promise<ExamAttemptSummary[]> {
    const rows = await this.prisma.examAttempt.findMany({
      where: { userId },
      orderBy: { startedAt: 'desc' },
      take: limit,
      omit: { tasksJson: true, reportJson: true },
    });
    return rows.map((row) => ({
      ...row,
      kind: row.kind as ExamKind,
      startedAt: row.startedAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
    }));
  }

  public async saveExamAnswer(
    userId: string,
    attemptId: string,
    answer: ExamAnswer,
  ): Promise<void> {
    if (!(await this.prisma.examAttempt.count({ where: { id: attemptId, userId } }))) return;
    const data = {
      transcript: answer.transcript,
      seconds: answer.seconds,
      rhythmJson: (answer.rhythm ?? undefined) as Prisma.InputJsonValue | undefined,
      clarityPct: answer.clarityPct,
    };
    await this.prisma.examAnswer.upsert({
      where: { attemptId_taskId: { attemptId, taskId: answer.taskId } },
      create: { attemptId, taskId: answer.taskId, ...data },
      update: data,
    });
  }

  public async finishExamAttempt(
    userId: string,
    id: string,
    result: { report: ExamReport; score: number; cefr: string },
  ): Promise<ExamAttemptRecord | null> {
    await this.prisma.examAttempt.updateMany({
      where: { id, userId, finishedAt: null },
      data: {
        reportJson: result.report as unknown as Prisma.InputJsonValue,
        score: result.score,
        cefr: result.cefr,
        finishedAt: new Date(),
      },
    });
    return this.getExamAttempt(userId, id);
  }

  private toDailyUsage(row: DailyUsage | null): DailyUsage {
    const usage = { ...EMPTY_DAILY_USAGE };
    if (row) for (const metric of QUOTA_METRICS) usage[metric] = row[metric];
    return usage;
  }

  public async getDailyQuota(userId: string, dateKey: string): Promise<DailyUsage> {
    return this.toDailyUsage(
      await this.prisma.dailyQuota.findUnique({
        where: { userId_dateKey: { userId, dateKey } },
      }),
    );
  }

  public async incrementDailyUsage(
    userId: string,
    dateKey: string,
    metric: QuotaMetric,
    delta: number,
  ): Promise<DailyUsage> {
    return this.toDailyUsage(
      await this.prisma.dailyQuota.upsert({
        where: { userId_dateKey: { userId, dateKey } },
        create: { userId, dateKey, [metric]: Math.max(0, delta) },
        update: { [metric]: { increment: delta } },
      }),
    );
  }

  public async getTotalUsage(userId: string, metric: QuotaMetric): Promise<number> {
    const { _sum } = await this.prisma.dailyQuota.aggregate({
      where: { userId },
      _sum: { [metric]: true },
    });
    return (_sum as Partial<Record<QuotaMetric, number | null>>)[metric] ?? 0;
  }

  public async addWaitlistEntry(params: {
    userId: string;
    desiredPlan: string;
    note?: string;
  }): Promise<{ id: string; totalCount: number }> {
    const entry = await this.prisma.waitlistEntry.upsert({
      where: { userId: params.userId },
      create: {
        userId: params.userId,
        desiredPlan: params.desiredPlan,
        note: params.note ?? null,
      },
      update: {
        desiredPlan: params.desiredPlan,
        note: params.note ?? null,
      },
      select: { id: true },
    });
    const totalCount = await this.prisma.waitlistEntry.count();
    return { id: entry.id, totalCount };
  }

  public async getWaitlistCount(): Promise<number> {
    return this.prisma.waitlistEntry.count();
  }

  public async listVocabWords(
    userId: string,
    assignedDate?: string,
  ): Promise<UserVocabWordRecord[]> {
    const rows = await this.prisma.userVocabWord.findMany({
      where: { userId, ...(assignedDate ? { assignedDate } : {}) },
      orderBy: [{ assignedDate: 'desc' }, { createdAt: 'asc' }],
    });
    return rows.map((r) => this.mapVocabWord(r));
  }

  public async getVocabWordById(
    userId: string,
    wordId: string,
  ): Promise<UserVocabWordRecord | null> {
    const row = await this.prisma.userVocabWord.findFirst({
      where: { id: wordId, userId },
    });
    return row ? this.mapVocabWord(row) : null;
  }

  public async upsertVocabWord(input: UpsertVocabWordInput): Promise<UserVocabWordRecord> {
    const normWord = vocabKey(input.word);
    const row = await this.prisma.userVocabWord.upsert({
      where: { userId_word: { userId: input.userId, word: normWord } },
      create: {
        userId: input.userId,
        assignedDate: input.assignedDate,
        word: normWord,
        ipa: input.ipa ?? '',
        partOfSpeech: input.partOfSpeech ?? 'noun',
        cefrLevel: input.cefrLevel ?? 'B1',
        topic: input.topic ?? 'general',
        meaningLocalized: input.meaningLocalized,
        source: input.source ?? 'daily',
        examplesJson: (input.examplesJson ?? []) as unknown as Prisma.InputJsonValue,
        ownSentence: input.ownSentence ?? null,
        status: input.status ?? 'new',
        usageCountInChat: input.usageCountInChat ?? 0,
        targetUseCount: input.targetUseCount ?? 3,
        easeFactor: input.easeFactor ?? 2.5,
        intervalDays: input.intervalDays ?? 1,
        lastUsedAt: input.lastUsedAt ? new Date(input.lastUsedAt) : null,
      },
      update: {
        assignedDate: input.assignedDate,
        ipa: input.ipa ?? undefined,
        partOfSpeech: input.partOfSpeech ?? undefined,
        cefrLevel: input.cefrLevel ?? undefined,
        topic: input.topic ?? undefined,
        meaningLocalized: input.meaningLocalized,
        examplesJson:
          input.examplesJson !== undefined
            ? (input.examplesJson as unknown as Prisma.InputJsonValue)
            : undefined,
        ownSentence: input.ownSentence ?? undefined,
        status: input.status ?? undefined,
        usageCountInChat: input.usageCountInChat ?? undefined,
        easeFactor: input.easeFactor ?? undefined,
        intervalDays: input.intervalDays ?? undefined,
        lastUsedAt: input.lastUsedAt ? new Date(input.lastUsedAt) : undefined,
      },
    });
    return this.mapVocabWord(row);
  }

  public async incrementVocabUsageInChat(
    userId: string,
    wordIds: string[],
  ): Promise<UserVocabWordRecord[]> {
    const updated: UserVocabWordRecord[] = [];
    for (const id of wordIds) {
      const existing = await this.prisma.userVocabWord.findFirst({ where: { id, userId } });
      if (!existing) continue;
      const nextCount = existing.usageCountInChat + 1;
      const nextStatus =
        nextCount >= existing.targetUseCount
          ? 'mastered'
          : existing.status === 'new'
            ? 'learning'
            : existing.status;
      const row = await this.prisma.userVocabWord.update({
        where: { id: existing.id },
        data: {
          usageCountInChat: nextCount,
          status: nextStatus,
          lastUsedAt: new Date(),
        },
      });
      updated.push(this.mapVocabWord(row));
    }
    return updated;
  }

  public async getLearnerMemoryProfile(userId: string): Promise<UserMemoryProfileRecord | null> {
    const row = await this.prisma.userMemoryProfile.findUnique({ where: { userId } });
    return row ? this.mapMemoryProfile(row) : null;
  }

  public async upsertLearnerMemoryProfile(
    input: UpsertMemoryProfileInput,
  ): Promise<UserMemoryProfileRecord> {
    const now = input.lastAnalyzedAt ? new Date(input.lastAnalyzedAt) : new Date();
    const row = await this.prisma.userMemoryProfile.upsert({
      where: { userId: input.userId },
      create: {
        userId: input.userId,
        personaSummary: input.personaSummary,
        knownFactsJson: input.knownFacts as unknown as Prisma.InputJsonValue,
        strengthsJson: input.strengths as unknown as Prisma.InputJsonValue,
        weaknessesJson: input.weaknesses as unknown as Prisma.InputJsonValue,
        recurringInterestsJson: input.recurringInterests as unknown as Prisma.InputJsonValue,
        recommendedFocusJson: input.recommendedFocus as unknown as Prisma.InputJsonValue,
        coachDirective: input.coachDirective,
        summaryLocalized: input.summaryLocalized,
        forgottenJson: input.forgotten,
        eventsJson: input.events as unknown as Prisma.InputJsonValue | undefined,
        analyzedTurnsCount: input.analyzedTurnsCount,
        lastAnalyzedAt: now,
      },
      update: {
        personaSummary: input.personaSummary,
        knownFactsJson: input.knownFacts as unknown as Prisma.InputJsonValue,
        strengthsJson: input.strengths as unknown as Prisma.InputJsonValue,
        weaknessesJson: input.weaknesses as unknown as Prisma.InputJsonValue,
        recurringInterestsJson: input.recurringInterests as unknown as Prisma.InputJsonValue,
        recommendedFocusJson: input.recommendedFocus as unknown as Prisma.InputJsonValue,
        coachDirective: input.coachDirective,
        summaryLocalized: input.summaryLocalized,
        forgottenJson: input.forgotten,
        eventsJson: input.events as unknown as Prisma.InputJsonValue | undefined,
        analyzedTurnsCount: input.analyzedTurnsCount,
        lastAnalyzedAt: now,
      },
    });
    return this.mapMemoryProfile(row);
  }
}

/**
 * In-memory TiloraStore used for automated Vitest HTTP tests.
 */
export class InMemoryTiloraStore implements TiloraStore {
  protected readonly users = new Map<string, UserRecord>();
  protected readonly usersByTg = new Map<bigint, string>();
  protected readonly usersByUsername = new Map<string, string>();
  protected readonly usersByEmail = new Map<string, string>();
  protected readonly passwordHashes = new Map<string, string>();
  protected readonly quotas = new Map<string, DailyUsage>();
  protected readonly phonemeStats = new Map<string, PhonemeStatRecord[]>();
  protected readonly sessions: Array<ConversationSessionInput & { id: string; createdAt: string }> =
    [];
  protected readonly chatThreads = new Map<string, ChatThreadRecord>();
  protected readonly vocabWords = new Map<string, UserVocabWordRecord>();
  protected readonly memoryProfiles = new Map<string, UserMemoryProfileRecord>();
  protected readonly exams = new Map<string, ExamAttemptRecord>();
  protected readonly mistakes = new Map<string, LearnerMistakeRecord & { userId: string }>();
  protected readonly plans = new Map<string, PlanStep[]>();
  protected readonly remindedOn = new Map<string, string>();
  protected readonly courses = new Map<string, SoundCourseRecord[]>();
  protected ownScenes: Array<OwnSceneRecord & { userId: string }> = [];
  protected mateFacts: Array<MateFact & { userId: string }> = [];
  protected groups: GroupRecord[] = [];
  protected members: Array<{ groupId: string; userId: string }> = [];
  protected homework: HomeworkRecord[] = [];
  protected homeworkResults: HomeworkResultRecord[] = [];
  protected readonly waitlist = new Map<
    string,
    { id: string; desiredPlan: string; note?: string }
  >();

  protected onMutated(): void {
    // Subclasses (FileBackedTiloraStore) persist state snapshot on mutations.
  }

  public async upsertTelegramUser(params: {
    telegramId: bigint;
    uiLang?: UiLang;
    displayName?: string;
    username?: string;
  }): Promise<UserRecord> {
    const existingId = this.usersByTg.get(params.telegramId);
    if (existingId) {
      const u = this.users.get(existingId);
      if (u) return { ...u };
    }

    const user: UserRecord = {
      id: `usr_${randomUUID().slice(0, 12)}`,
      telegramId: params.telegramId,
      username: params.username ? normalizeUsername(params.username) : null,
      email: null,
      displayName: params.displayName?.trim() || `Learner ${params.telegramId.toString().slice(-4)}`,
      avatarUrl: null,
      uiLang: params.uiLang ?? 'uz_latn',
      targetAccent: 'US',
      cefrLevel: 'A2',
      cefrScore: 35,
      learningGoal: 'IELTS',
      region: null,
      currentStreak: 0,
      lastActiveDate: null,
      totalXp: 0,
      sessionsCount: 0,
      avgIntelligibility: 0,
      isPro: false,
      hasPassword: false,
      sessionVersion: 0,
      examDate: null,
      levelTestedAt: null,
      reminderHour: null,
      partner: '',
      voices: {},
    };
    this.users.set(user.id, user);
    this.usersByTg.set(params.telegramId, user.id);
    this.onMutated();
    return { ...user };
  }

  public async createLocalAccount(params: CreateLocalAccountParams): Promise<UserRecord> {
    const username = normalizeUsername(params.username);
    if (username.length < 3) {
      throw conflictError('Foydalanuvchi nomi kamida 3 ta belgidan iborat bo‘lishi kerak.');
    }
    const email = params.email ? normalizeEmail(params.email) : null;
    const passwordHash = await hashPassword(params.password); // before the check: no await after it

    if (this.usersByUsername.has(username) || (email && this.usersByEmail.has(email))) {
      throw conflictError('Bu foydalanuvchi nomi yoki email allaqachon ro‘yxatdan o‘tgan.');
    }

    const user: UserRecord = {
      id: `usr_${randomUUID().slice(0, 12)}`,
      telegramId: null,
      username,
      email,
      displayName: params.displayName.trim() || username,
      avatarUrl: params.avatarUrl ?? null,
      uiLang: params.uiLang ?? 'uz_latn',
      targetAccent: params.targetAccent ?? 'US',
      cefrLevel: 'A2',
      cefrScore: 35,
      learningGoal: params.learningGoal ?? 'IELTS',
      region: null,
      currentStreak: 0,
      lastActiveDate: null,
      totalXp: 0,
      sessionsCount: 0,
      avgIntelligibility: 0,
      isPro: Boolean(params.isPro),
      hasPassword: true,
      sessionVersion: 0,
      examDate: null,
      levelTestedAt: null,
      reminderHour: null,
      partner: '',
      voices: {},
    };

    this.users.set(user.id, user);
    this.usersByUsername.set(username, user.id);
    if (email) this.usersByEmail.set(email, user.id);
    this.passwordHashes.set(user.id, passwordHash);
    this.onMutated();
    return { ...user };
  }

  public async authenticateLocalAccount(
    identifier: string,
    password: string,
  ): Promise<UserRecord | null> {
    if (!identifier.trim() || !password) return null;

    const login = parseLoginIdentifier(identifier);
    const userId =
      'email' in login
        ? this.usersByEmail.get(login.email)
        : this.usersByUsername.get(login.username);
    const passwordOk = await verifyPassword(password, userId && this.passwordHashes.get(userId));
    if (!userId || !passwordOk) return null;

    const user = this.users.get(userId);
    return user ? { ...user } : null;
  }

  public async ensureSeededProAccount(params: SeedProAccountParams): Promise<UserRecord> {
    const username = normalizeUsername(params.username);
    const email = params.email ? normalizeEmail(params.email) : null;
    const existingId =
      this.usersByUsername.get(username) ?? (email ? this.usersByEmail.get(email) : undefined);

    if (existingId) {
      const existing = this.users.get(existingId);
      if (existing) {
        existing.isPro = true;
        if (!this.passwordHashes.has(existing.id)) {
          this.passwordHashes.set(existing.id, await hashPassword(params.password));
          existing.hasPassword = true;
        }
        this.onMutated();
        return { ...existing };
      }
    }

    const cefrLevel = params.cefrLevel ?? 'B1';
    const cefrScore = params.cefrScore ?? cefrLevelToDefaultScore(cefrLevel);
    const user: UserRecord = {
      id: `usr_pro_${username}`,
      telegramId: null,
      username,
      email,
      displayName: params.displayName,
      avatarUrl: null,
      uiLang: params.uiLang ?? 'uz_latn',
      targetAccent: 'US',
      cefrLevel,
      cefrScore,
      learningGoal: 'IELTS',
      region: null,
      currentStreak: 1,
      lastActiveDate: null,
      totalXp: 120,
      sessionsCount: 0,
      avgIntelligibility: 0,
      isPro: true,
      hasPassword: true,
      sessionVersion: 0,
      examDate: null,
      levelTestedAt: null,
      reminderHour: null,
      partner: '',
      voices: {},
    };

    this.users.set(user.id, user);
    this.usersByUsername.set(username, user.id);
    if (email) this.usersByEmail.set(email, user.id);
    this.passwordHashes.set(user.id, await hashPassword(params.password));
    this.onMutated();
    return { ...user };
  }

  public async updateUserProfile(
    userId: string,
    patch: UserProfilePatch,
  ): Promise<UserRecord | null> {
    const u = this.users.get(userId);
    if (!u) return null;

    if (patch.displayName !== undefined && patch.displayName.trim()) {
      u.displayName = patch.displayName.trim();
    }
    if (patch.avatarUrl !== undefined) u.avatarUrl = patch.avatarUrl;
    if (patch.uiLang !== undefined) u.uiLang = patch.uiLang;
    if (patch.targetAccent !== undefined) u.targetAccent = patch.targetAccent;
    if (patch.learningGoal !== undefined) u.learningGoal = patch.learningGoal;
    if (patch.cefrLevel !== undefined) u.cefrLevel = patch.cefrLevel;
    if (patch.cefrScore !== undefined) u.cefrScore = patch.cefrScore;
    if (patch.currentStreak !== undefined) u.currentStreak = patch.currentStreak;
    if (patch.lastActiveDate !== undefined) u.lastActiveDate = patch.lastActiveDate;
    if (patch.totalXp !== undefined) u.totalXp = patch.totalXp;
    if (patch.sessionsCount !== undefined) u.sessionsCount = patch.sessionsCount;
    if (patch.avgIntelligibility !== undefined) u.avgIntelligibility = patch.avgIntelligibility;
    if (patch.examDate !== undefined) u.examDate = patch.examDate;
    if (patch.levelTestedAt !== undefined) u.levelTestedAt = patch.levelTestedAt;
    if (patch.reminderHour !== undefined) u.reminderHour = patch.reminderHour;
    if (patch.partner !== undefined) u.partner = patch.partner;
    if (patch.voices !== undefined) u.voices = patch.voices;

    this.onMutated();
    return { ...u };
  }

  public async getUserById(userId: string): Promise<UserRecord | null> {
    const u = this.users.get(userId);
    return u ? { ...u } : null;
  }

  public async findUserByEmail(email: string): Promise<UserRecord | null> {
    const userId = this.usersByEmail.get(normalizeEmail(email));
    return userId ? this.getUserById(userId) : null;
  }

  public async getAuthState(userId: string): Promise<AccountAuthState | null> {
    const u = this.users.get(userId);
    if (!u) return null;
    return {
      passwordHash: this.passwordHashes.get(userId) ?? null,
      sessionVersion: u.sessionVersion,
    };
  }

  public async setPassword(
    userId: string,
    password: string,
    sessionVersion: number,
  ): Promise<UserRecord | null> {
    const passwordHash = await hashPassword(password); // before the check: no await after it
    const u = this.users.get(userId);
    if (!u || u.sessionVersion !== sessionVersion) return null;
    this.passwordHashes.set(userId, passwordHash);
    u.hasPassword = true;
    u.sessionVersion += 1;
    this.onMutated();
    return { ...u };
  }

  public async setEmail(userId: string, email: string): Promise<UserRecord | null> {
    const u = this.users.get(userId);
    if (!u) return null;
    const normalized = normalizeEmail(email);
    const owner = this.usersByEmail.get(normalized);
    if (owner && owner !== userId) throw conflictError(EMAIL_TAKEN);
    if (u.email) this.usersByEmail.delete(u.email);
    u.email = normalized;
    this.usersByEmail.set(normalized, userId);
    this.onMutated();
    return { ...u };
  }

  public async deleteUser(userId: string): Promise<boolean> {
    const u = this.users.get(userId);
    if (!u) return false;
    this.users.delete(userId);
    if (u.telegramId !== null) this.usersByTg.delete(u.telegramId);
    if (u.username && this.usersByUsername.get(u.username) === userId) {
      this.usersByUsername.delete(u.username);
    }
    if (u.email) this.usersByEmail.delete(u.email);
    this.passwordHashes.delete(userId);
    this.phonemeStats.delete(userId);
    this.courses.delete(userId);
    this.ownScenes = this.ownScenes.filter((own) => own.userId !== userId);
    this.mateFacts = this.mateFacts.filter((fact) => fact.userId !== userId);
    for (const group of this.groups.filter((item) => item.teacherId === userId)) {
      await this.deleteGroup(group.id);
    }
    this.members = this.members.filter((member) => member.userId !== userId);
    this.homeworkResults = this.homeworkResults.filter((item) => item.userId !== userId);
    this.memoryProfiles.delete(userId);
    this.waitlist.delete(userId);
    for (const [id, thread] of this.chatThreads) {
      if (thread.userId === userId) this.chatThreads.delete(id);
    }
    for (const [id, word] of this.vocabWords) {
      if (word.userId === userId) this.vocabWords.delete(id);
    }
    for (const [id, exam] of this.exams) {
      if (exam.userId === userId) this.exams.delete(id);
    }
    for (const [id, mistake] of this.mistakes) {
      if (mistake.userId === userId) this.mistakes.delete(id);
    }
    for (const key of this.plans.keys()) {
      if (key.startsWith(`${userId}:`)) this.plans.delete(key);
    }
    for (const key of this.quotas.keys()) {
      if (key.startsWith(`${userId}:`)) this.quotas.delete(key);
    }
    for (let i = this.sessions.length - 1; i >= 0; i -= 1) {
      if (this.sessions[i].userId === userId) this.sessions.splice(i, 1);
    }
    this.onMutated();
    return true;
  }

  public async joinAccounts(fromId: string, intoId: string): Promise<UserRecord | null> {
    const from = this.users.get(fromId);
    const into = this.users.get(intoId);
    if (!from || !into || fromId === intoId) return null;

    const move = (rows: Iterable<{ userId: string }>) => {
      for (const row of rows) if (row.userId === fromId) row.userId = intoId;
    };
    /** Rows that cannot stand twice: the one with more behind it stays. */
    const merge = <T>(ours: T[], theirs: T[], keyOf: (row: T) => unknown, worth: (row: T) => number) => {
      const best = new Map(ours.map((row) => [keyOf(row), row]));
      for (const row of theirs) {
        const rival = best.get(keyOf(row));
        if (!rival || worth(row) > worth(rival)) best.set(keyOf(row), row);
      }
      return [...best.values()];
    };
    const mergeMap = <T extends { userId: string }>(
      rows: Map<string, T>,
      keyOf: (row: T) => string,
      worth: (row: T) => number,
    ) => {
      const of = (id: string) => [...rows.values()].filter((row) => row.userId === id);
      const stay = new Set(merge(of(intoId), of(fromId), keyOf, worth));
      for (const [id, row] of [...rows]) {
        if (row.userId !== fromId && row.userId !== intoId) continue;
        if (stay.has(row)) row.userId = intoId;
        else rows.delete(id);
      }
    };

    move(this.chatThreads.values());
    move(this.sessions);
    move(this.exams.values());
    move(this.ownScenes);
    move(this.mateFacts);
    for (const group of this.groups) if (group.teacherId === fromId) group.teacherId = intoId;
    mergeMap(this.vocabWords, (word) => word.word, (word) => word.intervalDays);
    mergeMap(this.mistakes, mistakeKey, (mistake) => mistake.seenCount);
    this.phonemeStats.set(
      intoId,
      merge(
        this.phonemeStats.get(intoId) ?? [],
        this.phonemeStats.get(fromId) ?? [],
        (stat) => stat.ruleId,
        (stat) => stat.attempts,
      ),
    );
    this.courses.set(
      intoId,
      merge(
        this.courses.get(intoId) ?? [],
        this.courses.get(fromId) ?? [],
        (course) => course.ruleId,
        (course) => Object.keys(course.best).length,
      ),
    );
    const others = this.members.filter(({ userId }) => userId !== fromId);
    const joined = this.members.filter(
      ({ userId, groupId }) =>
        userId === fromId &&
        !others.some((member) => member.userId === intoId && member.groupId === groupId),
    );
    this.members = [...others, ...joined.map((member) => ({ ...member, userId: intoId }))];
    const results = (id: string) => this.homeworkResults.filter((item) => item.userId === id);
    const best = merge(results(intoId), results(fromId), (item) => item.homeworkId, (item) => item.score);
    this.homeworkResults = [
      ...this.homeworkResults.filter((item) => item.userId !== fromId && item.userId !== intoId),
      ...best.map((item) => ({ ...item, userId: intoId })),
    ];
    for (const [key, usage] of [...this.quotas]) {
      if (!key.startsWith(`${fromId}:`)) continue;
      const own = `${intoId}:${key.slice(fromId.length + 1)}`;
      const sum = { ...(this.quotas.get(own) ?? EMPTY_DAILY_USAGE) };
      for (const metric of Object.keys(sum) as Array<keyof DailyUsage>) sum[metric] += usage[metric];
      this.quotas.set(own, sum);
    }
    for (const [key, plan] of [...this.plans]) {
      const own = `${intoId}:${key.slice(fromId.length + 1)}`;
      if (key.startsWith(`${fromId}:`) && !this.plans.has(own)) this.plans.set(own, plan);
    }
    const memory = this.memoryProfiles.get(fromId);
    const known = this.memoryProfiles.get(intoId);
    if (memory && (!known || memory.analyzedTurnsCount > known.analyzedTurnsCount)) {
      this.memoryProfiles.set(intoId, { ...memory, userId: intoId });
    }
    const waiting = this.waitlist.get(fromId);
    if (waiting && !this.waitlist.has(intoId)) this.waitlist.set(intoId, waiting);
    const reminded = this.remindedOn.get(fromId);
    if (reminded) this.remindedOn.set(intoId, reminded);

    into.isPro ||= from.isPro;
    const telegramId = into.telegramId ?? from.telegramId;
    await this.deleteUser(fromId);
    into.telegramId = telegramId;
    if (telegramId !== null) this.usersByTg.set(telegramId, intoId);
    this.onMutated();
    return { ...into };
  }

  public setUserPro(userId: string, isPro: boolean): void {
    const u = this.users.get(userId);
    if (u) {
      u.isPro = isPro;
      this.onMutated();
    }
  }

  public async listScenarios(mode?: SessionMode): Promise<ScenarioRecord[]> {
    return SCENARIO_SEEDS.filter((s) => !mode || s.mode === mode).map((s) => ({
      slug: s.slug,
      mode: s.mode,
      cefrTarget: s.cefrTarget,
      isFreeTier: s.isFreeTier,
      sortOrder: s.sortOrder,
      titleJson: { ...s.titleJson },
      descriptionJson: { ...s.descriptionJson },
      personaPrompt: s.personaPrompt,
      missionTasks: s.missionTasks,
    }));
  }

  public async getScenarioBySlug(slug: string): Promise<ScenarioRecord | null> {
    const s = SCENARIO_SEEDS.find((item) => item.slug === slug);
    if (!s) return null;
    return {
      slug: s.slug,
      mode: s.mode,
      cefrTarget: s.cefrTarget,
      isFreeTier: s.isFreeTier,
      sortOrder: s.sortOrder,
      titleJson: { ...s.titleJson },
      descriptionJson: { ...s.descriptionJson },
      personaPrompt: s.personaPrompt,
      missionTasks: s.missionTasks,
    };
  }

  public async listPhonemeStats(userId: string): Promise<PhonemeStatRecord[]> {
    return [...(this.phonemeStats.get(userId) ?? [])];
  }

  public async upsertPhonemeStat(userId: string, ruleId: number, score: number): Promise<void> {
    const list = this.phonemeStats.get(userId) ?? [];
    const found = list.find((item) => item.ruleId === ruleId);
    const next = addSoundScore(found, score);
    if (found) Object.assign(found, next);
    else list.push({ ruleId, ...next });
    this.phonemeStats.set(userId, list);
    this.onMutated();
  }

  public async createConversationSession(input: ConversationSessionInput): Promise<{ id: string }> {
    const id = `ses_${randomUUID().slice(0, 12)}`;
    this.sessions.push({ ...input, id, createdAt: new Date().toISOString() });
    if (this.sessions.length > 500) {
      this.sessions.splice(0, this.sessions.length - 500);
    }
    this.onMutated();
    return { id };
  }

  public async listChatThreads(
    userId: string,
    kind?: ThreadKind,
    limit = 30,
  ): Promise<ChatThreadRecord[]> {
    return Array.from(this.chatThreads.values())
      .filter((t) => t.userId === userId && (!kind || t.kind === kind))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit);
  }

  public async getChatThread(userId: string, threadId: string): Promise<ChatThreadRecord | null> {
    const thread = this.chatThreads.get(threadId);
    if (!thread || thread.userId !== userId) return null;
    return thread;
  }

  public async upsertChatThread(input: UpsertChatThreadInput): Promise<ChatThreadRecord> {
    const now = new Date().toISOString();
    const existing = input.id ? this.chatThreads.get(input.id) : undefined;
    if (existing && existing.userId === input.userId) {
      const updated: ChatThreadRecord = {
        ...existing,
        title: input.title ?? existing.title,
        contextPreset: input.contextPreset ?? existing.contextPreset,
        customContext: input.customContext ?? existing.customContext,
        partner: input.partner ?? existing.partner,
        targetAccent: input.targetAccent ?? existing.targetAccent,
        pendingRepair: input.pendingRepair ?? existing.pendingRepair,
        upgradesCount: input.upgradesCount ?? existing.upgradesCount,
        repairsFixedCount: input.repairsFixedCount ?? existing.repairsFixedCount,
        avgIntelligibility: input.avgIntelligibility ?? existing.avgIntelligibility,
        latestCefr: input.latestCefr ?? existing.latestCefr,
        turnsJson: input.turnsJson ?? existing.turnsJson,
        historyJson: input.historyJson ?? existing.historyJson,
        summary: input.summary ?? existing.summary ?? null,
        recap: input.recap ?? existing.recap ?? null,
        updatedAt: now,
      };
      this.chatThreads.set(updated.id, updated);
      this.onMutated();
      return updated;
    }

    const created: ChatThreadRecord = {
      id: `thr_${randomUUID().slice(0, 12)}`,
      userId: input.userId,
      kind: input.kind ?? 'live_coach',
      title: input.title?.trim() || 'English Voice Session',
      contextPreset: input.contextPreset ?? 'daily_life',
      customContext: input.customContext ?? '',
      partner: input.partner ?? '',
      targetAccent: input.targetAccent ?? 'US',
      pendingRepair: input.pendingRepair ?? '',
      upgradesCount: input.upgradesCount ?? 0,
      repairsFixedCount: input.repairsFixedCount ?? 0,
      avgIntelligibility: input.avgIntelligibility ?? 0,
      latestCefr: input.latestCefr ?? 'A2',
      turnsJson: input.turnsJson ?? [],
      historyJson: input.historyJson ?? [],
      summary: input.summary ?? null,
      recap: input.recap ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.chatThreads.set(created.id, created);
    this.onMutated();
    return created;
  }

  public async deleteChatThread(userId: string, threadId: string): Promise<boolean> {
    const existing = this.chatThreads.get(threadId);
    if (!existing || existing.userId !== userId) return false;
    this.chatThreads.delete(threadId);
    this.onMutated();
    return true;
  }

  public async getDailyQuota(userId: string, dateKey: string): Promise<DailyUsage> {
    return { ...EMPTY_DAILY_USAGE, ...this.quotas.get(`${userId}:${dateKey}`) };
  }

  public async incrementDailyUsage(
    userId: string,
    dateKey: string,
    metric: QuotaMetric,
    delta: number,
  ): Promise<DailyUsage> {
    const key = `${userId}:${dateKey}`;
    const next = { ...EMPTY_DAILY_USAGE, ...this.quotas.get(key) };
    next[metric] = Math.max(0, next[metric] + delta);
    this.quotas.set(key, next);
    this.onMutated();
    return { ...next };
  }

  public async getTotalUsage(userId: string, metric: QuotaMetric): Promise<number> {
    return [...this.quotas]
      .filter(([key]) => key.startsWith(`${userId}:`))
      .reduce((sum, [, usage]) => sum + (usage[metric] ?? 0), 0);
  }

  public async addWaitlistEntry(params: {
    userId: string;
    desiredPlan: string;
    note?: string;
  }): Promise<{ id: string; totalCount: number }> {
    const existing = this.waitlist.get(params.userId);
    const id = existing?.id ?? `wl_${randomUUID().slice(0, 10)}`;
    this.waitlist.set(params.userId, {
      id,
      desiredPlan: params.desiredPlan,
      note: params.note,
    });
    this.onMutated();
    return { id, totalCount: this.waitlist.size };
  }

  public async getWaitlistCount(): Promise<number> {
    return this.waitlist.size;
  }

  public async listVocabWords(
    userId: string,
    assignedDate?: string,
  ): Promise<UserVocabWordRecord[]> {
    return Array.from(this.vocabWords.values())
      .filter((w) => w.userId === userId && (!assignedDate || w.assignedDate === assignedDate))
      .sort((a, b) => {
        if (a.assignedDate !== b.assignedDate) return b.assignedDate.localeCompare(a.assignedDate);
        return a.createdAt.localeCompare(b.createdAt);
      });
  }

  public async getVocabWordById(
    userId: string,
    wordId: string,
  ): Promise<UserVocabWordRecord | null> {
    const found = this.vocabWords.get(wordId);
    if (!found || found.userId !== userId) return null;
    return found;
  }

  public async upsertVocabWord(input: UpsertVocabWordInput): Promise<UserVocabWordRecord> {
    const now = new Date().toISOString();
    const normWord = vocabKey(input.word);
    const existing = Array.from(this.vocabWords.values()).find(
      (w) => w.userId === input.userId && w.word === normWord,
    );

    if (existing) {
      const updated: UserVocabWordRecord = {
        ...existing,
        assignedDate: input.assignedDate || existing.assignedDate,
        ipa: input.ipa ?? existing.ipa,
        partOfSpeech: input.partOfSpeech ?? existing.partOfSpeech,
        cefrLevel: input.cefrLevel ?? existing.cefrLevel,
        topic: input.topic ?? existing.topic,
        meaningLocalized: input.meaningLocalized || existing.meaningLocalized,
        examplesJson: input.examplesJson ?? existing.examplesJson,
        ownSentence: input.ownSentence ?? existing.ownSentence,
        status: input.status ?? existing.status,
        usageCountInChat: input.usageCountInChat ?? existing.usageCountInChat,
        targetUseCount: input.targetUseCount ?? existing.targetUseCount,
        easeFactor: input.easeFactor ?? existing.easeFactor,
        intervalDays: input.intervalDays ?? existing.intervalDays,
        lastUsedAt: input.lastUsedAt !== undefined ? input.lastUsedAt : existing.lastUsedAt,
        updatedAt: now,
      };
      this.vocabWords.set(updated.id, updated);
      this.onMutated();
      return updated;
    }

    const created: UserVocabWordRecord = {
      id: input.id ?? `voc_${randomUUID().slice(0, 12)}`,
      userId: input.userId,
      assignedDate: input.assignedDate,
      word: normWord,
      ipa: input.ipa ?? '',
      partOfSpeech: input.partOfSpeech ?? 'noun',
      cefrLevel: input.cefrLevel ?? 'B1',
      topic: input.topic ?? 'general',
      meaningLocalized: input.meaningLocalized,
      source: input.source ?? 'daily',
      examplesJson: input.examplesJson ?? [],
      ownSentence: input.ownSentence ?? null,
      status: input.status ?? 'new',
      usageCountInChat: input.usageCountInChat ?? 0,
      targetUseCount: input.targetUseCount ?? 3,
      easeFactor: input.easeFactor ?? 2.5,
      intervalDays: input.intervalDays ?? 1,
      lastUsedAt: input.lastUsedAt ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.vocabWords.set(created.id, created);
    this.onMutated();
    return created;
  }

  public async incrementVocabUsageInChat(
    userId: string,
    wordIds: string[],
  ): Promise<UserVocabWordRecord[]> {
    const now = new Date().toISOString();
    const out: UserVocabWordRecord[] = [];
    for (const id of wordIds) {
      const existing = this.vocabWords.get(id);
      if (!existing || existing.userId !== userId) continue;
      const nextCount = existing.usageCountInChat + 1;
      const nextStatus: UserVocabWordRecord['status'] =
        nextCount >= existing.targetUseCount
          ? 'mastered'
          : existing.status === 'new'
            ? 'learning'
            : existing.status;
      const updated: UserVocabWordRecord = {
        ...existing,
        usageCountInChat: nextCount,
        status: nextStatus,
        lastUsedAt: now,
        updatedAt: now,
      };
      this.vocabWords.set(id, updated);
      out.push(updated);
    }
    if (out.length > 0) this.onMutated();
    return out;
  }

  public async getLearnerMemoryProfile(userId: string): Promise<UserMemoryProfileRecord | null> {
    return this.memoryProfiles.get(userId) ?? null;
  }

  public async upsertLearnerMemoryProfile(
    input: UpsertMemoryProfileInput,
  ): Promise<UserMemoryProfileRecord> {
    const now = new Date().toISOString();
    const record: UserMemoryProfileRecord = {
      userId: input.userId,
      personaSummary: input.personaSummary,
      knownFacts: input.knownFacts,
      strengths: input.strengths,
      weaknesses: input.weaknesses,
      recurringInterests: input.recurringInterests,
      recommendedFocus: input.recommendedFocus,
      coachDirective: input.coachDirective,
      summaryLocalized: input.summaryLocalized,
      forgotten: input.forgotten ?? this.memoryProfiles.get(input.userId)?.forgotten ?? [],
      events: input.events ?? this.memoryProfiles.get(input.userId)?.events ?? [],
      analyzedTurnsCount: input.analyzedTurnsCount,
      lastAnalyzedAt: input.lastAnalyzedAt ?? now,
      updatedAt: now,
    };
    this.memoryProfiles.set(input.userId, record);
    this.onMutated();
    return record;
  }

  public async noteMistake(
    userId: string,
    { hint: _hint, ...mistake }: SpottedMistake & { source: MistakeSource },
  ): Promise<LearnerMistakeRecord> {
    const key = mistakeKey(mistake);
    const known = [...this.mistakes.values()].find(
      (item) => item.userId === userId && mistakeKey(item) === key,
    );
    if (known) {
      Object.assign(known, {
        seenCount: known.seenCount + 1,
        intervalDays: 1,
        status: 'learning',
        why: mistake.why,
        rule: mistake.rule || known.rule,
      });
      this.onMutated();
      return { ...known };
    }
    const added = {
      ...mistake,
      userId,
      id: `mst_${randomUUID().slice(0, 12)}`,
      seenCount: 1,
      status: 'new' as const,
      easeFactor: 2.5,
      intervalDays: 1,
      lastUsedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.mistakes.set(added.id, added);
    this.onMutated();
    return { ...added };
  }

  public async listMistakes(userId: string): Promise<LearnerMistakeRecord[]> {
    return [...this.mistakes.values()]
      .filter((item) => item.userId === userId)
      .reverse() // added in the order they were made
      .map(({ userId: _owner, ...mistake }) => mistake);
  }

  public async updateMistake(
    userId: string,
    id: string,
    patch: MistakeReviewPatch,
  ): Promise<LearnerMistakeRecord | null> {
    const mistake = this.mistakes.get(id);
    if (mistake?.userId !== userId) return null;
    Object.assign(mistake, patch);
    this.onMutated();
    return { ...mistake };
  }

  public async deleteMistake(userId: string, id: string): Promise<boolean> {
    if (this.mistakes.get(id)?.userId !== userId) return false;
    this.mistakes.delete(id);
    this.onMutated();
    return true;
  }

  public async trimMistakes(userId: string, max: number): Promise<void> {
    const own = [...this.mistakes.values()].filter((item) => item.userId === userId);
    for (const { id } of oldestFirst(own).slice(0, Math.max(0, own.length - max))) {
      this.mistakes.delete(id);
    }
    this.onMutated();
  }

  public async getDailyPlan(userId: string, dateKey: string): Promise<PlanStep[] | null> {
    return this.plans.get(`${userId}:${dateKey}`) ?? null;
  }

  public async saveDailyPlan(
    userId: string,
    dateKey: string,
    steps: PlanStep[],
  ): Promise<PlanStep[]> {
    const key = `${userId}:${dateKey}`;
    if (!this.plans.has(key)) this.plans.set(key, steps);
    this.onMutated();
    return this.plans.get(key) ?? steps;
  }

  public async listGroups(teacherId: string) {
    return this.groups
      .filter((group) => group.teacherId === teacherId)
      .map((group) => ({
        ...group,
        studentsCount: this.members.filter((member) => member.groupId === group.id).length,
      }));
  }

  public async getGroup(id: string): Promise<GroupRecord | null> {
    const group = this.groups.find((item) => item.id === id);
    return group ? { ...group } : null;
  }

  public async getGroupByCode(code: string): Promise<GroupRecord | null> {
    const group = this.groups.find((item) => item.code === code);
    return group ? { ...group } : null;
  }

  public async createGroup(teacherId: string, name: string, code: string): Promise<GroupRecord> {
    const group = {
      id: `grp_${randomUUID().slice(0, 12)}`,
      teacherId,
      name,
      code,
      createdAt: new Date().toISOString(),
    };
    this.groups.push(group);
    this.onMutated();
    return { ...group };
  }

  public async updateGroup(id: string, patch: { name?: string; code?: string }) {
    const group = this.groups.find((item) => item.id === id);
    if (!group) throw new Error('No such group');
    group.name = patch.name ?? group.name;
    group.code = patch.code ?? group.code;
    this.onMutated();
    return { ...group };
  }

  public async deleteGroup(id: string): Promise<void> {
    const given = this.homework.filter((item) => item.groupId === id).map((item) => item.id);
    this.groups = this.groups.filter((group) => group.id !== id);
    this.members = this.members.filter((member) => member.groupId !== id);
    this.homework = this.homework.filter((item) => item.groupId !== id);
    this.homeworkResults = this.homeworkResults.filter((it) => !given.includes(it.homeworkId));
    this.onMutated();
  }

  public async listMembers(groupId: string): Promise<UserRecord[]> {
    return this.members.flatMap((member) => {
      const user = member.groupId === groupId ? this.users.get(member.userId) : undefined;
      return user ? [{ ...user }] : [];
    });
  }

  public async listMemberships(userId: string) {
    return this.members.flatMap((member) => {
      const group =
        member.userId === userId && this.groups.find((item) => item.id === member.groupId);
      if (!group) return [];
      return [{ ...group, teacherName: this.users.get(group.teacherId)?.displayName ?? '' }];
    });
  }

  public async addMember(groupId: string, userId: string): Promise<void> {
    if (this.members.some((it) => it.groupId === groupId && it.userId === userId)) return;
    this.members.push({ groupId, userId });
    this.onMutated();
  }

  public async removeMember(groupId: string, userId: string): Promise<boolean> {
    const before = this.members.length;
    this.members = this.members.filter((it) => it.groupId !== groupId || it.userId !== userId);
    this.onMutated();
    return this.members.length < before;
  }

  public async listHomework(groupIds: readonly string[]): Promise<HomeworkRecord[]> {
    return structuredClone(
      this.homework
        .filter((item) => groupIds.includes(item.groupId))
        .sort(
          (a, b) => a.dueDate.localeCompare(b.dueDate) || a.createdAt.localeCompare(b.createdAt),
        ),
    );
  }

  public async getHomework(id: string): Promise<HomeworkRecord | null> {
    return structuredClone(this.homework.find((item) => item.id === id) ?? null);
  }

  public async createHomework(
    input: Omit<HomeworkRecord, 'id' | 'createdAt'>,
  ): Promise<HomeworkRecord> {
    const homework = {
      ...structuredClone(input),
      id: `hw_${randomUUID().slice(0, 12)}`,
      createdAt: new Date().toISOString(),
    };
    this.homework.push(homework);
    this.onMutated();
    return structuredClone(homework);
  }

  public async deleteHomework(id: string): Promise<void> {
    this.homework = this.homework.filter((item) => item.id !== id);
    this.homeworkResults = this.homeworkResults.filter((item) => item.homeworkId !== id);
    this.onMutated();
  }

  public async listHomeworkResults(
    homeworkIds: readonly string[],
    userId?: string,
  ): Promise<HomeworkResultRecord[]> {
    return structuredClone(
      this.homeworkResults.filter(
        (item) =>
          homeworkIds.includes(item.homeworkId) && (userId === undefined || item.userId === userId),
      ),
    );
  }

  public async saveHomeworkResult(
    input: Pick<HomeworkResultRecord, 'homeworkId' | 'userId' | 'score' | 'detail'>,
  ): Promise<HomeworkResultRecord> {
    let result = this.homeworkResults.find(
      (item) => item.homeworkId === input.homeworkId && item.userId === input.userId,
    );
    const submittedAt = new Date().toISOString();
    if (!result) {
      result = { ...structuredClone(input), attempts: 1, submittedAt };
      this.homeworkResults.push(result);
    } else {
      result.attempts += 1;
      if (input.score > result.score) Object.assign(result, structuredClone(input), { submittedAt });
    }
    this.onMutated();
    return structuredClone(result);
  }

  public async listOwnScenes(userId: string): Promise<OwnSceneRecord[]> {
    return structuredClone(this.ownScenes.filter((own) => own.userId === userId)).reverse();
  }

  public async getOwnScene(userId: string, id: string): Promise<OwnSceneRecord | null> {
    const own = this.ownScenes.find((item) => item.id === id && item.userId === userId);
    return own ? structuredClone(own) : null;
  }

  public async createOwnScene(
    userId: string,
    input: Pick<OwnSceneRecord, 'request' | 'scene'>,
  ): Promise<OwnSceneRecord> {
    const own = {
      ...structuredClone(input),
      id: `scn_${randomUUID().slice(0, 12)}`,
      userId,
      createdAt: new Date().toISOString(),
    };
    this.ownScenes.push(own);
    this.onMutated();
    return structuredClone(own);
  }

  public async listMateFacts(userId: string): Promise<MateFact[]> {
    return this.mateFacts
      .filter((fact) => fact.userId === userId)
      .map(({ userId: _owner, ...fact }) => fact)
      .reverse();
  }

  public async addMateFacts(
    userId: string,
    facts: ReadonlyArray<Pick<MateFact, 'text' | 'date'>>,
  ): Promise<MateFact[]> {
    const added = facts.map(({ text, date }) => ({
      id: `fact_${randomUUID().slice(0, 12)}`,
      text,
      date,
      createdAt: new Date().toISOString(),
    }));
    this.mateFacts.push(...added.map((fact) => ({ ...fact, userId })));
    if (added.length > 0) this.onMutated();
    return added;
  }

  public async deleteMateFacts(userId: string, ids?: readonly string[]): Promise<number> {
    const before = this.mateFacts.length;
    this.mateFacts = this.mateFacts.filter(
      (fact) => fact.userId !== userId || (ids !== undefined && !ids.includes(fact.id)),
    );
    if (this.mateFacts.length !== before) this.onMutated();
    return before - this.mateFacts.length;
  }

  public async deleteOwnScene(userId: string, id: string): Promise<boolean> {
    const at = this.ownScenes.findIndex((own) => own.id === id && own.userId === userId);
    if (at < 0) return false;
    this.ownScenes.splice(at, 1);
    this.onMutated();
    return true;
  }

  public async listSoundCourses(userId: string): Promise<SoundCourseRecord[]> {
    return structuredClone(this.courses.get(userId) ?? []);
  }

  public async saveSoundCourse(userId: string, ruleId: number, best: CourseBest): Promise<void> {
    const others = (this.courses.get(userId) ?? []).filter((course) => course.ruleId !== ruleId);
    const saved = { ruleId, best: { ...best }, updatedAt: new Date().toISOString() };
    this.courses.set(
      userId,
      [...others, saved].sort((a, b) => a.ruleId - b.ruleId),
    );
    this.onMutated();
  }

  public async listDueReminders(
    when: { from: number; to: number; todayKey: string },
    limit: number,
  ): Promise<UserRecord[]> {
    return [...this.users.values()]
      .filter(
        (user) =>
          user.reminderHour !== null &&
          user.reminderHour >= when.from &&
          user.reminderHour <= when.to &&
          user.telegramId !== null &&
          this.remindedOn.get(user.id) !== when.todayKey,
      )
      .slice(0, limit)
      .map((user) => ({ ...user }));
  }

  public async claimReminder(userId: string, todayKey: string): Promise<boolean> {
    if (this.remindedOn.get(userId) === todayKey) return false;
    this.remindedOn.set(userId, todayKey);
    return true;
  }

  public async listActivity(userId: string, since: Date): Promise<Activity[]> {
    return this.sessions
      .filter((item) => item.userId === userId && Date.parse(item.createdAt) >= since.getTime())
      .map((item) => ({
        at: item.createdAt,
        seconds: item.activeSpeechSec,
        clarityPct: item.overallScore ?? null,
      }));
  }

  public async createExamAttempt(input: {
    userId: string;
    kind: ExamKind;
    setId: string;
    tasks: ExamTask[];
  }): Promise<ExamAttemptRecord> {
    const exam: ExamAttemptRecord = {
      ...structuredClone(input),
      id: `exm_${randomUUID().slice(0, 12)}`,
      answers: [],
      report: null,
      score: null,
      cefr: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };
    this.exams.set(exam.id, exam);
    this.onMutated();
    return structuredClone(exam);
  }

  public async getExamAttempt(userId: string, id: string): Promise<ExamAttemptRecord | null> {
    const exam = this.exams.get(id);
    return exam?.userId === userId ? structuredClone(exam) : null;
  }

  public async listExamAttempts(userId: string, limit = 40): Promise<ExamAttemptSummary[]> {
    return [...this.exams.values()]
      .filter((exam) => exam.userId === userId)
      .reverse() // added in the order they were started
      .slice(0, limit)
      .map(({ tasks: _tasks, answers: _answers, report: _report, ...summary }) => summary);
  }

  public async saveExamAnswer(
    userId: string,
    attemptId: string,
    answer: ExamAnswer,
  ): Promise<void> {
    const exam = this.exams.get(attemptId);
    if (exam?.userId !== userId) return;
    exam.answers = [...exam.answers.filter((a) => a.taskId !== answer.taskId), { ...answer }];
    this.onMutated();
  }

  public async finishExamAttempt(
    userId: string,
    id: string,
    result: { report: ExamReport; score: number; cefr: string },
  ): Promise<ExamAttemptRecord | null> {
    const exam = this.exams.get(id);
    if (exam?.userId !== userId) return null;
    if (!exam.finishedAt) {
      Object.assign(exam, structuredClone(result), { finishedAt: new Date().toISOString() });
      this.onMutated();
    }
    return structuredClone(exam);
  }
}

interface PersistedSnapshot {
  version: number;
  users: Array<Omit<UserRecord, 'telegramId'> & { telegramId: string | null }>;
  passwordHashes: Array<[string, string]>;
  quotas: Array<[string, DailyUsage]>;
  phonemeStats: Array<[string, PhonemeStatRecord[]]>;
  chatThreads: ChatThreadRecord[];
  vocabWords?: UserVocabWordRecord[];
  memoryProfiles?: UserMemoryProfileRecord[];
  exams?: ExamAttemptRecord[];
  mistakes?: Array<LearnerMistakeRecord & { userId: string }>;
  plans?: Array<[string, PlanStep[]]>;
  courses?: Array<[string, SoundCourseRecord[]]>;
  ownScenes?: Array<OwnSceneRecord & { userId: string }>;
  mateFacts?: Array<MateFact & { userId: string }>;
  groups?: GroupRecord[];
  members?: Array<{ groupId: string; userId: string }>;
  homework?: HomeworkRecord[];
  homeworkResults?: HomeworkResultRecord[];
  /** Without what was said: only when, how long and how clear. */
  sessions?: Array<ConversationSessionInput & { id: string; createdAt: string }>;
  waitlist: Array<[string, { id: string; desiredPlan: string; note?: string }]>;
}

/**
 * Disk-backed local store for zero-DB development mode.
 * Persists only user metadata, account profiles, CEFR progress, and text chat threads
 * across server restarts & browser refreshes — NEVER writes audio bytes to disk.
 */
export class FileBackedTiloraStore extends InMemoryTiloraStore {
  private readonly filePath: string;
  private readonly hydrating: boolean;

  constructor(filePath: string) {
    super();
    this.filePath = filePath;
    this.hydrating = true;
    this.loadFromDisk();
    this.hydrating = false;
  }

  private loadFromDisk(): void {
    if (!existsSync(this.filePath)) return;
    try {
      const raw = readFileSync(this.filePath, 'utf8');
      const data = JSON.parse(raw) as PersistedSnapshot;
      const withPassword = new Set((data.passwordHashes ?? []).map(([uid]) => uid));
      for (const u of data.users ?? []) {
        const user: UserRecord = {
          ...u,
          telegramId: u.telegramId ? BigInt(u.telegramId) : null,
          username: u.username ?? null,
          email: u.email ?? null,
          displayName: u.displayName ?? 'Tilora Learner',
          avatarUrl: u.avatarUrl ?? null,
          cefrLevel: u.cefrLevel ?? 'A2',
          cefrScore: typeof u.cefrScore === 'number' ? u.cefrScore : cefrLevelToDefaultScore(u.cefrLevel ?? 'A2'),
          currentStreak: typeof u.currentStreak === 'number' ? u.currentStreak : 0,
          lastActiveDate: u.lastActiveDate ?? null,
          sessionsCount: u.sessionsCount ?? 0,
          avgIntelligibility: u.avgIntelligibility ?? 0,
          hasPassword: withPassword.has(u.id),
          sessionVersion: u.sessionVersion ?? 0,
          examDate: u.examDate ?? null,
          levelTestedAt: u.levelTestedAt ?? null,
          reminderHour: u.reminderHour ?? null,
          partner: u.partner ?? '',
          voices: chosenVoices(u.voices),
        };
        this.users.set(user.id, user);
        if (user.telegramId !== null) this.usersByTg.set(user.telegramId, user.id);
        if (user.username) this.usersByUsername.set(user.username, user.id);
        if (user.email) this.usersByEmail.set(user.email, user.id);
      }
      for (const [uid, hash] of data.passwordHashes ?? []) {
        this.passwordHashes.set(uid, hash);
      }
      for (const [k, q] of data.quotas ?? []) {
        this.quotas.set(k, q);
      }
      for (const [uid, stats] of data.phonemeStats ?? []) {
        this.phonemeStats.set(uid, stats);
      }
      for (const thread of data.chatThreads ?? []) {
        this.chatThreads.set(thread.id, { ...thread, partner: thread.partner ?? '' });
      }
      for (const w of data.vocabWords ?? []) {
        this.vocabWords.set(w.id, { ...w, ownSentence: w.ownSentence ?? null });
      }
      for (const m of data.memoryProfiles ?? []) {
        this.memoryProfiles.set(m.userId, {
          ...m,
          forgotten: m.forgotten ?? [],
          events: m.events ?? [],
        });
      }
      for (const exam of data.exams ?? []) {
        this.exams.set(exam.id, exam);
      }
      for (const mistake of data.mistakes ?? []) {
        this.mistakes.set(mistake.id, mistake);
      }
      for (const [key, steps] of data.plans ?? []) {
        this.plans.set(key, steps);
      }
      for (const [uid, courses] of data.courses ?? []) {
        this.courses.set(uid, courses);
      }
      this.ownScenes = data.ownScenes ?? [];
      this.mateFacts = data.mateFacts ?? [];
      this.groups = data.groups ?? [];
      this.members = data.members ?? [];
      this.homework = data.homework ?? [];
      this.homeworkResults = data.homeworkResults ?? [];
      this.sessions.push(...(data.sessions ?? []));
      for (const [uid, wl] of data.waitlist ?? []) {
        this.waitlist.set(uid, wl);
      }
    } catch {
      // Ignore corrupt snapshot and start cleanly
    }
  }

  protected override onMutated(): void {
    if (this.hydrating) return;
    const snapshot: PersistedSnapshot = {
      version: 1,
      users: Array.from(this.users.values()).map((u) => ({
        ...u,
        telegramId: u.telegramId !== null ? u.telegramId.toString() : null,
      })),
      passwordHashes: Array.from(this.passwordHashes.entries()),
      quotas: Array.from(this.quotas.entries()),
      phonemeStats: Array.from(this.phonemeStats.entries()),
      chatThreads: Array.from(this.chatThreads.values()),
      vocabWords: Array.from(this.vocabWords.values()),
      memoryProfiles: Array.from(this.memoryProfiles.values()),
      exams: Array.from(this.exams.values()),
      mistakes: Array.from(this.mistakes.values()),
      plans: Array.from(this.plans.entries()),
      courses: Array.from(this.courses.entries()),
      ownScenes: this.ownScenes,
      mateFacts: this.mateFacts,
      groups: this.groups,
      members: this.members,
      homework: this.homework,
      homeworkResults: this.homeworkResults,
      sessions: this.sessions.map(({ feedbackJson: _feedback, ...session }) => session),
      waitlist: Array.from(this.waitlist.entries()),
    };

    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
      renameSync(tmpPath, this.filePath);
    } catch {
      // Best-effort local persistence
    }
  }
}

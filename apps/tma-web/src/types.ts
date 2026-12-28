import type { SolidName } from './lib/solidNames.ts';

export type UiLang = 'uz_latn' | 'uz_cyrl' | 'ru' | 'en';
export type AccentTarget = 'US' | 'UK';
export type SessionMode = 'FREE_TALK' | 'ROLEPLAY' | 'DTM_CEFR' | 'IELTS' | 'DISPATCH' | 'VISA';

export interface UserProgressSnapshot {
  previousCefr: string;
  currentCefr: string;
  cefrScore: number;
  levelDelta: number;
  xpEarned: number;
  totalXp: number;
  leveledUp: boolean;
  avgIntelligibility: number;
  sessionsCount: number;
  nextLevel: string | null;
  nextLevelThreshold: number;
  progressWithinLevelPct: number;
  pointsToNextLevel: number;
  currentStreak: number;
  streakIncremented?: boolean;
  lastActiveDate?: string | null;
  practicedToday?: boolean;
}

export interface UserProfile {
  id: string;
  username: string | null;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  uiLang: UiLang;
  targetAccent: AccentTarget;
  cefrLevel: string;
  cefrScore: number;
  learningGoal: string;
  currentStreak: number;
  lastActiveDate?: string | null;
  practicedToday?: boolean;
  totalXp: number;
  sessionsCount: number;
  avgIntelligibility: number;
  isPro: boolean;
  /** False for accounts that only sign in through Telegram. */
  hasPassword: boolean;
  /** Day of the exam or interview the learner prepares for. */
  examDate?: string | null;
  levelTestedAt?: string | null;
  /** Opened in Telegram, so the bot can remind them there. */
  hasTelegram?: boolean;
  /** Hour of the daily reminder (Tashkent time). */
  reminderHour?: number | null;
  /** Who they talked to last. */
  partner?: string;
  voices?: ChosenVoices;
  progress: UserProgressSnapshot;
}

export interface DailyQuota {
  dateKey: string;
  accentTestsUsed: number;
  voiceSecUsed: number;
  accentTestsRemaining: number;
  voiceSecRemaining: number;
  examsRemaining: number;
  /** Seconds of live talk left today, for Pro as well; without Pro those of the free trial. */
  liveSecRemaining: number;
  /** Lines left today with the Uzbek companion. */
  mateTurnsRemaining?: number;
  isPro: boolean;
}

export type MateMode = 'free' | 'opinion' | 'debate';
export type MateSide = 'for' | 'against';
/** How a line of the companion is said; the server knows what that sounds like. */
export type MateTone = string;

/** Somebody to talk to in Uzbek. */
export interface MatePerson {
  id: string;
  name: string;
  about: string;
  voice: 'woman' | 'man';
  thing: SolidName;
  /** About twenty years old. */
  isYoung?: boolean;
}

/** Something the learner has told the companion about themselves. */
export interface MateFact {
  id: string;
  text: string;
  date: string | null;
}

export interface MateLine {
  role: 'user' | 'ai';
  text: string;
}

/** What a talk with the companion is to be. */
export interface MateSetting {
  person: string;
  mode: MateMode;
  side: MateSide;
  topic: string;
}

export interface MateThread extends Omit<MateSetting, 'topic'> {
  id: string;
  title: string;
  lastLine: string;
  updatedAt: string;
}

export interface MateHome {
  /** Who they talked to last. */
  person: string;
  people: MatePerson[];
  question: string;
  opinions: string[];
  debates: string[];
  facts: MateFact[];
  threads: MateThread[];
  quota: DailyQuota;
}

export interface MateRecap {
  summary: string;
  view: string;
  question: string;
  debate: null | {
    marks: Record<'argument' | 'proof' | 'answering' | 'manner', number>;
    total: number;
    best: string;
    weak: string;
    stronger: string;
  };
}

export interface WordAssessment {
  word: string;
  score: number;
  color: 'green' | 'yellow' | 'red';
  uz_rule_id: number | null;
  tip_localized: string;
  /** The sound that slipped and the one heard instead, when that was measured. */
  sound?: { expected: string; heard: string };
}

export interface AccentAnalysisResult {
  intelligibility_pct: number;
  accent_influence: string;
  estimated_cefr: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
  words: WordAssessment[];
  summary_localized: string;
  accentProvider: string;
  latencyMs: number;
}

export interface PhoneticRule {
  id: number;
  code: string;
  ipa: string;
  title: Record<UiLang, string>;
  examples: string[];
  commonMistake: Record<UiLang, string>;
  tip: Record<UiLang, string>;
}

export interface PhonemeStat {
  ruleId: number;
  attempts: number;
  avgScore: number;
  lastScore: number | null;
}

export interface DiagnosticSentence {
  id: number;
  domain: string;
  targetRules: number[];
  text: string;
}

export interface ScenarioItem {
  slug: string;
  mode: SessionMode;
  cefrTarget: string;
  isFreeTier: boolean;
  sortOrder: number;
  titleJson: Record<UiLang, string>;
  descriptionJson: Record<UiLang, string>;
  personaPrompt: string;
  missionTasks: string;
  /** Whose voice the other person has. */
  speaker: Speaker;
  /** The first thing the other person says. */
  opening: string;
  /** What to get done in the talk; exam parts have none. */
  goals: Array<{ id: string; text: Record<UiLang, string> }>;
  phrases: Array<{ english: string; meaning: Record<UiLang, string> }>;
  /** The 3D thing on the card of a scene the learner made. */
  thing: string | null;
  isOwn: boolean;
}

export interface AccentAnalyzeResponse {
  result: AccentAnalysisResult;
  quota: DailyQuota;
  userProgress?: UserProgressSnapshot | null;
}

export interface ChatTurnResponse {
  /** Goals of the scene reached so far. */
  goalsDone?: string[];
  provider: string;
  latencyMs: number;
  responseRaw: string;
  quota: DailyQuota;
  userProgress?: UserProgressSnapshot | null;
}

export interface SpottedMistake {
  said: string;
  correct: string;
  why: string;
  kind: 'grammar' | 'word';
  /** Makes the learner think without telling the answer. Only in talks. */
  hint?: string;
}

/** How the mistake of a turn ended: put right by the learner, or shown. */
export interface MistakeFix {
  by: 'self' | 'shown' | null;
  tries: number;
}

export interface TalkSummary {
  summary: string;
  mistakes: SpottedMistake[];
  phrases: Array<{ english: string; meaning: string }>;
  nextStep: string;
}

export interface Explanation {
  answer: string;
  examples: Array<{ english: string; meaning: string }>;
}

export interface ChatTurnItem {
  /** Role-plays: goals reached by the end of the saved lines. */
  goalsDone?: string[];
  /** Said in a live talk, where single sentences are not analysed. */
  live?: boolean;
  id: string;
  createdAt?: string;
  heardText: string;
  intendedEnglish: string;
  betterVariant: string;
  upgradeReasonUz: string;
  alternativeVariants?: AlternativeVariant[];
  pinpointFixes?: PinpointFix[];
  mistakes?: SpottedMistake[];
  fix?: MistakeFix;
  /** A closer hint after a wrong try. Not kept with the talk. */
  nextHint?: string;
  words?: WordAssessment[];
  spokenFeedbackLocalized?: string;
  nativeDemoPhrase?: string;
  aiReply: string;
  nextReplyIdeas?: NextReplyIdea[];
  /** The partner's line in easier words, once the learner has asked for it. */
  simpler?: SimplerLine;
  turnStatus: LiveTurnStatus;
  retryTarget: string;
  /** Use `clarityOf`: typed turns of older conversations carry a meaningless number here. */
  intelligibilityPct: number | null;
  cefr: string;
  latencyMs?: number;
  /** The learner typed this turn, so it has no pronunciation to score. */
  typed?: boolean;
  /** The partner has answered; the corrections are still on their way. */
  pending?: boolean;
  /** Transient browser RAM blob URL for self-comparison playback; never persisted. */
  userAudioUrl?: string;
}

/** A line of the partner once more, for somebody who did not understand it. */
export interface SimplerLine {
  text: string;
  /** What the first line means, in the learner's language. */
  meaning: string;
  /** What was hard in it. */
  words: Array<{ english: string; meaning: string }>;
}

/** How to say something the learner asked about in their own language. */
export interface HowToSay {
  /** What was understood of the question. */
  heard: string;
  phrases: NextReplyIdea[];
  note: string;
}

/** Somebody to talk to. A thing stands for them; the app shows no faces. */
export interface Partner {
  id: string;
  name: string;
  speaker: Speaker;
  thing: SolidName;
  about: Record<UiLang, string>;
}

/** The first line of a new talk. */
export interface TalkOpening {
  turnId: string;
  text: string;
  ideas: NextReplyIdea[];
  thread: { id: string; partner: string };
  quota: DailyQuota;
}

/** Something with a day in the learner's life that the partners ask about. */
export interface LearnerEvent {
  what: string;
  /** Tashkent day, YYYY-MM-DD. */
  date: string;
}

export interface ChatThreadSummary {
  id: string;
  kind: 'live_coach' | 'roleplay';
  title: string;
  contextPreset: string;
  customContext: string;
  partner?: string;
  targetAccent: AccentTarget;
  pendingRepair: string;
  upgradesCount: number;
  repairsFixedCount: number;
  avgIntelligibility: number;
  latestCefr: string;
  turnsCount: number;
  lastMessagePreview: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatThreadDetail extends Omit<
  ChatThreadSummary,
  'turnsCount' | 'lastMessagePreview'
> {
  userId: string;
  turnsJson: ChatTurnItem[];
  historyJson: Array<{ role: 'user' | 'ai'; text: string }>;
}

export interface WaitlistResult {
  status: string;
  entryId: string;
  totalWaitlistCount: number;
  monetizationTriggerTarget: number;
}

export type LiveTurnStatus = 'needs_repair' | 'fixed_and_continue' | 'continue_chat';

export interface NextReplyIdea {
  label_localized: string;
  english: string;
  level: string;
}

export interface AlternativeVariant {
  style: string;
  english: string;
}

export interface PinpointFix {
  word: string;
  wrong_part: string;
  how_to_fix_uz: string;
}

export interface VocabExampleSentence {
  english: string;
  localized: string;
}

export interface UserVocabWord {
  id: string;
  userId: string;
  assignedDate: string;
  word: string;
  ipa: string;
  partOfSpeech: string;
  cefrLevel: string;
  topic: string;
  meaningLocalized: string;
  source?: 'daily' | 'own';
  examplesJson: VocabExampleSentence[];
  /** The learner's own sentence with the word, once it was checked. */
  ownSentence?: string | null;
  status: 'new' | 'learning' | 'mastered';
  usageCountInChat: number;
  targetUseCount: number;
  easeFactor: number;
  intervalDays: number;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What the teacher says about a sentence the learner made with a word. */
export interface SentenceTry {
  said: string;
  check: {
    usesWord: boolean;
    isRight: boolean;
    correct: string;
    mistakes: SpottedMistake[];
    natural: string | null;
    comment: string;
  };
  word: UserVocabWord;
  quota: DailyQuota;
  userProgress: UserProgressSnapshot | null;
}

/** How a live talk ended, and where it is saved. */
export interface LiveCallEnd {
  reason: 'stop' | 'limit' | 'silence' | 'long' | 'elsewhere' | 'unavailable' | 'pro' | 'lost';
  seconds: number;
  threadId: string | null;
  turnsCount: number;
  goalsDone: string[];
  /** The voice is being listened to; the conversation says a little later how it sounded. */
  isRating: boolean;
  /** What the Uzbek companion has remembered from it. */
  learned?: MateFact[];
  quota: DailyQuota | null;
}

export type Speaker = 'woman' | 'man' | 'woman2' | 'man2' | 'woman3' | 'man3' | 'woman4' | 'man4';

/** A voice that can be chosen, and the speakers who have it: one, or two who share it. */
export interface VoiceChoice {
  speakers: Speaker[];
  about: Record<UiLang, string>;
}

/** The voices a learner has chosen: for `reader`, who reads words, and for partners by their id. */
export type ChosenVoices = Partial<Record<string, Speaker>>;

/** The steps of a sound's course, in their order. */
export type CourseStep = 'listen' | 'tell' | 'word' | 'sentence' | 'talk';

export interface CourseProgress {
  best: Partial<Record<CourseStep, number>>;
  passed: CourseStep[];
}

/** Braces mark the letters that carry the sound: "{th}ink". */
export interface SoundCourseContent {
  ruleId: number;
  pairs: Array<[string, string]>;
  words: string[];
  sentences: string[];
  questions: string[];
}

export interface RatedWord {
  word: string;
  /** How well the practised sound came out; `null` when it is not in this word. */
  score: number | null;
  heard: string | null;
}

export interface CourseTry {
  heard: string;
  words: RatedWord[];
  score: number | null;
  isPassed: boolean;
  progress: CourseProgress;
  quota: DailyQuota;
  userProgress: UserProgressSnapshot | null;
}

export type VocabReviewGrade = 'hard' | 'good' | 'easy';

export interface VocabReviewMeta {
  grade: VocabReviewGrade;
  easeFactor: number;
  intervalDays: number;
  lastUsedAt: string;
  nextReviewDate: string;
  status: UserVocabWord['status'];
}

export interface DailyVocabPayload {
  dateKey: string;
  todayWords: UserVocabWord[];
  dueWords?: UserVocabWord[];
  allWords: UserVocabWord[];
  targetForChat: UserVocabWord[];
  stats: {
    todayCount: number;
    dueTodayCount?: number;
    dailyTarget: number;
    learnedCount: number;
    masteredCount: number;
    totalChatReuses: number;
  };
}

export interface LearnerMemoryProfile {
  userId: string;
  personaSummary: string;
  knownFacts: string[];
  events?: LearnerEvent[];
  strengths: string[];
  weaknesses: string[];
  recurringInterests: string[];
  recommendedFocus: string[];
  coachDirective: string;
  summaryLocalized: string;
  analyzedTurnsCount: number;
  lastAnalyzedAt: string | null;
  updatedAt: string;
}

export type ExamKind = 'MULTILEVEL' | 'IELTS' | 'LEVEL';

export interface ExamTask {
  id: string;
  part: string;
  question: string;
  points?: string[];
  arguments?: { for: string[]; against: string[] };
  pictures?: Array<{ id: string; shows: string }>;
  prepSec: number;
  answerSec: number;
}

export interface ExamAnswer {
  taskId: string;
  transcript: string;
  seconds: number;
  rhythm: { talkSec: number; longPauses: number; wordsPerMin: number | null } | null;
  clarityPct: number | null;
}

export interface ExamReport {
  score: number;
  certificate: 'B1' | 'B2' | 'C1' | null;
  cefr: string;
  marks: Record<string, number> | null;
  criteria: {
    fluency: number;
    vocabulary: number;
    grammar: number;
    pronunciation: number | null;
  } | null;
  clarityPct: number | null;
  pace: {
    talkSec: number;
    allowedSec: number;
    longPauses: number;
    longestPauseSec: number;
    wordsPerMin: number | null;
  };
  summary: string;
  strong: string[];
  improve: Array<{ title: string; advice: string }>;
  mistakes: Array<{
    taskId: string;
    said: string;
    correct: string;
    why: string;
    kind: 'grammar' | 'word';
  }>;
  better: { taskId: string; text: string } | null;
}

export interface ExamSummary {
  id: string;
  kind: ExamKind;
  score: number | null;
  cefr: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface ExamAttempt extends ExamSummary {
  tasks: ExamTask[];
  answers: ExamAnswer[];
  report: ExamReport | null;
}

export interface MistakeEntry {
  id: string;
  said: string;
  correct: string;
  why: string;
  kind: 'grammar' | 'word';
  source: 'talk' | 'exam' | 'scene' | 'sentence';
  seenCount: number;
  status: 'new' | 'learning' | 'mastered';
  easeFactor: number;
  intervalDays: number;
  lastUsedAt: string | null;
  createdAt: string;
  due: boolean;
}

export interface MistakeNotebook {
  mistakes: MistakeEntry[];
  /** Ids for one sitting, the most useful first. */
  toReview: string[];
}

export interface PlanStep {
  kind: 'level' | 'mistakes' | 'words' | 'sound' | 'talk' | 'exam';
  count?: number;
  ruleId?: number;
  exam?: 'MULTILEVEL' | 'IELTS';
  done: boolean;
}

export interface DayPlan {
  dateKey: string;
  steps: PlanStep[];
  dueMistakes: number;
  exam: { date: string; daysLeft: number } | null;
}

export interface WeekReport {
  days: Array<{ dateKey: string; seconds: number }>;
  seconds: number;
  secondsBefore: number;
  activeDays: number;
  turns: number;
  wordsReviewed: number;
  mistakesReviewed: number;
  clarityPct: number | null;
  clarityBefore: number | null;
}

/** What a teacher can give. Every kind is marked by the app itself, 0-100. */
export type HomeworkTask =
  | { kind: 'speak'; question: string }
  | { kind: 'scene'; slug: string }
  | { kind: 'sound'; ruleId: number }
  | { kind: 'exam'; exam: 'MULTILEVEL' | 'IELTS' }
  | { kind: 'words'; words: Array<{ word: string; meaning: string }> };
/** A list of words is sent as it was typed; the server adds the meanings. */
export type HomeworkTaskInput =
  Exclude<HomeworkTask, { kind: 'words' }> | { kind: 'words'; words: string[] };

/** A marked spoken answer. */
export interface SpokenHomework {
  transcript: string;
  /** Out of ten. */
  marks: { content: number; grammar: number; vocabulary: number };
  clarityPct: number | null;
  mistakes: SpottedMistake[];
  comment: string;
}

export interface HomeworkResult {
  /** The best one so far. */
  score: number;
  detail: SpokenHomework | null;
  attempts: number;
  submittedAt: string;
}

export interface GivenHomework {
  id: string;
  groupId: string;
  title: string;
  task: HomeworkTask;
  note: string;
  dueDate: string;
  doneCount: number;
}

/** Homework as the student sees it. */
export interface HomeworkItem extends Omit<GivenHomework, 'doneCount'> {
  groupName: string;
  teacherName: string;
  isLate: boolean;
  result: HomeworkResult | null;
}

export interface HomeworkAnswer extends HomeworkResult {
  userId: string;
  name: string;
}

export interface HomeworkTry {
  score: number;
  detail: SpokenHomework;
  result: HomeworkResult;
  quota: DailyQuota;
  userProgress: UserProgressSnapshot | null;
}

/** A group the user has joined. */
export interface LearningGroup {
  id: string;
  name: string;
  teacherName: string;
}

/** A group the user teaches. */
export interface TeachingGroup {
  id: string;
  name: string;
  code: string;
  /** Opens the bot with the invitation; `null` without a bot. */
  inviteLink: string | null;
  studentsCount?: number;
}

export interface StudentRow {
  userId: string;
  name: string;
  cefrLevel: string;
  weekMinutes: number;
  lastActiveDate: string | null;
  clarityPct: number | null;
  weakRuleId: number | null;
  results: Record<string, { score: number; submittedAt: string; isLate: boolean }>;
  average: number | null;
}

export interface GroupDetail {
  group: TeachingGroup;
  students: StudentRow[];
  homework: GivenHomework[];
}

export interface UsedLearnedWordChip {
  id: string;
  word: string;
  usageCountInChat: number;
}

export interface LiveVoiceAnalysis {
  heard_transcript: string;
  intended_english: string;
  better_native_variant: string;
  upgrade_reason_uz: string;
  alternative_variants: AlternativeVariant[];
  pinpoint_fixes: PinpointFix[];
  /** `null` when nobody listened to the voice. */
  intelligibility_pct: number | null;
  accent_influence: string;
  estimated_cefr: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | null;
  words: WordAssessment[];
  turn_status: LiveTurnStatus;
  retry_target: string;
  ai_partner_reply: string;
  next_reply_ideas: NextReplyIdea[];
  spoken_feedback_localized: string;
  native_demo_phrase: string;
  followup_question_en: string;
  mistakes: SpottedMistake[];
}

/** One line of the answer to a turn, in the order they are sent. */
export type TalkEvent =
  | { type: 'heard'; text: string }
  | {
      type: 'reply';
      turnId: string;
      text: string;
      ideas: NextReplyIdea[];
      thread: {
        id: string;
        title: string;
        partner: string;
        turnsCount: number;
        updatedAt: string;
      };
      quota: DailyQuota;
    }
  | {
      type: 'analysis';
      turnId: string;
      /** `null` when it could not be made; the talk goes on without it. */
      analysis: LiveVoiceAnalysis | null;
      userProgress: UserProgressSnapshot | null;
      usedLearnedWords: UsedLearnedWordChip[];
      /** A rule that used to go wrong and was right this time. */
      practisedRule?: string | null;
    }
  | { type: 'error'; status: number; error: string; message: string };

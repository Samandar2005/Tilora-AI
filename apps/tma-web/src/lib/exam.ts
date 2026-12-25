import type { TranslationPack } from '../i18n/translations.ts';
import type {
  AccentTarget,
  ExamAttempt,
  ExamKind,
  ExamReport,
  ExamTask,
  Speaker,
} from '../types.ts';
import { ApiError, sendExamAnswer, synthesizeSpeechWithMeta } from './apiClient.ts';
import { playAudioBlob, speakBrowserText } from './speechFallback.ts';

/** What to expect in a part, shown before it begins. */
export function partIntro(kind: ExamKind, part: string, t: TranslationPack): string {
  if (kind === 'LEVEL') return t.levelIntro;
  const texts: Record<string, string> =
    kind === 'MULTILEVEL'
      ? { '1.1': t.examMl11, '1.2': t.examMl12, '2': t.examMl2, '3': t.examMl3 }
      : { '1': t.examIe1, '2': t.examIe2, '3': t.examIe3 };
  return texts[part] ?? '';
}

/** Where to go on: the first question without an answer, or -1 when all have one. */
export function nextTask(exam: Pick<ExamAttempt, 'tasks' | 'answers'>): number {
  const answered = new Set(exam.answers.map((answer) => answer.taskId));
  return exam.tasks.findIndex((task) => !answered.has(task.id));
}

/** "1:05". A second that has begun still counts. */
export function clock(sec: number): string {
  const left = Math.ceil(Math.max(0, sec));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

export type Pace = 'slow' | 'fine' | 'fast';
export function paceOf(wordsPerMin: number): Pace {
  if (wordsPerMin < 100) return 'slow';
  return wordsPerMin > 185 ? 'fast' : 'fine';
}

/** How far the score is from the next certificate level, or `null` at the top. */
export function nextCertificate(score: number): { level: string; points: number } | null {
  const next = [
    { level: 'B1', from: 38 },
    { level: 'B2', from: 51 },
    { level: 'C1', from: 65 },
  ].find((step) => score < step.from);
  return next ? { level: next.level, points: next.from - score } : null;
}

/** Highest result of an exam: the scale its marks are drawn on. */
export const TOP_SCORE: Record<ExamKind, number> = { MULTILEVEL: 75, IELTS: 9, LEVEL: 100 };

export const examTitle = (kind: ExamKind, t: TranslationPack): string =>
  ({ MULTILEVEL: t.examCertificate, IELTS: t.examIelts, LEVEL: t.levelTest })[kind];

/** Marks of a report as bars: the four parts of the certificate, or the four IELTS criteria. */
export function marksOf(
  report: ExamReport,
  t: TranslationPack,
): Array<{ label: string; value: number | null; max: number }> {
  const { marks } = report;
  if (marks) {
    const parts: Array<[string, number]> = [
      ['1.1', 5],
      ['1.2', 5],
      ['2', 5],
      ['3', 6],
    ];
    return parts.map(([part, max]) => ({ label: t.examPart(part), value: marks[part] ?? 0, max }));
  }
  const c = report.criteria;
  return [
    { label: t.critFluency, value: c?.fluency ?? 0, max: 9 },
    { label: t.critVocabulary, value: c?.vocabulary ?? 0, max: 9 },
    { label: t.critGrammar, value: c?.grammar ?? 0, max: 9 },
    { label: t.critPronunciation, value: c?.pronunciation ?? null, max: 9 },
  ];
}

const VOICE_WAIT_MS = 7000;

/** The examiner's voice. Questions are fetched ahead, so that nobody waits for them in the exam. */
export class Examiner {
  private readonly clips = new Map<string, Promise<Blob>>();

  constructor(
    private readonly token: string,
    private readonly accent: AccentTarget,
    private readonly speaker: Speaker,
  ) {}

  /** What is read aloud: the statement of the last certificate part comes with its instruction. */
  static textOf(task: ExamTask): string {
    if (task.arguments) return `${task.question} Discuss both sides, and say what you think.`;
    return task.question;
  }

  fetchAhead(task: ExamTask | undefined): void {
    if (!task) return;
    const text = Examiner.textOf(task);
    if (this.clips.has(text)) return;
    const clip = synthesizeSpeechWithMeta({
      token: this.token,
      text,
      targetAccent: this.accent,
      speaker: this.speaker,
    }).then(({ blob }) => blob);
    clip.catch(() => undefined); // the browser's own voice reads it then
    this.clips.set(text, clip);
  }

  async ask(task: ExamTask): Promise<void> {
    this.fetchAhead(task);
    const text = Examiner.textOf(task);
    const tooLate = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('the voice is late')), VOICE_WAIT_MS);
    });
    try {
      await playAudioBlob(await Promise.race([this.clips.get(text)!, tooLate]));
    } catch {
      const lang = this.accent === 'UK' ? 'en-GB' : 'en-US';
      await speakBrowserText(text, lang, undefined, this.speaker);
    }
  }
}

/** The tone after which the recording runs. */
export async function beep(): Promise<void> {
  try {
    const ctx = new AudioContext();
    const tone = ctx.createOscillator();
    const volume = ctx.createGain();
    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.0001, ctx.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.3);
    tone.connect(volume).connect(ctx.destination);
    tone.start();
    tone.stop(ctx.currentTime + 0.32);
    await new Promise((resolve) => setTimeout(resolve, 340));
    await ctx.close();
  } catch {
    // Without a tone the change on the screen tells it
  }
}

type Send = (taskId: string, clip: Blob) => Promise<{ heard: boolean }>;

/**
 * Sends answers while the exam goes on. A clip stays in memory until the server has it; one that
 * could not be sent is tried again when the learner asks, and never lost before the page is closed.
 */
export class AnswerPost {
  private readonly waiting = new Map<string, Blob>();
  private readonly running = new Set<Promise<void>>();
  private readonly silent = new Set<string>();
  private sent = 0;
  private refused: unknown = null;

  constructor(
    private readonly send: Send,
    private readonly onChange: () => void = () => undefined,
    private readonly pause: (ms: number) => Promise<unknown> = (ms) =>
      new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  static to(token: string, examId: string, onChange: () => void): AnswerPost {
    return new AnswerPost((taskId, clip) => sendExamAnswer(token, examId, taskId, clip), onChange);
  }

  add(taskId: string, clip: Blob): void {
    this.waiting.set(taskId, clip);
    this.start(taskId, clip);
  }

  private start(taskId: string, clip: Blob): void {
    const job = this.deliver(taskId, clip).finally(() => {
      this.running.delete(job);
      this.onChange();
    });
    this.running.add(job);
  }

  private async deliver(taskId: string, clip: Blob): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt > 0) await this.pause(attempt * 2500);
      try {
        const { heard } = await this.send(taskId, clip);
        if (!heard) this.silent.add(taskId);
        this.waiting.delete(taskId);
        this.sent += 1;
        return;
      } catch (err) {
        this.refused = err;
        // A refusal will not change by asking again: the exam goes on without this answer
        if (
          err instanceof ApiError &&
          err.status >= 400 &&
          err.status < 500 &&
          err.status !== 429
        ) {
          this.waiting.delete(taskId);
          return;
        }
      }
    }
  }

  get progress(): { sent: number; all: number } {
    return { sent: this.sent, all: this.sent + this.waiting.size };
  }

  wasSilent(taskId: string): boolean {
    return this.silent.has(taskId);
  }

  /** Resolves when every answer has arrived; throws when some still wait. */
  async settle(): Promise<void> {
    while (this.running.size > 0) await Promise.all(this.running);
    if (this.waiting.size > 0) throw this.refused;
  }

  /** Tries the answers that did not arrive once more. */
  retry(): void {
    if (this.running.size > 0) return;
    for (const [taskId, clip] of this.waiting) this.start(taskId, clip);
  }
}

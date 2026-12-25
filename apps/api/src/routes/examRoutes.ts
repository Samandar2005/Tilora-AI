import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { countWords } from '../audio/speechRhythm.js';
import { pickExamSet } from '../domain/exams.js';
import { averageClarity, gradeExam } from '../integrations/examGrader.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import { applyUserTurnProgression } from '../services/accountService.js';
import { creditHomework } from '../services/homework.js';
import { noteMistakes } from '../services/mistakeNotebook.js';
import { readSpokenAnswer } from '../services/spokenAnswer.js';
import type {
  ExamAttemptRecord,
  ExamAttemptSummary,
  UserRecord,
} from '../store/tiloraStore.js';
import { httpError, readClip, type RouteKit } from './routeKit.js';

/** An interrupted exam can be continued for this long; after that a new one is started. */
const RESUME_MS = 3 * 60 * 60 * 1000;
/** A level test is free this often; one more in between counts as an exam. */
const FREE_LEVEL_TEST_MS = 7 * 24 * 60 * 60 * 1000;
/** Recording and network never stop at exactly the same moment. */
const EXTRA_ANSWER_SEC = 10;

const canContinue = (attempt: ExamAttemptSummary, now = Date.now()) =>
  !attempt.finishedAt && now - Date.parse(attempt.startedAt) < RESUME_MS;

export function registerExamRoutes(app: FastifyInstance, kit: RouteKit): void {
  const loadAttempt = async (userId: string, id: string): Promise<ExamAttemptRecord> => {
    const attempt = await kit.store.getExamAttempt(userId, id);
    if (!attempt) throw httpError(404, 'Imtihon topilmadi.', 'EXAM_NOT_FOUND');
    return attempt;
  };

  app.get('/api/v1/exams', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const attempts = await kit.store.listExamAttempts(sub, 40);
    return {
      results: attempts.filter((attempt) => attempt.finishedAt),
      unfinished: attempts.filter((attempt) => canContinue(attempt)),
    };
  });

  app.get('/api/v1/exams/:id', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const { id } = z.object({ id: z.string().min(1).max(80) }).parse(req.params);
    return { exam: await loadAttempt(sub, id) };
  });

  // Starts an exam, or gives back the one that was interrupted: it has been paid for already
  app.post('/api/v1/exams', async (req) => {
    const user = await kit.requireUser(req);
    const { kind } = z
      .object({ kind: z.enum(['MULTILEVEL', 'IELTS', 'LEVEL']) })
      .parse(req.body ?? {});
    const earlier = (await kit.store.listExamAttempts(user.id, 40)).filter((a) => a.kind === kind);
    const running = earlier.find((attempt) => canContinue(attempt));
    if (running) {
      return {
        exam: await loadAttempt(user.id, running.id),
        quota: await kit.quotaGuard.getQuotaState(user.id, user.isPro),
      };
    }
    const isFreeLevelTest =
      kind === 'LEVEL' &&
      !earlier.some((attempt) => Date.now() - Date.parse(attempt.startedAt) < FREE_LEVEL_TEST_MS);
    const quota = isFreeLevelTest
      ? await kit.quotaGuard.getQuotaState(user.id, user.isPro)
      : await kit.quotaGuard.consume(user.id, user.isPro, 'examsUsed');
    const set = pickExamSet(
      kind,
      earlier.map((attempt) => attempt.setId),
    );
    const exam = await kit.store.createExamAttempt({
      userId: user.id,
      kind,
      setId: set.id,
      tasks: set.tasks,
    });
    return { exam, quota };
  });

  app.post('/api/v1/exams/:id/answers', async (req) => {
    const user = await kit.requireUser(req);
    const { id } = z.object({ id: z.string().min(1).max(80) }).parse(req.params);
    const { audio, mimeType, fields } = await readClip(req);
    try {
      const attempt = await loadAttempt(user.id, id);
      const task = attempt.tasks.find((item) => item.id === fields.taskId);
      if (!task) throw httpError(400, 'Bunday savol yo‘q.', 'UNKNOWN_TASK');
      const before = attempt.answers.find((answer) => answer.taskId === task.id);
      // A second copy of an answer that did arrive, e.g. after a lost connection
      if (before?.transcript || !canContinue(attempt)) {
        return { heard: Boolean(before?.transcript), answered: attempt.answers.length };
      }
      const seconds = await kit.measureTurnAudio(audio, mimeType, 0);
      if (seconds > task.answerSec + EXTRA_ANSWER_SEC) {
        throw httpError(413, 'Javob ajratilgan vaqtdan uzun.', 'ANSWER_TOO_LONG');
      }
      const answer = {
        taskId: task.id,
        seconds,
        ...(await readSpokenAnswer(kit, {
          user,
          question: task.question,
          rateVoice: Boolean(task.rateVoice),
          audio,
          mimeType,
        })),
      };
      await kit.store.saveExamAnswer(user.id, attempt.id, answer);
      return { heard: Boolean(answer.transcript), answered: attempt.answers.length + 1 };
    } finally {
      audio.fill(0);
    }
  });

  /** Markings that are under way: pressing twice, or again after a lost connection, joins them. */
  const marking = new Map<string, Promise<unknown>>();

  const markExam = async (user: UserRecord, attempt: ExamAttemptRecord) => {
    if (!attempt.answers.some((answer) => countWords(answer.transcript) >= 3)) {
      throw httpError(422, 'Javoblarda ovoz eshitilmadi.', 'EXAM_NO_SPEECH');
    }
    const report = await gradeExam({
      kind: attempt.kind,
      tasks: attempt.tasks,
      answers: attempt.answers,
      uiLang: user.uiLang,
      sessionUuid: createAnonymousSessionUuid(),
      generateFn: kit.generate,
    }).catch((err: unknown) => {
      console.warn('[Exam] Baholanmadi:', err instanceof Error ? err.message : err);
      throw httpError(503, 'Hozir baholab bo‘lmadi. Javoblaringiz saqlangan.', 'EXAM_NOT_MARKED');
    });
    const exam = await kit.store.finishExamAttempt(user.id, attempt.id, {
      report,
      score: report.score,
      cefr: report.cefr,
    });
    await noteMistakes(kit.store, user.id, report.mistakes, 'exam');
    const isLevelTest = attempt.kind === 'LEVEL';
    if (!isLevelTest) {
      const highest = attempt.kind === 'IELTS' ? 9 : 75;
      const score = (report.score / highest) * 100;
      await creditHomework(kit.store, user.id, { kind: 'exam', exam: attempt.kind, score });
    }
    if (isLevelTest) {
      await kit.store.updateUserProfile(user.id, { levelTestedAt: new Date().toISOString() });
    }
    await kit.store.createConversationSession({
      userId: user.id,
      mode: isLevelTest ? 'FREE_TALK' : attempt.kind === 'IELTS' ? 'IELTS' : 'DTM_CEFR',
      scenarioSlug: `exam:${attempt.setId}`,
      llmProvider: report.gradedBy,
      accentProvider: report.clarityPct === null ? 'none' : 'exam',
      activeSpeechSec: report.pace.talkSec,
      overallScore: report.clarityPct,
      examBandScore: isLevelTest
        ? report.cefr
        : attempt.kind === 'IELTS'
          ? `IELTS ${report.score}`
          : `${report.score}/75`,
    });
    const userProgress = await applyUserTurnProgression(kit.store, user.id, {
      estimatedCefr: report.cefr,
      intelligibilityPct: averageClarity(attempt.answers) ?? undefined,
      activeSpeechSec: report.pace.talkSec,
      sample: 'exam',
      ...(isLevelTest ? { measuredScore: report.score } : {}),
    });
    return { exam, userProgress };
  };

  app.post('/api/v1/exams/:id/finish', async (req) => {
    const user = await kit.requireUser(req);
    const { id } = z.object({ id: z.string().min(1).max(80) }).parse(req.params);
    const attempt = await loadAttempt(user.id, id);
    if (attempt.finishedAt) return { exam: attempt, userProgress: null };
    const running =
      marking.get(id) ?? markExam(user, attempt).finally(() => marking.delete(id));
    marking.set(id, running);
    return running;
  });
}

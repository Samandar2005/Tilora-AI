import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isSilentWav, transcodeToWavInRam } from '../audio/ramTranscoder.js';
import { countWords, firstSeconds, measureRhythm } from '../audio/speechRhythm.js';
import { pickExamSet, type ExamTask } from '../domain/exams.js';
import { PronunciationUnavailableError } from '../integrations/accentAnalyzer.js';
import { averageClarity, gradeExam, type ExamAnswer } from '../integrations/examGrader.js';
import { NoSpeechError } from '../integrations/sttRouter.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import { applyUserTurnProgression } from '../services/accountService.js';
import { noteMistakes } from '../services/mistakeNotebook.js';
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
/** Azure scores clips of up to 30 s; the cut falls into a pause before that. */
const LISTENED_SEC = 28;

const canContinue = (attempt: ExamAttemptSummary, now = Date.now()) =>
  !attempt.finishedAt && now - Date.parse(attempt.startedAt) < RESUME_MS;

export function registerExamRoutes(app: FastifyInstance, kit: RouteKit): void {
  /** Turns a clip into text and measurements. The clip itself is wiped by the caller. */
  const readAnswer = async (
    user: UserRecord,
    task: ExamTask,
    audio: Buffer,
    mimeType: string,
    seconds: number,
  ): Promise<ExamAnswer> => {
    const silent = { taskId: task.id, transcript: '', seconds, rhythm: null, clarityPct: null };
    if (isSilentWav(audio)) return silent;
    const sessionUuid = createAnonymousSessionUuid();
    const { transcript } = await kit.transcribe({ audioBuffer: audio, mimeType, sessionUuid });
    if (!transcript.trim()) return silent;

    const wav = await transcodeToWavInRam(audio, mimeType).catch(() => null);
    if (!wav) return { ...silent, transcript };
    let sample: Buffer | null = null;
    try {
      const answer = { ...silent, transcript, rhythm: measureRhythm(wav.wavBuffer, transcript) };
      if (!task.rateVoice || countWords(transcript) < 5) return answer;
      sample = firstSeconds(wav.wavBuffer, LISTENED_SEC);
      const isWhole = sample.byteLength === wav.wavBuffer.byteLength;
      const said = isWhole
        ? transcript
        : (await kit.transcribe({ audioBuffer: sample, mimeType: 'audio/wav', sessionUuid }))
            .transcript;
      const voice = await kit.rateVoice({
        wav: sample,
        said,
        question: task.question,
        targetAccent: user.targetAccent,
        uiLang: user.uiLang,
        sessionUuid,
      });
      await kit.recordSounds(user.id, voice.sounds);
      return { ...answer, clarityPct: voice.score };
    } catch (err) {
      // The words are safe; without a listener the exam is marked without pronunciation
      if (!(err instanceof PronunciationUnavailableError) && !(err instanceof NoSpeechError)) {
        console.warn('[Exam] Talaffuz o‘lchanmadi:', err instanceof Error ? err.message : err);
      }
      return { ...silent, transcript, rhythm: measureRhythm(wav.wavBuffer, transcript) };
    } finally {
      sample?.fill(0);
      if (wav.wavBuffer !== audio) wav.wavBuffer.fill(0);
    }
  };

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
      const answer = await readAnswer(user, task, audio, mimeType, seconds);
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

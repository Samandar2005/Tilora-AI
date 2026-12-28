import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { shiftDateKeyDays } from '../domain/cefrProgress.js';
import { buildDailyPlan, daysBetween, isStepDone, type PlanStep } from '../domain/dailyPlan.js';
import { forgottenEvent } from '../domain/learnerEvents.js';
import { isSameFact, withoutForgotten } from '../domain/learnerFacts.js';
import { mistakesToReview } from '../domain/mistakes.js';
import { isVocabWordDueToday } from '../domain/vocabEngine.js';
import { buildWeekReport } from '../domain/weekReport.js';
import { sanitizeTextForFreeAi, removePiiTokens } from '../security/piiFilter.js';
import { readNotebook, reviewMistake } from '../services/mistakeNotebook.js';
import { getTashkentDateKey } from '../services/quotaGuard.js';
import type { UserMemoryProfileRecord, UserRecord } from '../store/tiloraStore.js';
import { httpError, type RouteKit } from './routeKit.js';

const IdParams = z.object({ id: z.string().min(1).max(80) });
const MAX_FORGOTTEN = 60;
/** Words that `/vocab/daily` adds on the first visit of a day. */
const NEW_WORDS_A_DAY = 10;

/** The personal coach: what to do today, own mistakes, the week, and what the AI remembers. */
export function registerCoachRoutes(app: FastifyInstance, kit: RouteKit): void {
  const { store } = kit;

  const collectToday = async (user: UserRecord, todayKey: string) => {
    const [words, notebook, usage, exams, courses] = await Promise.all([
      store.listVocabWords(user.id),
      readNotebook(store, user.id),
      store.getDailyQuota(user.id, todayKey),
      store.listExamAttempts(user.id, 20),
      store.listSoundCourses(user.id),
    ]);
    const finished = exams.filter((exam) => exam.finishedAt);
    const isToday = (at: string | null) => at !== null && getTashkentDateKey(new Date(at)) === todayKey;
    return {
      dueWords: words.filter((word) => isVocabWordDueToday(word, todayKey)).length,
      newWordsToCome: words.some((word) => word.assignedDate === todayKey && word.source === 'daily')
        ? 0
        : NEW_WORDS_A_DAY,
      dueMistakes: notebook.filter((mistake) => mistake.due).length,
      lastMock: finished.find((exam) => exam.kind !== 'LEVEL') ?? null,
      done: {
        mistakesReviewed: notebook.filter((mistake) => isToday(mistake.lastUsedAt)).length,
        voiceSec: usage.voiceSecUsed + usage.liveSecUsed,
        textTurns: usage.textTurnsUsed,
        soundTests: usage.accentTestsUsed,
        soundCourse: courses.some((course) => isToday(course.updatedAt)),
        examFinished: finished.some((exam) => exam.kind !== 'LEVEL' && isToday(exam.finishedAt)),
        levelTested: user.levelTestedAt !== null,
      },
    };
  };

  /** Today's plan stays as it was made in the morning; only what is done changes. */
  app.get('/api/v1/plan/today', async (req) => {
    const user = await kit.requireUser(req);
    const todayKey = getTashkentDateKey();
    const today = await collectToday(user, todayKey);
    let steps: PlanStep[] | null = await store.getDailyPlan(user.id, todayKey);
    if (!steps) {
      const stats = await store.listPhonemeStats(user.id);
      steps = await store.saveDailyPlan(
        user.id,
        todayKey,
        buildDailyPlan({
          todayKey,
          goal: user.learningGoal,
          examDate: user.examDate,
          levelTested: today.done.levelTested,
          turnsSoFar: user.sessionsCount,
          dueWords: today.dueWords + today.newWordsToCome,
          dueMistakes: today.dueMistakes,
          weakSounds: stats
            .filter((stat) => stat.attempts > 0 && stat.avgScore < 80)
            .sort((a, b) => a.avgScore - b.avgScore)
            .map((stat) => stat.ruleId),
          lastMock: today.lastMock && {
            kind: today.lastMock.kind,
            dateKey: getTashkentDateKey(new Date(today.lastMock.finishedAt ?? today.lastMock.startedAt)),
          },
        }),
      );
    }
    const { dueMistakes, done } = today;
    const dueWords = today.dueWords + today.newWordsToCome;
    return {
      dateKey: todayKey,
      steps: steps.map((step) => ({
        ...step,
        done: isStepDone(step, { dueWords, dueMistakes, ...done }),
      })),
      dueMistakes,
      exam:
        user.examDate && user.examDate >= todayKey
          ? { date: user.examDate, daysLeft: daysBetween(todayKey, user.examDate) }
          : null,
    };
  });

  app.get('/api/v1/report/week', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const since = new Date(`${shiftDateKeyDays(getTashkentDateKey(), -14)}T00:00:00Z`);
    const [activity, words, mistakes] = await Promise.all([
      store.listActivity(sub, since),
      store.listVocabWords(sub),
      store.listMistakes(sub),
    ]);
    return {
      week: buildWeekReport({
        activity,
        wordReviews: words.map((word) => word.lastUsedAt),
        mistakeReviews: mistakes.map((mistake) => mistake.lastUsedAt),
      }),
    };
  });

  app.get('/api/v1/mistakes', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const notebook = await readNotebook(store, sub);
    return {
      mistakes: notebook,
      toReview: mistakesToReview(notebook).map((mistake) => mistake.id),
    };
  });

  app.post('/api/v1/mistakes/:id/review', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const { id } = IdParams.parse(req.params);
    const { grade, at } = z
      .object({ grade: z.enum(['hard', 'good', 'easy']), at: z.iso.datetime().optional() })
      .parse(req.body ?? {});
    const mistake = await reviewMistake(store, sub, id, grade, at);
    if (!mistake) throw httpError(404, 'Bu yozuv topilmadi.', 'MISTAKE_NOT_FOUND');
    return { mistake };
  });

  app.delete('/api/v1/mistakes/:id', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const { id } = IdParams.parse(req.params);
    if (!(await store.deleteMistake(sub, id))) {
      throw httpError(404, 'Bu yozuv topilmadi.', 'MISTAKE_NOT_FOUND');
    }
    return { deleted: true };
  });

  /**
   * The learner corrects what the AI remembers. The summary may retell a corrected fact, so it is
   * dropped at once and written again by the next analysis, which is told what to leave out.
   */
  app.patch('/api/v1/memory/profile', async (req) => {
    const user = await kit.requireUser(req);
    const body = z
      .union([
        z.object({ forget: z.string().min(1).max(400) }),
        z.object({ replace: z.string().min(1).max(400), by: z.string().trim().min(2).max(200) }),
        z.object({ forgetEvent: z.object({ what: z.string().max(200), date: z.string().max(10) }) }),
        z.object({ clear: z.literal(true) }),
      ])
      .parse(req.body ?? {});
    // "Forget everything" is meant for the companion as well
    if ('clear' in body) await store.deleteMateFacts(user.id);
    const memory = await store.getLearnerMemoryProfile(user.id);
    if (!memory) throw httpError(404, 'AI hali hech narsa eslab qolmagan.', 'MEMORY_EMPTY');

    if ('forgetEvent' in body) {
      const { what, date } = body.forgetEvent;
      const isIt = (event: { what: string; date: string }) =>
        event.what === what && event.date === date;
      const gone = memory.events.filter(isIt).map(forgottenEvent);
      return {
        memory: await store.upsertLearnerMemoryProfile({
          ...memory,
          events: memory.events.filter((event) => !isIt(event)),
          forgotten: [...new Set([...gone, ...memory.forgotten])].slice(0, MAX_FORGOTTEN),
        }),
      };
    }

    const isWrong = 'forget' in body ? body.forget : 'replace' in body ? body.replace : null;
    const gone =
      isWrong === null ? [...memory.knownFacts, ...memory.events.map(forgottenEvent)] : [isWrong];
    const forgotten = [...new Set([...gone, ...memory.forgotten])].slice(0, MAX_FORGOTTEN);
    const kept: UserMemoryProfileRecord =
      'clear' in body
        ? { ...memory, knownFacts: [], strengths: [], weaknesses: [], recurringInterests: [], recommendedFocus: [], events: [] }
        : {
            ...memory,
            knownFacts: withoutForgotten(memory.knownFacts, gone),
            events: memory.events.filter((event) => !gone.some((fact) => isSameFact(event.what, fact))),
          };
    if ('by' in body) {
      // Typed by the learner, so names and contacts are taken out as everywhere else
      const fact = removePiiTokens(sanitizeTextForFreeAi(body.by).sanitizedText, 'learner');
      kept.knownFacts = [fact, ...kept.knownFacts];
    }
    return {
      memory: await store.upsertLearnerMemoryProfile({
        ...kept,
        personaSummary: '',
        summaryLocalized: '',
        forgotten: 'by' in body ? forgotten.filter((fact) => fact !== body.by) : forgotten,
      }),
    };
  });
}

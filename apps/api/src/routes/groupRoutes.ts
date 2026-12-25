import { randomInt } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { countWords } from '../audio/speechRhythm.js';
import { shiftDateKeyDays } from '../domain/cefrProgress.js';
import {
  newJoinCode,
  type GroupRecord,
  type HomeworkRecord,
  type HomeworkTask,
} from '../domain/homework.js';
import { SCENE_DETAILS } from '../domain/scenes.js';
import { describeWords, markSpokenHomework } from '../integrations/homeworkMarker.js';
import { NoSpeechError } from '../integrations/sttRouter.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import { applyUserTurnProgression } from '../services/accountService.js';
import { AttemptLimiter } from '../services/attemptLimiter.js';
import { inviteLink, readInvitation } from '../services/groups.js';
import {
  handOutWords,
  isClosed,
  reportOn,
  resultsOf,
  sheetsOf,
  titleOf,
} from '../services/homework.js';
import { noteMistakes } from '../services/mistakeNotebook.js';
import { getTashkentDateKey } from '../services/quotaGuard.js';
import { readSpokenAnswer } from '../services/spokenAnswer.js';
import { buildXlsx } from '../services/xlsx.js';
import type { UserRecord } from '../store/tiloraStore.js';
import { httpError, readClip, type Charge, type RouteKit } from './routeKit.js';

const MAX_GROUPS = 10;
const MAX_HOMEWORK = 60;
const MAX_WORDS = 15;
const MAX_ANSWER_SEC = 150;
const MAX_ATTEMPTS = 5;
const MIN_ANSWER_WORDS = 8;
/** Homework is still shown to a student this many days after its last day. */
const SHOWN_AFTER_DAYS = 7;

const IdParams = z.object({ id: z.string().min(1).max(80) });
const HomeworkParams = IdParams.extend({ homeworkId: z.string().min(1).max(80) });
const GroupName = z.string().trim().min(2).max(60);

const NewHomework = z.object({
  task: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('speak'), question: z.string().trim().min(8).max(300) }),
    z.object({
      kind: z.literal('scene'),
      slug: z.string().refine((slug) => (SCENE_DETAILS[slug]?.goals.length ?? 0) > 0),
    }),
    z.object({ kind: z.literal('sound'), ruleId: z.number().int().min(1).max(12) }),
    z.object({ kind: z.literal('exam'), exam: z.enum(['MULTILEVEL', 'IELTS']) }),
    z.object({
      kind: z.literal('words'),
      words: z.array(z.string().trim().min(1).max(60).regex(/[a-z]/i)).min(1).max(MAX_WORDS),
    }),
  ]),
  note: z.string().trim().max(300).default(''),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const notFound = () => httpError(404, 'Guruh topilmadi.', 'GROUP_NOT_FOUND');

/** Groups of a teacher, their homework, and what a student sees of it. */
export function registerGroupRoutes(app: FastifyInstance, kit: RouteKit): void {
  const { store } = kit;
  const guesses = new AttemptLimiter(null);

  /** A group of this teacher; anybody else's does not exist for them. */
  const ownGroup = async (user: UserRecord, params: unknown): Promise<GroupRecord> => {
    const { id } = IdParams.parse(params);
    const group = await store.getGroup(id);
    if (!group || group.teacherId !== user.id) throw notFound();
    return group;
  };
  const freshCode = async (): Promise<string> => {
    for (;;) {
      const code = newJoinCode(randomInt);
      if (!(await store.getGroupByCode(code))) return code;
    }
  };

  app.get('/api/v1/groups', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const [teaching, learning] = await Promise.all([
      store.listGroups(sub),
      store.listMemberships(sub),
    ]);
    return {
      teaching: teaching.map((group) => ({ ...group, inviteLink: inviteLink(group.code) })),
      learning: learning.map(({ id, name, teacherName }) => ({ id, name, teacherName })),
    };
  });

  app.post('/api/v1/groups', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const { name } = z.object({ name: GroupName }).parse(req.body ?? {});
    if ((await store.listGroups(sub)).length >= MAX_GROUPS) {
      throw httpError(409, `Ko‘pi bilan ${MAX_GROUPS} ta guruh ochish mumkin.`, 'TOO_MANY_GROUPS');
    }
    return { group: await store.createGroup(sub, name, await freshCode()) };
  });

  app.patch('/api/v1/groups/:id', async (req) => {
    const user = await kit.requireUser(req);
    const group = await ownGroup(user, req.params);
    const body = z
      .object({ name: GroupName.optional(), newCode: z.literal(true).optional() })
      .parse(req.body ?? {});
    return {
      group: await store.updateGroup(group.id, {
        name: body.name,
        ...(body.newCode ? { code: await freshCode() } : {}),
      }),
    };
  });

  app.delete('/api/v1/groups/:id', async (req) => {
    const user = await kit.requireUser(req);
    await store.deleteGroup((await ownGroup(user, req.params)).id);
    return { deleted: true };
  });

  app.get('/api/v1/groups/:id', async (req) => {
    const user = await kit.requireUser(req);
    const group = await ownGroup(user, req.params);
    const { students, homework } = await reportOn(store, group, user.uiLang);
    return { group: { ...group, inviteLink: inviteLink(group.code) }, students, homework };
  });

  app.get('/api/v1/groups/:id/report.xlsx', async (req, reply) => {
    const user = await kit.requireUser(req);
    const group = await ownGroup(user, req.params);
    const report = await reportOn(store, group, user.uiLang);
    const file = `${group.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'guruh'} ${getTashkentDateKey()}.xlsx`;
    return reply
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file)}`)
      .send(buildXlsx(sheetsOf(report, user.uiLang)));
  });

  app.delete('/api/v1/groups/:id/students/:userId', async (req) => {
    const user = await kit.requireUser(req);
    const group = await ownGroup(user, req.params);
    const { userId } = z.object({ userId: z.string().min(1).max(80) }).parse(req.params);
    return { removed: await store.removeMember(group.id, userId) };
  });

  app.post('/api/v1/groups/:id/homework', async (req) => {
    const user = await kit.requireUser(req);
    const group = await ownGroup(user, req.params);
    const { task: asked, note, dueDate } = NewHomework.parse(req.body ?? {});
    const today = getTashkentDateKey();
    if (dueDate < today || dueDate > shiftDateKeyDays(today, 120)) {
      throw httpError(400, 'Muddat bugundan boshlab 120 kun ichida bo‘lsin.', 'BAD_DUE_DATE');
    }
    if ((await store.listHomework([group.id])).length >= MAX_HOMEWORK) {
      throw httpError(409, 'Avval eski vazifalarni o‘chiring.', 'TOO_MUCH_HOMEWORK');
    }
    let task: HomeworkTask;
    if (asked.kind === 'words') {
      const words = [...new Map(asked.words.map((word) => [word.toLowerCase(), word])).values()];
      const quota = await kit.quotaGuard.consume(user.id, user.isPro, 'vocabAiUsed');
      const charge: Charge = { quota, metric: 'vocabAiUsed', amount: 1 };
      const described = await kit.refundOnFailure(user.id, charge, () =>
        describeWords({
          words,
          uiLang: user.uiLang,
          sessionUuid: createAnonymousSessionUuid(),
          generate: kit.generate,
        }),
      );
      task = { kind: 'words', words: described };
    } else task = asked;
    const homework = await store.createHomework({ groupId: group.id, task, note, dueDate });
    return {
      homework: { ...homework, title: await titleOf(store, task, user.uiLang), doneCount: 0 },
    };
  });

  app.delete('/api/v1/groups/:id/homework/:homeworkId', async (req) => {
    const user = await kit.requireUser(req);
    const group = await ownGroup(user, req.params);
    const { homeworkId } = HomeworkParams.parse(req.params);
    const homework = await store.getHomework(homeworkId);
    if (homework?.groupId !== group.id)
      throw httpError(404, 'Vazifa topilmadi.', 'HOMEWORK_NOT_FOUND');
    await store.deleteHomework(homeworkId);
    return { deleted: true };
  });

  /** The spoken answers to one homework, with their marks. */
  app.get('/api/v1/groups/:id/homework/:homeworkId', async (req) => {
    const user = await kit.requireUser(req);
    const group = await ownGroup(user, req.params);
    const { homeworkId } = HomeworkParams.parse(req.params);
    const homework = await store.getHomework(homeworkId);
    if (homework?.groupId !== group.id)
      throw httpError(404, 'Vazifa topilmadi.', 'HOMEWORK_NOT_FOUND');
    const [members, results] = await Promise.all([
      store.listMembers(group.id),
      store.listHomeworkResults([homeworkId]),
    ]);
    const answers = new Map(results.map((result) => [result.userId, result]));
    return {
      answers: members.flatMap(({ id, displayName }) => {
        const result = answers.get(id);
        return result ? [{ ...result, name: displayName }] : [];
      }),
    };
  });

  // ---------- students

  const REFUSED = {
    WRONG_CODE: [404, 'Bunday kodli guruh yo‘q.'],
    OWN_GROUP: [409, 'Bu o‘zingizning guruhingiz.'],
    GROUP_FULL: [409, 'Guruh to‘lgan. Ustozingizga ayting.'],
  } as const;
  const findByCode = async (userId: string, typed: string) => {
    const { allowed, retryAfterSec } = await guesses.hit(`join:${userId}`, 20, 60 * 60);
    if (!allowed) {
      const minutes = Math.ceil(retryAfterSec / 60);
      throw httpError(429, `${minutes} daqiqadan keyin urinib ko‘ring.`, 'TOO_MANY_ATTEMPTS');
    }
    const invitation = await readInvitation(store, userId, typed);
    if (!invitation.ok) {
      const [status, message] = REFUSED[invitation.why];
      throw httpError(status, message, invitation.why);
    }
    return invitation;
  };

  /** Shows whose group it is before the student agrees to be seen by them. */
  app.get('/api/v1/groups/by-code/:code', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const { code } = z.object({ code: z.string().min(4).max(20) }).parse(req.params);
    const { group, teacherName } = await findByCode(sub, code);
    return { group: { id: group.id, name: group.name, teacherName } };
  });

  app.post('/api/v1/groups/join', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const { code } = z.object({ code: z.string().min(4).max(20) }).parse(req.body ?? {});
    const { group, teacherName } = await findByCode(sub, code);
    await store.addMember(group.id, sub);
    return { group: { id: group.id, name: group.name, teacherName } };
  });

  app.delete('/api/v1/groups/:id/membership', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const { id } = IdParams.parse(req.params);
    if (!(await store.removeMember(id, sub))) throw notFound();
    return { left: true };
  });

  app.get('/api/v1/homework', async (req) => {
    const user = await kit.requireUser(req);
    const groups = new Map((await store.listMemberships(user.id)).map((it) => [it.id, it]));
    const today = getTashkentDateKey();
    const given = (await store.listHomework([...groups.keys()])).filter(
      ({ dueDate }) => dueDate >= shiftDateKeyDays(today, -SHOWN_AFTER_DAYS),
    );
    if (given.length === 0) return { homework: [] };
    await handOutWords(store, user.id, given);
    const saved = await store.listHomeworkResults(
      given.map(({ id }) => id),
      user.id,
    );
    const results = await resultsOf(store, user.id, given, saved);
    const shown = await Promise.all(
      given.map(async (homework) => ({
        ...homework,
        title: await titleOf(store, homework.task, user.uiLang),
        groupName: groups.get(homework.groupId)?.name ?? '',
        teacherName: groups.get(homework.groupId)?.teacherName ?? '',
        isLate: homework.dueDate < today,
        result: results.get(homework.id) ?? null,
      })),
    );
    return { homework: shown.sort((a, b) => a.dueDate.localeCompare(b.dueDate)) };
  });

  /** A spoken answer to a teacher's question, marked at once. The best one counts. */
  app.post('/api/v1/homework/:id/answer', async (req) => {
    const user = await kit.requireUser(req);
    const { id } = IdParams.parse(req.params);
    const { audio, mimeType } = await readClip(req);
    try {
      const homework: HomeworkRecord | null = await store.getHomework(id);
      const groups = await store.listMemberships(user.id);
      if (!homework || !groups.some((group) => group.id === homework.groupId)) {
        throw httpError(404, 'Vazifa topilmadi.', 'HOMEWORK_NOT_FOUND');
      }
      const { task } = homework;
      if (task.kind !== 'speak') throw httpError(400, 'Bu vazifa boshqa joyda bajariladi.');
      const [before] = await store.listHomeworkResults([id], user.id);
      if (isClosed(homework, before)) {
        throw httpError(409, 'Vazifa muddati o‘tgan.', 'HOMEWORK_CLOSED');
      }
      if ((before?.attempts ?? 0) >= MAX_ATTEMPTS) {
        throw httpError(
          409,
          `Ko‘pi bilan ${MAX_ATTEMPTS} marta topshirish mumkin.`,
          'NO_ATTEMPTS_LEFT',
        );
      }
      const seconds = await kit.measureTurnAudio(audio, mimeType, 0);
      if (seconds > MAX_ANSWER_SEC) throw httpError(413, 'Yozuv juda uzun.', 'ANSWER_TOO_LONG');
      const quota = await kit.quotaGuard.consumeVoiceSeconds(user.id, user.isPro, seconds);
      const charge: Charge = { quota, metric: 'voiceSecUsed', amount: seconds };

      const { score, detail } = await kit.refundOnFailure(user.id, charge, async () => {
        const answer = await readSpokenAnswer(kit, {
          user,
          question: task.question,
          rateVoice: true,
          audio,
          mimeType,
        });
        if (!answer.transcript) throw new NoSpeechError();
        if (countWords(answer.transcript) < MIN_ANSWER_WORDS) {
          throw httpError(422, 'Javob juda qisqa.', 'ANSWER_TOO_SHORT');
        }
        return markSpokenHomework({
          question: task.question,
          transcript: answer.transcript,
          clarityPct: answer.clarityPct,
          cefrLevel: user.cefrLevel,
          uiLang: user.uiLang,
          sessionUuid: createAnonymousSessionUuid(),
          generate: kit.generate,
        });
      });

      const result = await store.saveHomeworkResult({
        homeworkId: id,
        userId: user.id,
        score,
        detail,
      });
      await noteMistakes(store, user.id, detail.mistakes, 'homework');
      await store.createConversationSession({
        userId: user.id,
        mode: 'FREE_TALK',
        scenarioSlug: 'homework',
        llmProvider: 'homework',
        accentProvider: detail.clarityPct === null ? 'none' : 'homework',
        activeSpeechSec: seconds,
        overallScore: detail.clarityPct,
      });
      const userProgress = await applyUserTurnProgression(store, user.id, {
        activeSpeechSec: seconds,
        intelligibilityPct: detail.clarityPct ?? undefined,
      });
      return {
        /** This answer; `result` is the best one so far. */
        score,
        detail,
        result,
        quota,
        userProgress,
      };
    } finally {
      audio.fill(0);
    }
  });
}

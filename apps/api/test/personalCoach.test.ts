import { describe, expect, it, vi } from 'vitest';
import {
  buildDailyPlan,
  isExamDate,
  isStepDone,
  type DoneToday,
  type PlanInput,
} from '../src/domain/dailyPlan.js';
import { shiftDateKeyDays } from '../src/domain/cefrProgress.js';
import { isSameFact, withoutForgotten } from '../src/domain/learnerFacts.js';
import { mistakeKey, MistakeListSchema, mistakesToReview, realMistakes } from '../src/domain/mistakes.js';
import { buildWeekReport } from '../src/domain/weekReport.js';
import { analyzeAndUpdateLearnerMemory } from '../src/integrations/learnerMemoryAi.js';
import { LiveVoiceAnalysisSchema } from '../src/integrations/liveVoiceCoach.js';
import type { GenerateOptions } from '../src/integrations/zeroBudgetRouter.js';
import { buildApp } from '../src/server.js';
import { getTashkentDateKey, QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const TODAY = '2026-12-25';
const mistake = (said: string, correct: string) => ({ said, correct, why: 'izoh', kind: 'grammar' as const });

describe('Mistakes', () => {
  it('are kept only when the learner really said them', () => {
    const said = "Yesterday I go to the market, and she don't like it.";
    const found = [
      mistake('I go to the market', 'I went to the market'),
      mistake('i GO to the market!', 'I went to the market'),
      mistake("she don’t like", "she doesn't like"),
      mistake('he go home', 'he goes home'),
      mistake('Yesterday', 'yesterday.'),
      mistake('mark', 'marks'),
    ];
    expect(realMistakes(found, said, 5).map((m) => m.correct)).toEqual([
      'I went to the market',
      "she doesn't like",
    ]);
    expect(realMistakes(found, said, 1)).toHaveLength(1);
    expect(realMistakes(found, '', 5)).toEqual([]);
  });

  it('are one entry however they are written, and broken ones are left out', () => {
    expect(mistakeKey(mistake('I go, yesterday', 'I went'))).toBe(mistakeKey(mistake('i go yesterday', 'I WENT.')));
    expect(MistakeListSchema.parse([{ said: 'a b', correct: 'a c' }, { said: '' }, 'x', null])).toEqual([
      { said: 'a b', correct: 'a c', why: '', kind: 'grammar' },
    ]);
    expect(MistakeListSchema.parse('none')).toEqual([]);
  });

  it('come back in the order of their weight', () => {
    const entry = (id: string, seenCount: number, createdAt: string, due = true) => ({ id, seenCount, createdAt, due });
    const list = [entry('a', 1, '2026-12-03'), entry('b', 3, '2026-12-04'), entry('c', 1, '2026-12-01'), entry('d', 9, '2026-12-01', false)];
    expect(mistakesToReview(list, 2).map((m) => m.id)).toEqual(['b', 'c']);
  });
});

describe('Plan of the day', () => {
  const input: PlanInput = {
    todayKey: TODAY,
    goal: 'IT',
    examDate: null,
    levelTested: true,
    turnsSoFar: 60,
    dueWords: 12,
    dueMistakes: 3,
    weakSounds: [6, 2],
    lastMock: null,
  };
  const kinds = (over: Partial<PlanInput>) => buildDailyPlan({ ...input, ...over }).map((s) => s.kind);

  it('fits the learner', () => {
    expect(buildDailyPlan(input)).toEqual([
      { kind: 'mistakes', count: 3 },
      { kind: 'words', count: 12 },
      { kind: 'sound', ruleId: 6 },
      { kind: 'talk' },
    ]);
    expect(buildDailyPlan({ ...input, dueMistakes: 40 })[0].count).toBe(10);
    expect(buildDailyPlan({ ...input, weakSounds: [] })[2]).toEqual({ kind: 'sound' });
  });

  it('starts with the level of a newcomer and never offers a mock exam first', () => {
    expect(kinds({ levelTested: false, turnsSoFar: 0, dueMistakes: 0, goal: 'IELTS' })).toEqual([
      'level', 'words', 'sound', 'talk',
    ]); // prettier-ignore
    expect(kinds({ levelTested: false, turnsSoFar: 80 })).not.toContain('level');
  });

  it('brings mock exams closer together as the exam comes nearer', () => {
    const last = (days: number) => ({ kind: 'IELTS' as const, dateKey: shiftDateKeyDays(TODAY, -days) });
    const has = (daysToExam: number | null, daysSince: number) =>
      kinds({
        goal: 'IELTS',
        examDate: daysToExam === null ? null : shiftDateKeyDays(TODAY, daysToExam),
        lastMock: last(daysSince),
      }).includes('exam');
    expect([has(7, 2), has(7, 3)]).toEqual([false, true]);
    expect([has(30, 6), has(30, 7)]).toEqual([false, true]);
    expect([has(null, 13), has(null, 14)]).toEqual([false, true]);
    expect(kinds({ goal: 'DTM_C1' })).toContain('exam');
    expect(buildDailyPlan({ ...input, goal: 'DTM_C1' }).at(-1)).toEqual({ kind: 'exam', exam: 'MULTILEVEL' });
    expect(kinds({ goal: 'DISPATCH', examDate: TODAY })).not.toContain('exam');
    expect(kinds({ goal: 'IELTS' })).toHaveLength(4);
  });

  it('knows what is done', () => {
    const nothing: DoneToday = {
      dueWords: 2, dueMistakes: 3, mistakesReviewed: 0, voiceSec: 0, textTurns: 0,
      soundTests: 0, soundCourse: false, examFinished: false, levelTested: false,
    }; // prettier-ignore
    const steps = [
      [{ kind: 'words' }, { dueWords: 0 }],
      [{ kind: 'mistakes', count: 3 }, { mistakesReviewed: 3 }],
      [{ kind: 'mistakes', count: 3 }, { dueMistakes: 0 }],
      [{ kind: 'talk' }, { voiceSec: 20 }],
      [{ kind: 'talk' }, { textTurns: 3 }],
      [{ kind: 'sound' }, { soundTests: 1 }],
      [{ kind: 'sound' }, { soundCourse: true }],
      [{ kind: 'exam' }, { examFinished: true }],
      [{ kind: 'level' }, { levelTested: true }],
    ] as const;
    for (const [step, change] of steps) {
      expect(isStepDone(step, nothing), step.kind).toBe(false);
      expect(isStepDone(step, { ...nothing, ...change }), step.kind).toBe(true);
    }
  });

  it('accepts only real days ahead as an exam date', () => {
    expect(isExamDate(TODAY, TODAY)).toBe(true);
    expect(isExamDate('2027-02-28', TODAY)).toBe(true);
    for (const bad of ['2027-02-30', '2026-12-24', '2030-01-01', '25.12.2026', 'soon', '']) {
      expect(isExamDate(bad, TODAY), bad).toBe(false);
    }
  });
});

describe('The week', () => {
  it('counts Tashkent days and compares with the week before', () => {
    const now = new Date('2026-12-25T10:00:00+05:00');
    const report = buildWeekReport({
      now,
      activity: [
        { at: '2026-12-24T20:30:00.000Z', seconds: 40, clarityPct: 80 }, // already the 25th in Tashkent
        { at: '2026-12-24T08:00:00.000Z', seconds: 60, clarityPct: null },
        { at: '2026-12-19T00:30:00+05:00', seconds: 30, clarityPct: 70 },
        { at: '2026-12-18T23:30:00+05:00', seconds: 100, clarityPct: 60 },
        { at: '2026-12-01T12:00:00.000Z', seconds: 999, clarityPct: 10 },
      ],
      wordReviews: ['2026-12-24T08:00:00.000Z', '2026-12-02T08:00:00.000Z', null],
      mistakeReviews: ['2026-12-20T08:00:00.000Z'],
    });
    expect(report.days).toHaveLength(7);
    expect(report.days[0]).toEqual({ dateKey: '2026-12-19', seconds: 30 });
    expect(report.days[6]).toEqual({ dateKey: '2026-12-25', seconds: 40 });
    expect(report).toMatchObject({
      seconds: 130, secondsBefore: 100, activeDays: 3, turns: 3,
      wordsReviewed: 1, mistakesReviewed: 1, clarityPct: 75, clarityBefore: 60,
    }); // prettier-ignore
  });

  it('says nothing about clarity that was never measured', () => {
    const empty = buildWeekReport({ activity: [], wordReviews: [], mistakeReviews: [] });
    expect(empty).toMatchObject({ seconds: 0, activeDays: 0, clarityPct: null, clarityBefore: null });
  });
});

describe('Facts to forget', () => {
  it('are recognised in other words', () => {
    expect(isSameFact('Backend dasturchi', 'U backend dasturchisi bo‘lib ishlaydi')).toBe(true);
    expect(isSameFact('Lives in Tashkent', 'Toshkentda yashaydi')).toBe(false);
    expect(isSameFact('Plays chess', 'Likes football')).toBe(false);
    expect(withoutForgotten(['Plays chess at weekends', 'Has a dog'], ['plays chess'])).toEqual(['Has a dog']);
  });
});

const analysis = (over: object = {}) =>
  LiveVoiceAnalysisSchema.parse({
    heard_transcript: 'Yesterday I go to the big market with my mother',
    intended_english: 'Yesterday I went to the big market with my mother.',
    better_native_variant: 'I went to the market with my mum yesterday.',
    intelligibility_pct: 80,
    estimated_cefr: 'B1',
    words: [],
    turn_status: 'continue_chat',
    ai_partner_reply: 'What did you buy?',
    mistakes: [mistake('I go to', 'I went to'), mistake('she go', 'she goes')],
    ...over,
  });

async function setup(options: { heard?: object } = {}) {
  const store = new InMemoryTiloraStore();
  const llm = vi.fn(async (prompt: string, _task: string, _options?: GenerateOptions) => ({
    provider: 'gemini-flash-free' as const,
    data: JSON.stringify(
      prompt.includes('Long-Term Learner Profiler')
        ? {
            persona_summary: 'Works in IT.',
            known_facts: ['U backend dasturchisi bo‘lib ishlaydi', 'Toshkentda yashaydi'],
            summary_localized: 'Yaxshi.',
          }
        : {
            within: 'high', cefr: 'B1', summary: 'Aniq gapirasiz.', strong: [], improve: [],
            mistakes: [mistake('I go to work', 'I went to work')], better: null,
          }, // prettier-ignore
    ),
    sessionUuid: 's',
    latencyMs: 1,
    attempts: [],
  }));
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeExams: 1, freeVoiceSec: 5000, freeTextTurns: 100 }),
    generateLlmFn: llm,
    analyzeMemoryFn: (s, id, o) => (o ? analyzeAndUpdateLearnerMemory(s, id, o) : Promise.resolve(null)),
    measureAudioFn: async () => 12,
    transcribeFn: async () => ({
      provider: 'groq-whisper',
      transcript: 'I go to work yesterday by bus',
      latencyMs: 1,
      sessionUuid: 's',
    }),
    rateVoiceFn: async () => ({ score: 80, sounds: [], provider: 'azure-f0' }),
    runDualVoiceCoachFn: async () => ({
      analysis: analysis(options.heard),
      uzbekFeedbackAudioBase64: '',
      uzbekFeedbackMimeType: 'audio/wav',
      englishDemoAudioBase64: '',
      englishDemoMimeType: 'audio/wav',
      providers: { analyzer: 'test', feedbackTts: 'none', englishDemoTts: 'none' },
      sessionUuid: 's',
      latencyMs: 1,
    }),
  });
  const join = async (username: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username, displayName: 'Dilnoza', password: 'test-password', learningGoal: 'IELTS' },
    });
    const { token, user } = res.json();
    const headers = { authorization: `Bearer ${token}` };
    const ask = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
      app.inject({ method, url: `/api/v1${url}`, headers, payload });
    return { id: user.id as string, headers, ask };
  };
  const learner = await join('learner');
  const talk = (over: object = {}) =>
    learner.ask('POST', '/coach/live-voice-turn', {
      audioBase64: Buffer.alloc(64, 1).toString('base64'),
      ...over,
    });
  return { app, store, llm, join, learner, talk };
}

describe('Mistake notebook', () => {
  it('fills from talks, counts repeated slips and leaves out what was never said', async () => {
    const { learner, talk } = await setup();
    expect((await talk()).json().analysis.mistakes).toHaveLength(1);
    await talk();
    const { mistakes, toReview } = (await learner.ask('GET', '/mistakes')).json();
    expect(mistakes).toHaveLength(1);
    expect(mistakes[0]).toMatchObject({ said: 'I go to', correct: 'I went to', seenCount: 2, source: 'talk', due: true });
    expect(toReview).toEqual([mistakes[0].id]);
  });

  it('does not count sentences the app itself gave', async () => {
    const { learner, talk } = await setup();
    await talk({ expectedText: 'Yesterday I go to the big market with my mother' });
    expect((await learner.ask('GET', '/mistakes')).json().mistakes).toEqual([]);
  });

  it('is reviewed like words, and belongs to one learner', async () => {
    const { learner, join, talk } = await setup();
    const stranger = await join('stranger');
    await talk();
    const [{ id }] = (await learner.ask('GET', '/mistakes')).json().mistakes;
    expect((await stranger.ask('POST', `/mistakes/${id}/review`, { grade: 'easy' })).statusCode).toBe(404);
    expect((await stranger.ask('DELETE', `/mistakes/${id}`)).statusCode).toBe(404);

    const { mistake: reviewed } = (await learner.ask('POST', `/mistakes/${id}/review`, { grade: 'good' })).json();
    expect(reviewed).toMatchObject({ intervalDays: 2, status: 'learning', due: false });
    // The phone sends a review again when it never got the answer
    const late = { grade: 'good', at: reviewed.lastUsedAt };
    const { mistake: same } = (await learner.ask('POST', `/mistakes/${id}/review`, late)).json();
    expect(same).toMatchObject({ intervalDays: 2, lastUsedAt: reviewed.lastUsedAt });
    // Made again: it is due tomorrow, not in two days
    await talk();
    const [again] = (await learner.ask('GET', '/mistakes')).json().mistakes;
    expect(again).toMatchObject({ seenCount: 2, intervalDays: 1, due: false });

    expect((await learner.ask('DELETE', `/mistakes/${id}`)).json()).toEqual({ deleted: true });
    expect((await learner.ask('GET', '/mistakes')).json().mistakes).toEqual([]);
  });

  it('never grows without end', async () => {
    const { store, learner } = await setup();
    for (let i = 0; i < 6; i += 1) {
      await store.noteMistake(learner.id, { ...mistake(`wrong ${i}`, `right ${i}`), source: 'talk' });
    }
    const [newest] = await store.listMistakes(learner.id);
    await store.updateMistake(learner.id, newest.id, { status: 'mastered', easeFactor: 2.5, intervalDays: 20, lastUsedAt: null });
    await store.trimMistakes(learner.id, 4);
    // The learned one goes first, then the oldest
    expect((await store.listMistakes(learner.id)).map((m) => m.said)).toEqual(['wrong 4', 'wrong 3', 'wrong 2', 'wrong 1']);
  });
});

describe('Plan, exam date and level test', () => {
  it('keeps the plan of the morning and ticks what is done', async () => {
    const { learner, talk } = await setup();
    const morning = (await learner.ask('GET', '/plan/today')).json();
    // The ten words of the day are still on their way, and in the plan already
    const planned = ['level', 'words', 'sound', 'talk'];
    expect(morning.steps.map((s: { kind: string }) => s.kind)).toEqual(planned);
    expect(morning.steps.every((s: { done: boolean }) => !s.done)).toBe(true);
    await talk();
    await talk();
    const later = (await learner.ask('GET', '/plan/today')).json();
    expect(later.steps.map((s: { kind: string }) => s.kind)).toEqual(planned); // the new mistake waits for tomorrow
    expect(later.steps.find((s: { kind: string }) => s.kind === 'talk').done).toBe(true);
    expect(later.dueMistakes).toBe(1);
  });

  it('counts a call as a talk', async () => {
    const { learner, store } = await setup();
    await store.incrementDailyUsage(learner.id, getTashkentDateKey(), 'liveSecUsed', 60);
    const { steps } = (await learner.ask('GET', '/plan/today')).json();
    expect(steps.find((s: { kind: string }) => s.kind === 'talk').done).toBe(true);
  });

  it('counts down to the exam', async () => {
    const { learner } = await setup();
    const today = getTashkentDateKey();
    const examDate = shiftDateKeyDays(today, 24);
    const saved = await learner.ask('PATCH', '/account/profile', { examDate });
    expect(saved.json().user.examDate).toBe(examDate);
    expect((await learner.ask('GET', '/plan/today')).json().exam).toEqual({ date: examDate, daysLeft: 24 });
    expect((await learner.ask('PATCH', '/account/profile', { examDate: '2020-01-01' })).statusCode).toBe(400);
    await learner.ask('PATCH', '/account/profile', { displayName: 'Lola' });
    expect((await learner.ask('GET', '/plan/today')).json().exam).not.toBeNull();
    await learner.ask('PATCH', '/account/profile', { examDate: null });
    expect((await learner.ask('GET', '/plan/today')).json().exam).toBeNull();
  });

  it('sets the level from the test, free once a week', async () => {
    const { app, store, learner } = await setup();
    const start = () => learner.ask('POST', '/exams', { kind: 'LEVEL' });
    const take = async () => {
      const { exam } = (await start()).json();
      const body = `--b\r\nContent-Disposition: form-data; name="taskId"\r\n\r\nlevel-1\r\n--b\r\nContent-Disposition: form-data; name="audio"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\nvoice\r\n--b--\r\n`;
      await app.inject({
        method: 'POST',
        url: `/api/v1/exams/${exam.id}/answers`,
        headers: { ...learner.headers, 'content-type': 'multipart/form-data; boundary=b' },
        payload: body,
      });
      return (await learner.ask('POST', `/exams/${exam.id}/finish`)).json();
    };
    const { exam, userProgress } = await take();
    expect(exam.report).toMatchObject({ cefr: 'B1', score: 59, marks: null, criteria: null });
    expect(userProgress).toMatchObject({ currentCefr: 'B1', cefrScore: 59 });
    const user = await store.getUserById(learner.id);
    expect(user).toMatchObject({ cefrLevel: 'B1', cefrScore: 59 });
    expect(user?.levelTestedAt).toBeTruthy();
    expect((await learner.ask('GET', '/mistakes')).json().mistakes[0]).toMatchObject({ source: 'exam' });

    expect((await start()).statusCode).toBe(200); // the second one takes today's free exam
    await store.finishExamAttempt(learner.id, (await store.listExamAttempts(learner.id))[0].id, { report: exam.report, score: 1, cefr: 'A1' });
    expect((await start()).statusCode).toBe(429);
  });

  it('reports the week', async () => {
    const { learner, talk } = await setup();
    await talk();
    const { week } = (await learner.ask('GET', '/report/week')).json();
    expect(week).toMatchObject({ seconds: 12, secondsBefore: 0, turns: 1, activeDays: 1, clarityPct: 80 });
    expect(week.days.at(-1)).toEqual({ dateKey: getTashkentDateKey(), seconds: 12 });
  });
});

describe('What the AI remembers', () => {
  it('can be corrected, and corrected facts do not come back', async () => {
    const { store, llm, learner, talk } = await setup();
    expect((await learner.ask('PATCH', '/memory/profile', { forget: 'x' })).statusCode).toBe(404);
    await talk();
    const { memory } = (await learner.ask('GET', '/memory/profile')).json();
    expect(memory.knownFacts).toEqual(['U backend dasturchisi bo‘lib ishlaydi', 'Toshkentda yashaydi']);

    const forgot = (await learner.ask('PATCH', '/memory/profile', { forget: memory.knownFacts[0] })).json().memory;
    expect(forgot.knownFacts).toEqual(['Toshkentda yashaydi']);
    expect(forgot.personaSummary).toBe(''); // it told the same thing
    const fixed = (
      await learner.ask('PATCH', '/memory/profile', { replace: 'Toshkentda yashaydi', by: 'Men, Dilnoza, Samarqandda yashayman' })
    ).json().memory;
    expect(fixed.knownFacts).toHaveLength(1);
    expect(fixed.knownFacts[0]).toContain('Samarqandda');
    expect(fixed.knownFacts[0]).not.toContain('Dilnoza');

    await talk();
    const next = await analyzeAndUpdateLearnerMemory(store, learner.id, { generateFn: llm });
    expect(next?.knownFacts).toEqual(fixed.knownFacts); // the AI answered with both old facts again
    expect(llm.mock.calls.at(-1)?.[0]).toContain('Never write or hint at them again');

    const cleared = (await learner.ask('PATCH', '/memory/profile', { clear: true })).json().memory;
    expect(cleared).toMatchObject({ knownFacts: [], weaknesses: [], personaSummary: '' });
    const after = await analyzeAndUpdateLearnerMemory(store, learner.id, { generateFn: llm });
    expect(after?.knownFacts).toEqual([]);
  });
});

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CERTIFICATE_LEVELS, CERTIFICATE_MARKS, EXAM_SETS } from '../../api/src/domain/exams.ts';
import { ExamReportView } from '../src/components/ExamReport.tsx';
import { loadLanguage, TRANSLATIONS } from '../src/i18n/translations.ts';
import { ApiError } from '../src/lib/apiClient.ts';
import { toSpeechRate } from '../src/lib/audioRecorder.ts';
import {
  AnswerPost,
  clock,
  Examiner,
  marksOf,
  nextCertificate,
  nextTask,
  paceOf,
  partIntro,
} from '../src/lib/exam.ts';
import { MAX_PICTURE_PARTS, PICTURES } from '../src/lib/pictures.ts';
import type { ExamAttempt, ExamReport, ExamTask, UiLang } from '../src/types.ts';

await Promise.all((['uz_cyrl', 'ru', 'en'] as const).map(loadLanguage));
afterEach(() => vi.unstubAllGlobals());

const LANGS: UiLang[] = ['uz_latn', 'uz_cyrl', 'ru', 'en'];
const [certificate] = EXAM_SETS;
const ielts = EXAM_SETS.find((set) => set.kind === 'IELTS')!;
const level = EXAM_SETS.find((set) => set.kind === 'LEVEL')!;

const report: ExamReport = {
  score: 57,
  certificate: 'B2',
  cefr: 'B2',
  marks: { '1.1': 5, '1.2': 4, '2': 4, '3': 3 },
  criteria: null,
  clarityPct: 84,
  pace: { talkSec: 320, allowedSec: 435, longPauses: 7, longestPauseSec: 2.4, wordsPerMin: 118 },
  summary: 'Fikrlaringiz aniq.',
  strong: ['Savollarga to‘liq javob berdingiz'],
  improve: [{ title: 'O‘tgan zamon', advice: 'Yesterday bilan went ayting.' }],
  mistakes: [
    {
      taskId: '1.1-1',
      said: 'I go yesterday',
      correct: 'I went yesterday',
      why: 'O‘tgan zamon',
      kind: 'grammar',
    },
  ],
  better: { taskId: '2-1', text: 'Last summer my flight was cancelled.' },
};
const exam: ExamAttempt = {
  id: 'e1',
  kind: 'MULTILEVEL',
  score: 57,
  cefr: 'B2',
  startedAt: '2026-12-25T08:00:00.000Z',
  finishedAt: '2026-12-25T08:14:00.000Z',
  tasks: certificate.tasks,
  answers: [
    { taskId: '1.1-1', transcript: 'I go yesterday', seconds: 20, rhythm: null, clarityPct: null },
  ],
  report,
};

describe('Exam pictures', () => {
  it('exist for every question of the API and stay small', () => {
    const asked = EXAM_SETS.flatMap((set) => set.tasks.flatMap((task) => task.pictures ?? []));
    expect(asked.length).toBeGreaterThan(40);
    for (const picture of asked) {
      expect(Object.keys(PICTURES)).toContain(picture.id);
      expect(picture.shows).toMatch(/^[A-Z].{20,}\.$/);
    }
    expect(new Set(asked.map((picture) => picture.id)).size).toBe(Object.keys(PICTURES).length);
    for (const [name, { parts }] of Object.entries(PICTURES)) {
      expect(parts.length + 3, name).toBeLessThanOrEqual(MAX_PICTURE_PARTS);
      for (const part of parts) {
        const numbers = [...part.at, ...part.size, ...part.form, ...(part.turn ?? [])];
        expect(numbers.every(Number.isFinite), name).toBe(true);
        expect(Math.min(...part.size), name).toBeGreaterThan(0);
      }
    }
  });
});

describe('Exam room', () => {
  it('explains every part of both exams in all languages', () => {
    for (const lang of LANGS) {
      const t = TRANSLATIONS[lang];
      for (const set of [certificate, ielts, level]) {
        for (const part of new Set(set.tasks.map((task) => task.part))) {
          expect(partIntro(set.kind, part, t), `${lang} ${set.kind} ${part}`).not.toBe('');
        }
      }
    }
  });

  it('goes on where the exam was interrupted', () => {
    const answer = (taskId: string) => ({ ...exam.answers[0], taskId });
    expect(nextTask({ tasks: exam.tasks, answers: [] })).toBe(0);
    expect(nextTask({ tasks: exam.tasks, answers: [answer('1.1-1'), answer('1.1-2')] })).toBe(2);
    expect(nextTask({ tasks: exam.tasks, answers: exam.tasks.map((t) => answer(t.id)) })).toBe(-1);
  });

  it('shows the time that is left', () => {
    expect([120, 60, 59.4, 9.1, 0, -3].map(clock)).toEqual([
      '2:00',
      '1:00',
      '1:00',
      '0:10',
      '0:00',
      '0:00',
    ]);
  });

  it('reads the whole task of the last part', () => {
    const last = certificate.tasks.at(-1) as ExamTask;
    expect(Examiner.textOf(last)).toContain('both sides');
    for (const set of EXAM_SETS) {
      for (const task of set.tasks) expect(Examiner.textOf(task).length).toBeLessThanOrEqual(500);
    }
  });
});

describe('Answers on their way', () => {
  const clip = new Blob(['x']);
  const now = async () => undefined;

  it('are sent side by side and tried again after a lost connection', async () => {
    const tries: string[] = [];
    const post = new AnswerPost(
      async (taskId) => {
        tries.push(taskId);
        if (taskId === 'b' && tries.filter((id) => id === 'b').length < 3)
          throw new TypeError('offline');
        return { heard: taskId !== 'c' };
      },
      undefined,
      now,
    );
    for (const id of ['a', 'b', 'c']) post.add(id, clip);
    await post.settle();
    expect(post.progress).toEqual({ sent: 3, all: 3 });
    expect(post.wasSilent('c')).toBe(true);
    expect(post.wasSilent('a')).toBe(false);
    expect(tries.filter((id) => id === 'b')).toHaveLength(3);
  });

  it('wait in memory until the connection is back', async () => {
    let online = false;
    const send = vi.fn(async () => {
      if (!online) throw new TypeError('offline');
      return { heard: true };
    });
    const post = new AnswerPost(send, undefined, now);
    post.add('a', clip);
    await expect(post.settle()).rejects.toThrow('offline');
    expect(post.progress).toEqual({ sent: 0, all: 1 });
    online = true;
    post.retry();
    await post.settle();
    expect(post.progress).toEqual({ sent: 1, all: 1 });
  });

  it('do not hold up the exam when the server refuses one for good', async () => {
    const send = vi.fn(async () => {
      throw new ApiError(413, 'ANSWER_TOO_LONG', 'too long');
    });
    const post = new AnswerPost(send, undefined, now);
    post.add('a', clip);
    await post.settle();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('are recorded at the rate speech is sent in', () => {
    const wave = Float32Array.from({ length: 48_000 }, (_, i) =>
      Math.sin((i / 48_000) * 2 * Math.PI * 200),
    );
    const small = toSpeechRate(wave, 48_000);
    expect(small).toHaveLength(16_000);
    expect(Math.max(...small)).toBeGreaterThan(0.98);
    expect(small[20]).toBeCloseTo(Math.sin((20 / 16_000) * 2 * Math.PI * 200), 1);
    expect(toSpeechRate(wave.subarray(0, 100), 16_000)).toHaveLength(100);
  });
});

describe('Exam report', () => {
  const render = (over: Partial<ExamReport> = {}, uiLang: UiLang = 'uz_latn', kind = exam.kind) => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    return renderToStaticMarkup(
      createElement(ExamReportView, {
        token: 't',
        exam: { ...exam, kind, report: { ...report, ...over } },
        uiLang,
        targetAccent: 'US',
        onBack: () => undefined,
      }),
    );
  };

  it('uses the scale and the levels of the API', () => {
    const t = TRANSLATIONS.uz_latn;
    expect(marksOf(report, t)).toEqual(
      ['1.1', '1.2', '2', '3'].map((part) => ({
        label: t.examPart(part),
        value: report.marks?.[part],
        max: CERTIFICATE_MARKS[part],
      })),
    );
    for (const { level, from } of CERTIFICATE_LEVELS) {
      expect(nextCertificate(from - 4)).toEqual({ level, points: 4 });
    }
    expect(nextCertificate(70)).toBeNull();
    expect([80, 118, 220].map(paceOf)).toEqual(['slow', 'fine', 'fast']);
  });

  it('shows the result, the mistakes and an honest note in every language', () => {
    for (const lang of LANGS) {
      const t = TRANSLATIONS[lang];
      const html = render({}, lang);
      expect(html).toContain('B2');
      expect(html).toContain('I went yesterday');
      expect(html).toContain(t.examEstimate.slice(0, 20));
      expect(html).toContain(t.examToNext('C1', 8));
      expect(html).not.toContain(t.examPronNotRated);
      expect(html.match(/<details/g)).toHaveLength(8);
      expect(html).toContain(t.examNoAnswer);
    }
  });

  it('shows a level instead of a score after a level test', () => {
    for (const lang of LANGS) {
      const t = TRANSLATIONS[lang];
      const html = render({ score: 59, certificate: null, cefr: 'B1', marks: null }, lang, 'LEVEL');
      expect(html).toContain('<strong class="exam-score">B1</strong>');
      expect(html).toContain(t.levelNote);
      expect(html).not.toContain(t.examCriteriaTitle);
      expect(html).not.toContain(t.examEstimateIelts);
    }
  });

  it('says when pronunciation was not measured instead of showing a number', () => {
    const t = TRANSLATIONS.uz_latn;
    const html = render(
      {
        score: 6.5,
        certificate: null,
        marks: null,
        clarityPct: null,
        criteria: { fluency: 6.5, vocabulary: 7, grammar: 6, pronunciation: null },
      },
      'uz_latn',
      'IELTS',
    );
    expect(html).toContain('6.5');
    expect(html).toContain('—');
    expect(html).toContain(t.examPronNotRated);
    expect(html).toContain(t.examEstimateIelts.slice(0, 20));
  });
});

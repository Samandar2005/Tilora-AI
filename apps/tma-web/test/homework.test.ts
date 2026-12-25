import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newJoinCode, readJoinCode } from '../../api/src/domain/homework.ts';
import { GroupsSection } from '../src/components/GroupsSection.tsx';
import { HomeworkList } from '../src/components/HomeworkList.tsx';
import { HomeworkSpeak } from '../src/components/HomeworkSpeak.tsx';
import { Marks } from '../src/components/Marks.tsx';
import { Students, TeacherView } from '../src/components/TeacherView.tsx';
import { pickCards } from '../src/components/WordsView.tsx';
import { loadLanguage, TRANSLATIONS } from '../src/i18n/translations.ts';
import { ApiError, loadReport } from '../src/lib/apiClient.ts';
import { errorText } from '../src/lib/errorText.ts';
import { isOpenHomework, spacedCode, thingOfHomework } from '../src/lib/homework.ts';
import { nearDayText } from '../src/lib/profileHelpers.ts';
import type {
  GroupDetail,
  HomeworkItem,
  HomeworkTask,
  ScenarioItem,
  StudentRow,
  UserVocabWord,
} from '../src/types.ts';

await Promise.all((['uz_cyrl', 'ru', 'en'] as const).map(loadLanguage));
afterEach(() => vi.unstubAllGlobals());
const nothing = () => undefined;
const t = TRANSLATIONS.uz_latn;
const result = { score: 72, detail: null, attempts: 1, submittedAt: '' };
const homework = (task: HomeworkTask, over: Partial<HomeworkItem> = {}): HomeworkItem => ({
  id: `h-${task.kind}`,
  groupId: 'g1',
  title: `Title of ${task.kind}`,
  task,
  note: '',
  dueDate: '2026-12-28',
  groupName: 'B2 kechki',
  teacherName: 'Nodira Aliyeva',
  isLate: false,
  result: null,
  ...over,
});
const speak = homework({ kind: 'speak', question: 'Why do you learn English?' });

describe('Homework on the Today page', () => {
  const list = (items: HomeworkItem[]) =>
    renderToStaticMarkup(
      createElement(HomeworkList, {
        homework: items,
        scenarios: [],
        t,
        uiLang: 'uz_latn',
        onOpen: nothing,
      }),
    );

  it('puts what is still to do first, and says until when and for whom', () => {
    const html = list([
      homework({ kind: 'sound', ruleId: 3 }, { result }),
      homework({ kind: 'exam', exam: 'IELTS' }, { isLate: true }),
      speak,
    ]);
    const at = (text: string) => html.indexOf(text);
    expect(at('Title of speak')).toBeLessThan(at('Title of sound'));
    expect(at('Title of speak')).toBeLessThan(at('Title of exam'));
    expect(html).toContain('Muddati: 28-dekabr<');
    expect(html).toContain('Nodira Aliyeva');
    expect(html).toContain('72');
    expect(html).toContain(t.hwLate);
    expect(html.match(/row is-done/g)).toHaveLength(2);
  });

  it('is not there without a group', () => {
    expect(list([])).toBe('');
  });

  it('stays open while a weak result can still be made better', () => {
    expect(isOpenHomework(speak)).toBe(true);
    expect(isOpenHomework({ isLate: false, result: { ...result, score: 40 } })).toBe(true);
    expect(isOpenHomework({ isLate: false, result })).toBe(false);
    expect(isOpenHomework({ isLate: true, result: null })).toBe(false);
  });

  it('has a picture for every kind', () => {
    const scene = { slug: 'visa-us-f1-student', thing: null } as ScenarioItem;
    expect(thingOfHomework(speak.task, [])).toEqual({ solid: 'mic' });
    expect(thingOfHomework({ kind: 'scene', slug: scene.slug }, [scene])).toEqual({
      solid: 'passport',
    });
    expect(thingOfHomework({ kind: 'scene', slug: 'gone' }, [])).toEqual({ solid: 'bubbles' });
    expect(thingOfHomework({ kind: 'sound', ruleId: 7 }, [])).toMatchObject({ mouth: 7 });
  });

  it('opens a deck of its own words: the unlearned ones, or all for another round', () => {
    const word = (name: string) => ({ id: name, word: name }) as UserVocabWord;
    const all = ['reliable', 'commute', 'other'].map(word);
    const names = (cards: UserVocabWord[]) => cards.map((card) => card.word);
    expect(names(pickCards(['Reliable', 'commute'], [all[1], all[2]], all))).toEqual(['commute']);
    expect(names(pickCards(['Reliable', 'commute'], [all[2]], all))).toEqual([
      'reliable',
      'commute',
    ]);
  });
});

describe('A spoken answer', () => {
  it('begins with the question, the teacher’s note and the microphone', () => {
    const html = renderToStaticMarkup(
      createElement(HomeworkSpeak, {
        token: 't',
        homework: { ...speak, title: 'Why do you learn English?', note: 'Kamida 1 daqiqa', result },
        targetAccent: 'US',
        t,
        onClose: nothing,
        onDone: nothing,
        onQuotaUpdated: nothing,
        onProgressUpdated: nothing,
      }),
    );
    expect(html).toContain('Why do you learn English?');
    expect(html).toContain('Nodira Aliyeva: Kamida 1 daqiqa');
    expect(html).toContain(t.hwBest(72));
    expect(html).toContain(`aria-label="${t.hwAnswer}"`);
  });

  it('shows the best answer again, and offers another try as long as there is one', () => {
    const detail = {
      transcript: 'I learn it for my work.',
      marks: { content: 8, grammar: 6, vocabulary: 7 },
      clarityPct: null,
      mistakes: [],
      comment: 'Fikr aniq.',
    };
    const sheet = (over: Partial<HomeworkItem>, attempts = 1) =>
      renderToStaticMarkup(
        createElement(HomeworkSpeak, {
          token: 't',
          homework: { ...speak, result: { ...result, detail, attempts }, ...over },
          targetAccent: 'US',
          t,
          onClose: nothing,
          onDone: nothing,
          onQuotaUpdated: nothing,
          onProgressUpdated: nothing,
        }),
      );
    expect(sheet({})).toContain('I learn it for my work.');
    expect(sheet({})).toContain(t.courseAgain);
    expect(sheet({}, 5)).toContain(t.errNoAttempts);
    expect(sheet({}, 5)).not.toContain(t.courseAgain);
    expect(sheet({ isLate: true })).toContain(t.errHomeworkClosed);
    expect(sheet({ isLate: true })).not.toContain(t.courseAgain);
  });

  it('writes a near day without its year in every language', () => {
    const days = (['uz_latn', 'uz_cyrl', 'ru', 'en'] as const).map((lang) =>
      nearDayText('2026-12-28', lang),
    );
    expect(days).toEqual(['28-dekabr', '28 декабрь', '28 декабря', '28 December']);
  });

  it('shows no clarity when nobody listened to the voice', () => {
    const marks = (clarityPct: number | null) =>
      renderToStaticMarkup(
        createElement(Marks, {
          t,
          detail: {
            transcript: '',
            marks: { content: 8, grammar: 6, vocabulary: 7 },
            clarityPct,
            mistakes: [],
            comment: '',
          },
        }),
      );
    expect(marks(81)).toContain('81%');
    expect(marks(null)).toContain('–');
    expect(marks(null)).not.toContain('0%');
  });
});

describe('Joining a group', () => {
  const section = (over: Partial<ComponentProps<typeof GroupsSection>> = {}) =>
    renderToStaticMarkup(
      createElement(GroupsSection, {
        token: 't',
        t,
        groups: [],
        isTeacher: false,
        onChanged: nothing,
        onOpenTeacher: nothing,
        ...over,
      }),
    );

  it('asks for a code, and lists whose groups one is in', () => {
    expect(section()).toContain(t.groupCodeLabel);
    expect(section()).toContain(t.teacherInvite);
    const html = section({
      groups: [{ id: 'g1', name: 'B2 kechki', teacherName: 'Nodira' }],
      isTeacher: true,
    });
    expect(html).toContain(t.groupOf('Nodira'));
    expect(html).toContain(t.groupLeave);
    expect(html).not.toContain(t.teacherInvite);
  });

  it('tells what the teacher will see, in every language', () => {
    for (const lang of ['uz_latn', 'uz_cyrl', 'ru', 'en'] as const) {
      expect(TRANSLATIONS[lang].groupConsent.length).toBeGreaterThan(120);
    }
  });

  it('spaces a code so that it can be read out, and it is still the same code', () => {
    const code = newJoinCode((max) => max - 1);
    expect(spacedCode(code)).toBe('999 999');
    expect(readJoinCode(spacedCode('K7M2PX'))).toBe('K7M2PX');
  });
});

describe('The page of a teacher', () => {
  const page = (over: Partial<ComponentProps<typeof TeacherView>> = {}) =>
    renderToStaticMarkup(
      createElement(TeacherView, {
        token: 't',
        uiLang: 'uz_latn',
        groups: [],
        rules: [],
        scenarios: [],
        onGroupsChanged: async () => undefined,
        onBack: nothing,
        ...over,
      }),
    );
  const group = { id: 'g1', name: 'B2 kechki', code: 'K7M2PX', inviteLink: null };

  it('starts with opening a group, and then shows its code', () => {
    expect(page()).toContain(t.groupCreate);
    const html = page({ groups: [group] });
    expect(html).toContain('K7M 2PX');
    expect(html).not.toContain(t.groupCreate);
    expect(html).not.toContain('t.me/share'); // no bot, no link
    const link = 'https://t.me/tiloraAi_bot?start=join_K7M2PX';
    expect(page({ groups: [{ ...group, inviteLink: link }] })).toContain(encodeURIComponent(link));
  });

  it('shows of a student what was measured, and a dash for what was not', () => {
    const student: StudentRow = {
      userId: 'u1',
      name: 'Aziz Karimov',
      cefrLevel: 'B1',
      weekMinutes: 34,
      lastActiveDate: '2026-12-24',
      clarityPct: null,
      weakRuleId: 1,
      results: {},
      average: 81,
    };
    const rules = [{ id: 1, ipa: '/θ/', title: { uz_latn: 'Jarangsiz th /θ/' } }];
    const students = (list: StudentRow[]) =>
      renderToStaticMarkup(
        createElement(Students, {
          detail: { group, students: list, homework: [] } as GroupDetail,
          t,
          uiLang: 'uz_latn',
          rules,
          onOpen: nothing,
        } as unknown as ComponentProps<typeof Students>),
      );
    const html = students([student]);
    expect(html).toContain('Aziz Karimov');
    expect(html).toContain('34 daqiqa');
    expect(html).toContain('24-dekabr<');
    expect(html).toContain('Jarangsiz th');
    expect(html).toContain('mark num strong');
    expect(html).toContain('–');
    expect(html).not.toContain('null');
    expect(students([])).toContain(t.studentsNone);
  });

  it('saves the report under the name the server gives it', async () => {
    vi.stubGlobal('fetch', async () => {
      const name = encodeURIComponent('Ўқувчилар 2026-12-25.xlsx');
      return new Response('x', {
        headers: { 'Content-Disposition': `attachment; filename*=UTF-8''${name}` },
      });
    });
    expect((await loadReport('t', 'g1')).name).toBe('Ўқувчилар 2026-12-25.xlsx');
  });

  it('explains refusals in the language of the interface', () => {
    const say = (code: string, status = 409) => errorText(new ApiError(status, code, 'x'), t);
    expect(say('WRONG_CODE', 404)).toBe(t.errWrongCode);
    expect(say('OWN_GROUP')).toBe(t.errOwnGroup);
    expect(say('GROUP_FULL')).toBe(t.errGroupFull);
    expect(say('NO_ATTEMPTS_LEFT')).toBe(t.errNoAttempts);
  });
});

import {
  isHomework,
  scoreOfWords,
  type GroupRecord,
  type HomeworkDone,
  type HomeworkRecord,
  type HomeworkResultRecord,
  type HomeworkTask,
} from '../domain/homework.js';
import { getRuleById, type UiLang } from '../domain/phonetics.js';
import type { TiloraStore, UserRecord } from '../store/tiloraStore.js';
import { getTashkentDateKey } from './quotaGuard.js';
import { findScene } from './sceneBook.js';
import type { Cell, Sheet } from './xlsx.js';

/** After the last day only those who have not handed anything in still can, and it is marked late. */
export const isClosed = (homework: HomeworkRecord, result: HomeworkResultRecord | undefined) =>
  result !== undefined && homework.dueDate < getTashkentDateKey();

/** How much homework is waiting for a student. */
export async function countOpenHomework(store: TiloraStore, userId: string): Promise<number> {
  const today = getTashkentDateKey();
  const groups = await store.listMemberships(userId);
  if (groups.length === 0) return 0;
  const given = (await store.listHomework(groups.map((group) => group.id))).filter(
    (item) => item.dueDate >= today,
  );
  const saved = await store.listHomeworkResults(
    given.map((item) => item.id),
    userId,
  );
  const results = await resultsOf(store, userId, given, saved);
  return given.filter((item) => !results.has(item.id)).length;
}

/** Credits something finished in the app to every homework that asked for it. */
export async function creditHomework(
  store: TiloraStore,
  userId: string,
  done: HomeworkDone,
): Promise<void> {
  try {
    const groups = await store.listMemberships(userId);
    if (groups.length === 0) return;
    const given = (await store.listHomework(groups.map((group) => group.id))).filter((item) =>
      isHomework(item.task, done),
    );
    const saved = await store.listHomeworkResults(
      given.map((item) => item.id),
      userId,
    );
    for (const homework of given) {
      if (
        isClosed(
          homework,
          saved.find((item) => item.homeworkId === homework.id),
        )
      )
        continue;
      await store.saveHomeworkResult({
        homeworkId: homework.id,
        userId,
        score: Math.round(done.score),
        detail: null,
      });
    }
  } catch (err) {
    // What the learner has just done is saved already and must not fail because of this
    console.error('[Homework]', err instanceof Error ? err.message : err);
  }
}

/** Whether a teacher gave this scene: then it is open without Pro, too. */
export async function isGivenScene(
  store: TiloraStore,
  userId: string,
  slug: string,
): Promise<boolean> {
  const groups = await store.listMemberships(userId);
  if (groups.length === 0) return false;
  const given = await store.listHomework(groups.map((group) => group.id));
  return given.some(({ task }) => task.kind === 'scene' && task.slug === slug);
}

const EXAM_NAMES: Record<'MULTILEVEL' | 'IELTS', Record<UiLang, string>> = {
  MULTILEVEL: {
    uz_latn: 'Milliy sertifikat imtihoni',
    uz_cyrl: 'Миллий сертификат имтиҳони',
    ru: 'Экзамен на национальный сертификат',
    en: 'National certificate exam',
  },
  IELTS: {
    uz_latn: 'IELTS Speaking imtihoni',
    uz_cyrl: 'IELTS Speaking имтиҳони',
    ru: 'Экзамен IELTS Speaking',
    en: 'IELTS Speaking exam',
  },
};
const SOUND: Record<UiLang, string> = {
  uz_latn: 'Tovush',
  uz_cyrl: 'Товуш',
  ru: 'Звук',
  en: 'Sound',
};

/** What a homework is called, in the language of whoever looks at it. */
export async function titleOf(
  store: TiloraStore,
  task: HomeworkTask,
  lang: UiLang,
): Promise<string> {
  switch (task.kind) {
    case 'speak':
      return task.question;
    case 'scene':
      return (await findScene(store, '', task.slug))?.titleJson[lang] ?? task.slug;
    case 'sound':
      return `${SOUND[lang]} ${getRuleById(task.ruleId)?.ipa ?? ''}`;
    case 'exam':
      return EXAM_NAMES[task.exam][lang];
    case 'words':
      return task.words.map((item) => item.word).join(', ');
  }
}

/** Puts the words of a homework among the student's own, once. */
export async function handOutWords(
  store: TiloraStore,
  userId: string,
  given: readonly HomeworkRecord[],
): Promise<void> {
  const lists = given.flatMap(({ task }) => (task.kind === 'words' ? [task.words] : []));
  if (lists.length === 0) return;
  const known = new Set(
    (await store.listVocabWords(userId)).map((item) => item.word.toLowerCase()),
  );
  for (const word of lists.flat()) {
    if (known.has(word.word.toLowerCase())) continue;
    known.add(word.word.toLowerCase());
    await store.upsertVocabWord({
      userId,
      assignedDate: getTashkentDateKey(),
      word: word.word,
      source: 'own', // the daily ten come on top of them
      ipa: word.ipa,
      partOfSpeech: word.partOfSpeech,
      cefrLevel: word.cefr,
      topic: 'homework',
      meaningLocalized: word.meaning,
      examplesJson: word.example
        ? [{ english: word.example.english, localized: word.example.meaning }]
        : [],
    });
  }
}

/** Results of a student, including word lists, which are counted from the words themselves. */
export async function resultsOf(
  store: TiloraStore,
  userId: string,
  given: readonly HomeworkRecord[],
  saved: readonly HomeworkResultRecord[],
): Promise<Map<string, HomeworkResultRecord>> {
  const results = new Map(
    saved.filter((item) => item.userId === userId).map((item) => [item.homeworkId, item]),
  );
  if (!given.some(({ task }) => task.kind === 'words')) return results;
  const vocab = await store.listVocabWords(userId);
  for (const { id, task, createdAt } of given) {
    if (task.kind !== 'words') continue;
    const score = scoreOfWords(task.words, vocab, createdAt);
    if (score === 0) continue;
    const names = new Set(task.words.map((item) => item.word.toLowerCase()));
    const last = vocab
      .filter((item) => names.has(item.word.toLowerCase()))
      .map((item) => item.lastUsedAt ?? '')
      .sort()
      .at(-1);
    results.set(id, {
      homeworkId: id,
      userId,
      score,
      detail: null,
      attempts: 1,
      submittedAt: last || createdAt,
    });
  }
  return results;
}

export interface StudentRow {
  userId: string;
  name: string;
  cefrLevel: string;
  /** Speaking in the last seven days. */
  weekMinutes: number;
  lastActiveDate: string | null;
  /** Average of the last seven days, if anything was measured. */
  clarityPct: number | null;
  weakRuleId: number | null;
  results: Record<string, { score: number; submittedAt: string; isLate: boolean }>;
  /** Over everything whose day has come, a missing homework as 0. */
  average: number | null;
}

const AT_ONCE = 8;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

async function rowOf(
  store: TiloraStore,
  user: UserRecord,
  homework: readonly HomeworkRecord[],
  saved: readonly HomeworkResultRecord[],
): Promise<StudentRow> {
  const [activity, stats, results] = await Promise.all([
    store.listActivity(user.id, new Date(Date.now() - WEEK_MS)),
    store.listPhonemeStats(user.id),
    resultsOf(store, user.id, homework, saved),
  ]);
  const seconds = activity.reduce((total, item) => total + item.seconds, 0);
  const clear = activity.flatMap((item) => item.clarityPct ?? []);
  const [weakest] = stats
    .filter((stat) => stat.attempts > 0 && stat.avgScore < 80)
    .sort((a, b) => a.avgScore - b.avgScore);
  const today = getTashkentDateKey();
  const counted = homework.filter(({ id, dueDate }) => dueDate < today || results.has(id));
  const sum = counted.reduce((total, { id }) => total + (results.get(id)?.score ?? 0), 0);
  return {
    userId: user.id,
    name: user.displayName,
    cefrLevel: user.cefrLevel,
    weekMinutes: seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : 0,
    lastActiveDate: user.lastActiveDate,
    clarityPct:
      clear.length > 0
        ? Math.round(clear.reduce((total, pct) => total + pct, 0) / clear.length)
        : null,
    weakRuleId: weakest?.ruleId ?? null,
    results: Object.fromEntries(
      homework.flatMap(({ id, task, dueDate }) => {
        const result = results.get(id);
        if (!result) return [];
        const { score, submittedAt } = result;
        // Words are practised again and again, so nobody knows any more when they were first learned
        const isLate = task.kind !== 'words' && getTashkentDateKey(new Date(submittedAt)) > dueDate;
        return [[id, { score, submittedAt, isLate }]];
      }),
    ),
    average: counted.length > 0 ? Math.round(sum / counted.length) : null,
  };
}

export interface GroupReport {
  students: StudentRow[];
  homework: Array<HomeworkRecord & { title: string; doneCount: number }>;
  saved: HomeworkResultRecord[];
}

/** Everything the teacher sees about a group. What students talk about is not part of it. */
export async function reportOn(
  store: TiloraStore,
  group: GroupRecord,
  lang: UiLang,
): Promise<GroupReport> {
  const [members, homework] = await Promise.all([
    store.listMembers(group.id),
    store.listHomework([group.id]),
  ]);
  const saved = await store.listHomeworkResults(homework.map((item) => item.id));
  const students: StudentRow[] = [];
  for (let i = 0; i < members.length; i += AT_ONCE) {
    const some = members.slice(i, i + AT_ONCE);
    students.push(...(await Promise.all(some.map((user) => rowOf(store, user, homework, saved)))));
  }
  students.sort((a, b) => a.name.localeCompare(b.name));
  return {
    students,
    homework: await Promise.all(
      homework.map(async (item) => ({
        ...item,
        title: await titleOf(store, item.task, lang),
        doneCount: students.filter((student) => student.results[item.id]).length,
      })),
    ),
    saved,
  };
}

const HEADINGS: Record<
  UiLang,
  { students: string; homework: string; answers: string; first: string[]; second: string[]; third: string[] }
> = {
  uz_latn: {
    students: 'O‘quvchilar',
    homework: 'Uy vazifalari',
    answers: 'Javoblar',
    first: ['Ism', 'Daraja', 'Haftada gapirgan, daqiqa', 'Oxirgi faol kun', 'Tushunarlilik, %', 'Eng zaif tovush', 'O‘rtacha baho'],
    second: ['Vazifa', 'Muddati', 'Izoh', 'Bajardi', 'O‘rtacha baho'],
    third: ['Ism', 'Savol', 'Topshirdi', 'Baho', 'Mazmun', 'Grammatika', 'So‘z boyligi', 'Tushunarlilik, %', 'Javob matni', 'Izoh'],
  },
  uz_cyrl: {
    students: 'Ўқувчилар',
    homework: 'Уй вазифалари',
    answers: 'Жавоблар',
    first: ['Исм', 'Даража', 'Ҳафтада гапирган, дақиқа', 'Охирги фаол кун', 'Тушунарлилик, %', 'Энг заиф товуш', 'Ўртача баҳо'],
    second: ['Вазифа', 'Муддати', 'Изоҳ', 'Бажарди', 'Ўртача баҳо'],
    third: ['Исм', 'Савол', 'Топширди', 'Баҳо', 'Мазмун', 'Грамматика', 'Сўз бойлиги', 'Тушунарлилик, %', 'Жавоб матни', 'Изоҳ'],
  },
  ru: {
    students: 'Ученики',
    homework: 'Домашние задания',
    answers: 'Ответы',
    first: ['Имя', 'Уровень', 'Говорил за неделю, мин', 'Последний день', 'Понятность, %', 'Слабый звук', 'Средний балл'],
    second: ['Задание', 'Срок', 'Комментарий', 'Выполнили', 'Средний балл'],
    third: ['Имя', 'Вопрос', 'Сдано', 'Балл', 'Содержание', 'Грамматика', 'Словарь', 'Понятность, %', 'Текст ответа', 'Комментарий'],
  },
  en: {
    students: 'Students',
    homework: 'Homework',
    answers: 'Answers',
    first: ['Name', 'Level', 'Spoken this week, min', 'Last active day', 'Clarity, %', 'Weakest sound', 'Average mark'],
    second: ['Homework', 'Due', 'Note', 'Done by', 'Average mark'],
    third: ['Name', 'Question', 'Handed in', 'Mark', 'Content', 'Grammar', 'Vocabulary', 'Clarity, %', 'Answer', 'Comment'],
  },
}; // prettier-ignore

const FIRST_WIDTHS = [26, 9, 16, 16, 15, 15, 13];
const SECOND_WIDTHS = [52, 13, 36, 12, 13];
const THIRD_WIDTHS = [26, 42, 13, 8, 11, 12, 12, 15, 70, 60];

const columns = (titles: string[], widths: number[]) =>
  titles.map((title, i) => ({ title, width: widths[i] ?? 14 }));

/** The report as sheets for Excel: the students, the homework, and every spoken answer. */
export function sheetsOf({ students, homework, saved }: GroupReport, lang: UiLang): Sheet[] {
  const head = HEADINGS[lang];
  const names = new Map(students.map((student) => [student.userId, student.name]));
  const short = (title: string) => (title.length > 40 ? `${title.slice(0, 39)}…` : title);
  const answers = homework.flatMap((item): Cell[][] =>
    item.task.kind !== 'speak'
      ? []
      : saved.flatMap(({ homeworkId, userId, score, detail, submittedAt }): Cell[][] =>
          homeworkId !== item.id || !detail || !names.has(userId)
            ? []
            : [
                [
                  names.get(userId) ?? '',
                  item.title,
                  getTashkentDateKey(new Date(submittedAt)),
                  score,
                  detail.marks.content,
                  detail.marks.grammar,
                  detail.marks.vocabulary,
                  detail.clarityPct,
                  detail.transcript,
                  detail.comment,
                ],
              ],
        ),
  );
  return [
    {
      name: head.students,
      columns: [
        ...columns(head.first, FIRST_WIDTHS),
        ...homework.map((item) => ({ title: `${short(item.title)}\n${item.dueDate}`, width: 18 })),
      ],
      rows: students.map((student) => [
        student.name,
        student.cefrLevel,
        student.weekMinutes,
        student.lastActiveDate,
        student.clarityPct,
        student.weakRuleId === null ? null : (getRuleById(student.weakRuleId)?.ipa ?? null),
        student.average,
        ...homework.map((item) => student.results[item.id]?.score ?? null),
      ]),
    },
    {
      name: head.homework,
      columns: columns(head.second, SECOND_WIDTHS),
      rows: homework.map((item) => {
        const scores = students.flatMap((student) => student.results[item.id]?.score ?? []);
        return [
          item.title,
          item.dueDate,
          item.note,
          `${item.doneCount} / ${students.length}`,
          scores.length > 0
            ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length)
            : null,
        ];
      }),
    },
    { name: head.answers, columns: columns(head.third, THIRD_WIDTHS), rows: answers },
  ];
}

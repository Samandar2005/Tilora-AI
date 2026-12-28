import { shiftDateKeyDays } from './cefrProgress.js';
import { isSameFact } from './learnerFacts.js';
import type { UiLang } from './phonetics.js';

/** A text of the companion's pages. The talk is in Uzbek whatever the app is read in. */
export interface UzText {
  latn: string;
  cyrl: string;
}
const uz = (latn: string, cyrl: string): UzText => ({ latn, cyrl });

/** Which script the learner reads. */
export const inScript = (text: UzText, uiLang: UiLang): string =>
  uiLang === 'uz_cyrl' ? text.cyrl : text.latn;

const LETTER_PAIRS: Record<string, string> = {
  'o‘': 'ў', 'g‘': 'ғ', sh: 'ш', ch: 'ч', yo: 'ё', yu: 'ю', ya: 'я', ye: 'е',
}; // prettier-ignore
const LETTERS: Record<string, string> = {
  a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'ҳ', i: 'и', j: 'ж', k: 'к', l: 'л',
  m: 'м', n: 'н', o: 'о', p: 'п', q: 'қ', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'х',
  y: 'й', z: 'з', '’': 'ъ',
}; // prettier-ignore

/** Heard speech is written in Latin letters; this is the same for those who read Cyrillic. */
export function toCyrillic(text: string): string {
  return text.replace(/[A-Za-z][A-Za-z'‘’ʻʼ`]*/g, (word) => {
    if (/^[A-Z]{2,}$/.test(word)) return word; // IELTS, AQSH
    return word
      .replace(/([oOgG])['‘’ʻʼ`]/g, '$1‘')
      .replace(/['ʻʼ`]/g, '’')
      .replace(/^e/, 'э')
      .replace(/^E/, 'Э')
      .replace(/[oOgG]‘|[sScC][hH]|[yY](?:[uUaAeE]|[oO](?!‘))|[A-Za-z’]/g, (letters) => {
        const small = letters.toLowerCase();
        const cyrl = LETTER_PAIRS[small] ?? LETTERS[small] ?? letters;
        return letters[0] === small[0] ? cyrl : cyrl.toUpperCase();
      });
  });
}

export type MatePersonId = 'zilola' | 'temur';

/** Somebody to talk to in Uzbek. Things stand for them, never faces. */
export interface MatePerson {
  id: MatePersonId;
  name: UzText;
  voice: 'woman' | 'man';
  thing: string;
  about: Record<UiLang, string>;
  /** Who they are, for the AI. */
  character: string;
}

export const MATE_PEOPLE: readonly MatePerson[] = [
  {
    id: 'zilola',
    name: uz('Zilola', 'Зилола'),
    voice: 'woman',
    thing: 'piyola',
    about: {
      uz_latn: 'Kitobxon, samimiy, yaxshi tinglaydi',
      uz_cyrl: 'Китобхон, самимий, яхши тинглайди',
      ru: 'Любит книги, душевная, умеет слушать',
      en: 'Loves books, warm, a good listener',
    },
    character:
      'Zilola: warm and curious, loves books, old Samarkand and long talks over tea. She listens closely, asks about the reason behind an opinion and says her own view softly but clearly.',
  },
  {
    id: 'temur',
    name: uz('Temur', 'Темур'),
    voice: 'man',
    thing: 'registan',
    about: {
      uz_latn: 'Hazilkash, bahsni yaxshi ko‘radi',
      uz_cyrl: 'Ҳазилкаш, баҳсни яхши кўради',
      ru: 'Шутник, любит поспорить',
      en: 'Witty, enjoys a good argument',
    },
    character:
      'Temur: lively and witty, loves football, history and new technology. He enjoys a good argument, says straight out when he disagrees, and laughs about himself.',
  },
];

export const matePersonOf = (id: string): MatePerson =>
  MATE_PEOPLE.find((person) => person.id === id) ?? MATE_PEOPLE[0];

export const MATE_MODES = ['free', 'opinion', 'debate'] as const;
export type MateMode = (typeof MATE_MODES)[number];
/** Which side of a debate the learner is on. The companion takes the other one. */
export type MateSide = 'for' | 'against';

/** How the kind of a talk is kept with it. */
export const presetOf = (mode: MateMode, side: MateSide): string =>
  mode === 'debate' ? `debate_${side}` : mode;

export function readPreset(preset: string): { mode: MateMode; side: MateSide } {
  const side: MateSide = preset === 'debate_against' ? 'against' : 'for';
  if (preset.startsWith('debate')) return { mode: 'debate', side };
  return { mode: preset === 'opinion' ? 'opinion' : 'free', side };
}

/** Questions to think about together. One of them is the question of the day. */
export const OPINION_TOPICS: readonly UzText[] = [
  uz('Baxt nima: erishishmi yoki qanoatmi?', 'Бахт нима: эришишми ёки қаноатми?'),
  uz('Yaxshi do‘st qanday bo‘ladi?', 'Яхши дўст қандай бўлади?'),
  uz(
    'Sun’iy intellekt hayotimizni qanday o‘zgartiradi?',
    'Сунъий интеллект ҳаётимизни қандай ўзгартиради?',
  ),
  uz('Qaysi kitob yoki film sizni o‘zgartirgan?', 'Қайси китоб ёки фильм сизни ўзгартирган?'),
  uz(
    'Muvaffaqiyat uchun nima muhimroq: iste’dodmi, mehnatmi?',
    'Муваффақият учун нима муҳимроқ: истеъдодми, меҳнатми?',
  ),
  uz('Bolalikdagi qaysi odat hozir yetishmaydi?', 'Болаликдаги қайси одат ҳозир етишмайди?'),
  uz(
    'Yoshlar chet elga ketishi kerakmi yoki shu yerda qolishi?',
    'Ёшлар чет элга кетиши керакми ёки шу ерда қолиши?',
  ),
  uz('Pul odamni o‘zgartiradimi?', 'Пул одамни ўзгартирадими?'),
  uz(
    'Qaysi an’analarimizni albatta saqlab qolish kerak?',
    'Қайси анъаналаримизни албатта сақлаб қолиш керак?',
  ),
  uz(
    'Xatodan qo‘rqmaslikni qanday o‘rganish mumkin?',
    'Хатодан қўрқмасликни қандай ўрганиш мумкин?',
  ),
  uz('O‘n yildan keyin o‘zingizni qayerda ko‘rasiz?', 'Ўн йилдан кейин ўзингизни қаерда кўрасиз?'),
  uz('Vaqtni to‘g‘ri taqsimlash siri nimada?', 'Вақтни тўғри тақсимлаш сири нимада?'),
  uz('Ota-ona va farzand qanday do‘st bo‘la oladi?', 'Ота-она ва фарзанд қандай дўст бўла олади?'),
  uz(
    'Bitta kunga istalgan davrga borsangiz, qayerga borardingiz?',
    'Битта кунга исталган даврга борсангиз, қаерга борардингиз?',
  ),
];

/** Statements people can honestly see either way. Nothing here sets faiths, nations or parties apart. */
export const DEBATE_TOPICS: readonly UzText[] = [
  uz('Maktabda telefon taqiqlanishi kerak', 'Мактабда телефон тақиқланиши керак'),
  uz('Uydan ishlash ofisda ishlashdan yaxshiroq', 'Уйдан ишлаш офисда ишлашдан яхшироқ'),
  uz(
    'Oliy ma’lumotsiz ham muvaffaqiyatga erishsa bo‘ladi',
    'Олий маълумотсиз ҳам муваффақиятга эришса бўлади',
  ),
  uz('Shahar hayoti qishloq hayotidan yaxshiroq', 'Шаҳар ҳаёти қишлоқ ҳаётидан яхшироқ'),
  uz('To‘ylarni kichik va kamxarj qilish kerak', 'Тўйларни кичик ва камхарж қилиш керак'),
  uz(
    'Sun’iy intellekt o‘qituvchining o‘rnini bosa oladi',
    'Сунъий интеллект ўқитувчининг ўрнини боса олади',
  ),
  uz('Uyga vazifa bekor qilinishi kerak', 'Уйга вазифа бекор қилиниши керак'),
  uz('Kitob o‘qish film ko‘rishdan foydaliroq', 'Китоб ўқиш фильм кўришдан фойдалироқ'),
  uz(
    'Ijtimoiy tarmoqlar foydadan ko‘ra ko‘proq zarar keltiradi',
    'Ижтимоий тармоқлар фойдадан кўра кўпроқ зарар келтиради',
  ),
  uz('O‘z biznesi yollanib ishlashdan afzal', 'Ўз бизнеси ёлланиб ишлашдан афзал'),
  uz('Haftada to‘rt kun ishlash kerak', 'Ҳафтада тўрт кун ишлаш керак'),
  uz('Bolaga cho‘ntak puli berish kerak', 'Болага чўнтак пули бериш керак'),
];

/** The same question for everybody on one day, another one on the next. */
export function questionOfTheDay(dateKey: string): UzText {
  const day = Math.floor(Date.parse(`${dateKey}T00:00:00Z`) / 86_400_000);
  return OPINION_TOPICS[
    ((day % OPINION_TOPICS.length) + OPINION_TOPICS.length) % OPINION_TOPICS.length
  ];
}

/** One thing the learner has told about themselves. */
export interface MateFact {
  id: string;
  text: string;
  /** The day it is about, if it has one: an exam, a trip. */
  date: string | null;
  createdAt: string;
}

/** What the AI wants to keep after a line of the learner. */
export interface NewFact {
  text: string;
  date: string | null;
  /** The id of a known fact that is no longer true. */
  replaces: string | null;
}

export const MAX_FACTS = 60;
const MAX_NEW = 2;
/** After this many days a day in the learner's life is no longer news. */
const KEPT_DAYS = 14;

const isDateKey = (text: string | null): text is string =>
  text !== null && /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text));

export const isOver = (fact: Pick<MateFact, 'date'>, today: string): boolean =>
  fact.date !== null && fact.date < shiftDateKeyDays(today, -KEPT_DAYS);

/**
 * Decides which of the new facts to keep and which old ones have to go: those that are replaced, over,
 * or too many. `known` is newest first.
 */
export function chooseFacts(
  known: readonly MateFact[],
  found: readonly NewFact[],
  today: string,
): { add: Array<Pick<MateFact, 'text' | 'date'>>; drop: string[] } {
  const drop = new Set(known.filter((fact) => isOver(fact, today)).map((fact) => fact.id));
  const add: Array<Pick<MateFact, 'text' | 'date'>> = [];
  for (const { text: raw, date, replaces } of found.slice(0, MAX_NEW)) {
    const text = raw.trim();
    const old = known.find((fact) => fact.id === replaces);
    const isKnown = [...known.filter((fact) => fact !== old && !drop.has(fact.id)), ...add].some(
      (fact) => isSameFact(fact.text, text),
    );
    if (text.length < 4 || isKnown || old?.text === text) continue;
    if (old) drop.add(old.id);
    add.push({ text, date: isDateKey(date) ? date : null });
  }
  const kept = known.filter((fact) => !drop.has(fact.id));
  for (const fact of kept.slice(Math.max(0, MAX_FACTS - add.length))) drop.add(fact.id);
  return { add, drop: [...drop] };
}

/** What a debate is judged by, 1 to 10 each. */
export interface DebateMarks {
  argument: number;
  proof: number;
  answering: number;
  manner: number;
}

/** What stays of a talk that has ended. */
export interface MateRecap {
  summary: string;
  /** What the learner thinks, in one sentence. */
  view: string;
  /** Something to go on thinking about. */
  question: string;
  debate: null | {
    marks: DebateMarks;
    /** Out of 100, worked out here and not by the AI. */
    total: number;
    best: string;
    weak: string;
    stronger: string;
  };
  /** How many lines it was written for. */
  linesCount: number;
}

export const totalOf = (marks: DebateMarks): number =>
  Math.round(marks.argument * 3 + marks.proof * 2.5 + marks.answering * 3 + marks.manner * 1.5);

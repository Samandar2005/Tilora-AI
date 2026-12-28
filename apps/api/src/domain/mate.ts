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

export type MatePersonId =
  'zilola' | 'temur' | 'jahongir' | 'malika' | 'anvar' | 'nargiza' | 'sardor' | 'shahzoda';

/** Somebody to talk to in Uzbek. Things stand for them, never faces. */
export interface MatePerson {
  id: MatePersonId;
  name: UzText;
  voice: 'woman' | 'man';
  thing: string;
  about: Record<UiLang, string>;
  /** Who they are, for the AI. */
  character: string;
  /** How they sound, for a voice that can act. */
  manner: string;
  /**
   * Their voice when they talk, by the name Google gives it. None of its 2150 voices is Uzbek, and the
   * owner of the app has listened: those that sound like a person in Uzbek are Turkish and Russian ones.
   */
  liveVoice: string;
  /** Their voice for a model that reads, which makes other voices sound natural. */
  readVoice: string;
  /** What makes them out of the only two free Uzbek voices: percent faster, and hertz higher. */
  pace: number;
  pitch: number;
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
    manner: 'warm, bright and attentive',
    liveVoice: 'tr-tr-tutor-1',
    readVoice: 'Aoede',
    pace: 0,
    pitch: 0,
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
    manner: 'lively and teasing, with a smile in it',
    liveVoice: 'fenrir',
    readVoice: 'fenrir',
    pace: 4,
    pitch: 0,
  },
  {
    id: 'jahongir',
    name: uz('Jahongir', 'Жаҳонгир'),
    voice: 'man',
    thing: 'scales',
    about: {
      uz_latn: 'Tarix va siyosatni chuqur biladi, vazmin',
      uz_cyrl: 'Тарих ва сиёсатни чуқур билади, вазмин',
      ru: 'Знает историю и политику, вдумчивый',
      en: 'Knows history and politics, thoughtful',
    },
    character:
      'Jahongir: a historian of politics and power. He looks for who gains from what, compares with what happened before, and is afraid of no question.',
    manner: 'deep, weighty and unhurried, with a pause before what matters',
    liveVoice: 'ru-ru-concierge-1',
    readVoice: 'ru-ru-concierge-1',
    pace: -9,
    pitch: -6,
  },
  {
    id: 'malika',
    name: uz('Malika', 'Малика'),
    voice: 'woman',
    thing: 'mic',
    about: {
      uz_latn: 'Dadil jurnalist, o‘tkir savollar beradi',
      uz_cyrl: 'Дадил журналист, ўткир саволлар беради',
      ru: 'Смелая журналистка, задаёт острые вопросы',
      en: 'A bold journalist with sharp questions',
    },
    character:
      'Malika: a bold journalist. She cuts through fine words, asks the question others avoid and does not let a vague answer pass.',
    manner: 'quick, clear and insistent; the voice goes up at a question',
    liveVoice: 'pl-pl-podcaster-3',
    readVoice: 'ru-ru-podcaster-1',
    pace: 9,
    pitch: 6,
  },
  {
    id: 'anvar',
    name: uz('Anvar ota', 'Анвар ота'),
    voice: 'man',
    thing: 'notebook',
    about: {
      uz_latn: 'Ko‘pni ko‘rgan donishmand, maqollarga boy',
      uz_cyrl: 'Кўпни кўрган донишманд, мақолларга бой',
      ru: 'Мудрый старец, сыплет пословицами',
      en: 'A wise old man, rich in proverbs',
    },
    character:
      'Anvar ota: a wise old man who measures things by a long life. He is never in a hurry, puts a proverb where it fits and teases the young kindly.',
    manner: 'slow, warm and gravelly, like a grandfather',
    liveVoice: 'el-gr-storyteller-1',
    readVoice: 'zubenelgenubi',
    pace: -14,
    pitch: -14,
  },
  {
    id: 'nargiza',
    name: uz('Nargiza', 'Наргиза'),
    voice: 'woman',
    thing: 'bubbles',
    about: {
      uz_latn: 'Mayin, hamdard, ko‘nglingizni tushunadi',
      uz_cyrl: 'Майин, ҳамдард, кўнглингизни тушунади',
      ru: 'Мягкая, понимает, что у вас на душе',
      en: 'Gentle, understands how you feel',
    },
    character:
      'Nargiza: she knows people’s hearts well. She hears what is felt behind the words, names it gently and helps to put thoughts in order.',
    manner: 'soft, low and very calm',
    liveVoice: 'uk-ua-advisor-1',
    readVoice: 'Aoede',
    pace: -9,
    pitch: -8,
  },
  {
    id: 'sardor',
    name: uz('Sardor', 'Сардор'),
    voice: 'man',
    thing: 'coins',
    about: {
      uz_latn: 'G‘ayratli tadbirkor, pul va biznes ustasi',
      uz_cyrl: 'Ғайратли тадбиркор, пул ва бизнес устаси',
      ru: 'Энергичный предприниматель, знает толк в деле',
      en: 'An energetic businessman',
    },
    character:
      'Sardor: he thinks like a man of business: what it costs, what it brings, what to do tomorrow. He has no patience with excuses and catches fire at an idea.',
    manner: 'energetic, loud and full of drive',
    liveVoice: 'uk-ua-advisor-2',
    readVoice: 'zubenelgenubi',
    pace: 9,
    pitch: 8,
  },
  {
    id: 'shahzoda',
    name: uz('Shahzoda', 'Шаҳзода'),
    voice: 'woman',
    thing: 'cap',
    about: {
      uz_latn: 'Quvnoq talaba, hazil va yangiliklar',
      uz_cyrl: 'Қувноқ талаба, ҳазил ва янгиликлар',
      ru: 'Весёлая студентка, шутки и новости',
      en: 'A cheerful student, jokes and news',
    },
    character:
      'Shahzoda: playful and curious, at home in music, films, social networks and everything new. She laughs easily and says what the young really think.',
    manner: 'fast, bright and playful, with laughter in it',
    liveVoice: 'cs-cz-tutor-1',
    readVoice: 'ru-ru-podcaster-1',
    pace: 11,
    pitch: 16,
  },
];

/** The mobile app has room for these two only. */
export const FIRST_PEOPLE = MATE_PEOPLE.slice(0, 2);

export const matePersonOf = (id: string): MatePerson =>
  MATE_PEOPLE.find((person) => person.id === id) ?? MATE_PEOPLE[0];

/** How a line is said: percent faster, and hertz higher, than the companion usually speaks. */
const TONES = {
  calm: { pace: 0, pitch: 0 },
  cheerful: { pace: 6, pitch: 12 },
  excited: { pace: 12, pitch: 18 },
  caring: { pace: -9, pitch: -4 },
  thoughtful: { pace: -12, pitch: -8 },
  firm: { pace: -3, pitch: -14 },
  ironic: { pace: -5, pitch: 7 },
} as const;
export type MateTone = keyof typeof TONES;
export const MATE_TONES = Object.keys(TONES) as [MateTone, ...MateTone[]];

/** The voice of a line, for the Uzbek voices. */
export function deliveryOf(person: MatePerson, tone: MateTone = 'calm') {
  return {
    voice: person.voice,
    pace: person.pace + TONES[tone].pace,
    pitch: person.pitch + TONES[tone].pitch,
    /** Who says it when it is to sound like a person. */
    actor: {
      voiceName: person.readVoice,
      talkingVoice: person.liveVoice,
      manner: person.manner,
      tone,
    },
  };
}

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

/** Where people argue in earnest: power, faith, law. For talks in which no subject is closed. */
const OPEN_OPINIONS: readonly UzText[] = [
  uz('Korrupsiya nega yo‘qolmaydi?', 'Коррупция нега йўқолмайди?'),
  uz('So‘z erkinligining chegarasi bormi?', 'Сўз эркинлигининг чегараси борми?'),
  uz(
    'Odamlar nega siyosat haqida gapirishdan qo‘rqadi?',
    'Одамлар нега сиёсат ҳақида гапиришдан қўрқади?',
  ),
  uz(
    'Din va davlat munosabati qanday bo‘lishi kerak?',
    'Дин ва давлат муносабати қандай бўлиши керак?',
  ),
  uz('Urushlar nega to‘xtamaydi?', 'Урушлар нега тўхтамайди?'),
  uz(
    'Sovet davri bizga nima berdi va nimani oldi?',
    'Совет даври бизга нима берди ва нимани олди?',
  ),
  uz('Ajrashish uyatmi yoki huquqmi?', 'Ажрашиш уятми ёки ҳуқуқми?'),
  uz('Yoshlar nega chet elga ketmoqchi?', 'Ёшлар нега чет элга кетмоқчи?'),
];
const OPEN_DEBATES: readonly UzText[] = [
  uz(
    'Davlat rahbari ikki muddatdan ortiq saylanmasligi kerak',
    'Давлат раҳбари икки муддатдан ортиқ сайланмаслиги керак',
  ),
  uz(
    'Ijtimoiy tarmoqlarni davlat cheklamasligi kerak',
    'Ижтимоий тармоқларни давлат чекламаслиги керак',
  ),
  uz('O‘lim jazosi qaytarilishi kerak', 'Ўлим жазоси қайтарилиши керак'),
  uz('Harbiy xizmat ixtiyoriy bo‘lishi kerak', 'Ҳарбий хизмат ихтиёрий бўлиши керак'),
  uz('Boylar ko‘proq soliq to‘lashi kerak', 'Бойлар кўпроқ солиқ тўлаши керак'),
  uz('Atom elektr stansiyasi qurish to‘g‘ri qaror', 'Атом электр станцияси қуриш тўғри қарор'),
  uz(
    'Ota-ona farzandining turmush qurishiga aralashmasligi kerak',
    'Ота-она фарзандининг турмуш қуришига аралашмаслиги керак',
  ),
  uz('Maktabda jinsiy tarbiya darsi bo‘lishi kerak', 'Мактабда жинсий тарбия дарси бўлиши керак'),
];
/** Each kind in turn. The first ones keep their places: buttons in Telegram name them by number. */
export const ALL_OPINIONS: readonly UzText[] = [...OPINION_TOPICS, ...OPEN_OPINIONS];
export const ALL_DEBATES: readonly UzText[] = [...DEBATE_TOPICS, ...OPEN_DEBATES];

/** Both kinds of topics side by side, so that neither has to be looked for. */
export function mixed(topics: readonly UzText[]): UzText[] {
  const open = [...OPEN_OPINIONS, ...OPEN_DEBATES].filter((topic) => topics.includes(topic));
  const everyday = topics.filter((topic) => !open.includes(topic));
  const out: UzText[] = [];
  for (let i = 0; i < Math.max(open.length, everyday.length); i += 1) {
    out.push(...everyday.slice(i, i + 1), ...open.slice(i, i + 1));
  }
  return out;
}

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
  replaces: readonly string[];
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
  most = MAX_NEW,
): { add: Array<Pick<MateFact, 'text' | 'date'>>; drop: string[] } {
  const drop = new Set(known.filter((fact) => isOver(fact, today)).map((fact) => fact.id));
  const add: Array<Pick<MateFact, 'text' | 'date'>> = [];
  for (const { text: raw, date, replaces } of found.slice(0, most)) {
    const text = raw.trim();
    const old = known.filter((fact) => replaces.includes(fact.id));
    const isKnown = [
      ...known.filter((fact) => !old.includes(fact) && !drop.has(fact.id)),
      ...add,
    ].some((fact) => isSameFact(fact.text, text));
    if (text.length < 4 || isKnown || old.some((fact) => fact.text === text)) continue;
    for (const { id } of old) drop.add(id);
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

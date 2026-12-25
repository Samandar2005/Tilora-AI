import type { MeasuredWord } from '../integrations/azureF0.js';

/** A course for one sound, from the ear to free speech. */
export const COURSE_STEPS = ['listen', 'tell', 'word', 'sentence', 'talk'] as const;
export type CourseStep = (typeof COURSE_STEPS)[number];
/** The best result of each step so far, 0-100. */
export type CourseBest = Partial<Record<CourseStep, number>>;

export interface SoundCourseRecord {
  ruleId: number;
  best: CourseBest;
  updatedAt: string;
}

/** Free speech is harder than reading, so less is asked of it. */
const PASS: Record<CourseStep, number> = { listen: 1, tell: 75, word: 75, sentence: 70, talk: 65 };

export const isPassed = (step: CourseStep, score: number | null | undefined): boolean =>
  typeof score === 'number' && score >= PASS[step];

export const passedSteps = (best: CourseBest): CourseStep[] =>
  COURSE_STEPS.filter((step) => isPassed(step, best[step]));

export const withResult = (best: CourseBest, step: CourseStep, score: number): CourseBest => ({
  ...best,
  [step]: Math.max(best[step] ?? 0, Math.round(score)),
});

/** Braces mark the letters that carry the sound: "{th}ink". */
export interface SoundCourse {
  ruleId: number;
  /** Two words that differ only in the sound and what it is taken for. */
  pairs: Array<[string, string]>;
  words: string[];
  sentences: string[];
  questions: string[];
}

export const plainText = (marked: string): string => marked.replace(/[{}]/g, '');

const keyOf = (word: string) => word.toLowerCase().replace(/[^a-z']/g, '');

/** The words of a marked text that have a marked letter in them. */
export const trainedWords = (marked: string): Set<string> =>
  new Set(
    marked
      .split(/\s+/)
      .filter((word) => word.includes('{'))
      .map((word) => keyOf(plainText(word))),
  );

const STRESS_RULE = 11;
const syllables = (word: string) => keyOf(word).match(/[aeiouy]+/g)?.length ?? 0;

export interface RatedWord {
  word: string;
  /** How well the practised sound came out in this word; `null` when it is not in it. */
  score: number | null;
  /** The sound that was heard instead. */
  heard: string | null;
}

/**
 * Looks only at the practised sound. Without a list of trained words, as in free speech, every
 * word that has the sound counts.
 */
export function rateSound(
  measured: readonly MeasuredWord[],
  ruleId: number,
  trained?: ReadonlySet<string>,
): { words: RatedWord[]; score: number | null } {
  const words = measured.map((item): RatedWord => {
    const isTrained = trained
      ? trained.has(keyOf(item.word))
      : ruleId === STRESS_RULE && syllables(item.word) >= 3;
    if (item.skipped) return { word: item.word, score: isTrained ? 0 : null, heard: null };
    const own = item.sounds.filter((sound) => sound.ruleId === ruleId);
    if (own.length > 0) {
      const worst = own.reduce((a, b) => (b.score < a.score ? b : a));
      const score = own.reduce((sum, sound) => sum + sound.score, 0) / own.length;
      return { word: item.word, score: Math.round(score), heard: worst.heard };
    }
    // Stress is not a sound of its own, and not every listener names the sounds: then the word counts
    return { word: item.word, score: isTrained ? item.score : null, heard: null };
  });
  const scores = words.flatMap((word) => (word.score === null ? [] : [word.score]));
  return {
    words,
    score:
      scores.length > 0 ? Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length) : null,
  };
}

const COURSES: readonly SoundCourse[] = [
  {
    ruleId: 1,
    pairs: [
      ['think', 'sink'],
      ['three', 'tree'],
      ['mouth', 'mouse'],
      ['thank', 'tank'],
      ['thick', 'sick'],
      ['path', 'pass'],
      ['thin', 'tin'],
      ['worth', 'worse'],
      ['faith', 'face'],
      ['math', 'mass'],
    ],
    words: [
      '{th}ink',
      '{th}ree',
      'mon{th}',
      'heal{th}',
      'bir{th}day',
      'no{th}ing',
      'au{th}or',
      '{th}irty',
      'bo{th}',
      '{th}ousand',
    ],
    sentences: [
      'I {th}ink the {th}ird mon{th} was the warmest.',
      '{Th}ank you for every{th}ing on my bir{th}day.',
      'Bo{th} au{th}ors write about heal{th}.',
    ],
    questions: [
      'What three things are you thankful for?',
      'What do you do to stay healthy?',
      'What do you think about when you cannot sleep?',
    ],
  },
  {
    ruleId: 2,
    pairs: [
      ['they', 'day'],
      ['then', 'den'],
      ['breathe', 'breeze'],
      ['clothing', 'closing'],
      ['there', 'dare'],
      ['though', 'dough'],
      ['worthy', 'wordy'],
      ['breathing', 'breeding'],
      ['those', 'doze'],
      ['lather', 'ladder'],
    ],
    words: [
      '{th}is',
      'wea{th}er',
      'mo{th}er',
      'toge{th}er',
      'ano{th}er',
      'brea{th}e',
      'ra{th}er',
      'o{th}er',
      '{th}ose',
      'ei{th}er',
    ],
    sentences: [
      '{Th}is wea{th}er is ra{th}er cold for {th}e summer.',
      'My mo{th}er and fa{th}er cook toge{th}er.',
      '{Th}ey would ra{th}er go {th}ere ano{th}er day.',
    ],
    questions: [
      'What do you like to do together with your family?',
      'Would you rather live near the mountains or near the sea? Why?',
      'What is the weather like in your town, and do you like it?',
    ],
  },
  {
    ruleId: 3,
    pairs: [
      ['wet', 'vet'],
      ['west', 'vest'],
      ['wine', 'vine'],
      ['while', 'vile'],
      ['worse', 'verse'],
      ['whale', 'veil'],
      ['wary', 'vary'],
      ['wheel', 'veal'],
      ['went', 'vent'],
      ['wiper', 'viper'],
    ],
    words: [
      '{w}ater',
      '{v}illage',
      '{w}ork',
      '{v}ery',
      '{w}inter',
      '{v}isit',
      '{w}onderful',
      'se{v}en',
      'al{w}ays',
      'dri{v}er',
    ],
    sentences: [
      '{W}e {w}ere {v}ery busy last {w}eek.',
      'The dri{v}er {w}ill {v}isit the {v}illage in {w}inter.',
      '{W}hat {w}ould you like to {w}atch this e{v}ening?',
    ],
    questions: [
      'What is the best village or city you have ever visited?',
      'What do you do on a very warm weekend?',
      'What would a perfect working week look like for you?',
    ],
  },
  {
    ruleId: 4,
    pairs: [
      ['hair', 'air'],
      ['hold', 'old'],
      ['heat', 'eat'],
      ['hand', 'and'],
      ['hall', 'all'],
      ['hill', 'ill'],
      ['hate', 'eight'],
      ['heart', 'art'],
      ['harm', 'arm'],
      ['hear', 'ear'],
    ],
    words: [
      '{h}ouse',
      '{h}elp',
      '{h}ello',
      '{h}otel',
      '{h}appy',
      '{h}ospital',
      '{h}istory',
      'be{h}ind',
      'per{h}aps',
      '{h}alf',
    ],
    sentences: [
      '{H}e {h}ad a {h}appy {h}oliday at {h}ome.',
      '{H}ello, can I {h}elp you with your {h}eavy bag?',
      '{H}er {h}otel is be{h}ind the {h}ospital.',
    ],
    questions: [
      'What makes you happy at home?',
      'How do you help your family?',
      'What is your favourite holiday, and how do you spend it?',
    ],
  },
  {
    ruleId: 5,
    pairs: [
      ['fine', 'pine'],
      ['coffee', 'copy'],
      ['fast', 'past'],
      ['feel', 'peel'],
      ['fork', 'pork'],
      ['face', 'pace'],
      ['leaf', 'leap'],
      ['cuff', 'cup'],
      ['laugh', 'lap'],
      ['fool', 'pool'],
    ],
    words: [
      '{ph}one',
      'co{ff}ee',
      '{ph}oto',
      'o{ff}ice',
      '{f}amily',
      'be{f}ore',
      'break{f}ast',
      'di{ff}erent',
      'enou{gh}',
      'lau{gh}',
    ],
    sentences: [
      'My {f}riend le{f}t his {ph}one in the o{ff}ice.',
      'We had co{ff}ee be{f}ore the {f}irst {f}light.',
      'I have enou{gh} {ph}otos o{f} my {f}amily.',
    ],
    questions: [
      'Who is your best friend, and how did you meet?',
      'What do you usually have for breakfast?',
      'How often do you use your phone, and what for?',
    ],
  },
  {
    ruleId: 6,
    pairs: [
      ['right', 'white'],
      ['run', 'one'],
      ['rest', 'west'],
      ['ray', 'way'],
      ['red', 'wed'],
      ['ring', 'wing'],
      ['rate', 'wait'],
      ['rock', 'wok'],
      ['rich', 'witch'],
      ['rise', 'wise'],
    ],
    words: [
      '{r}ed',
      '{r}ight',
      '{r}oad',
      't{r}uck',
      'p{r}oblem',
      'tomo{rr}ow',
      'sto{r}y',
      'ac{r}oss',
      'b{r}ead',
      't{r}avel',
    ],
    sentences: [
      'The {r}ed t{r}uck is {r}ight ac{r}oss the {r}oad.',
      'I am so{rr}y, the p{r}oblem will be fixed tomo{rr}ow.',
      'My b{r}other d{r}ives to work eve{r}y F{r}iday.',
    ],
    questions: [
      'What is the road to your work or school like?',
      'Where would you like to travel, and why?',
      'Tell me about a problem you solved.',
    ],
  },
  {
    ruleId: 7,
    pairs: [
      ['bad', 'bat'],
      ['bag', 'back'],
      ['bed', 'bet'],
      ['eyes', 'ice'],
      ['dog', 'dock'],
      ['cab', 'cap'],
      ['prize', 'price'],
      ['feed', 'feet'],
      ['hard', 'heart'],
      ['side', 'sight'],
    ],
    words: [
      'ba{g}',
      'foo{d}',
      'jo{b}',
      'roa{d}',
      'alway{s}',
      'goo{d}',
      'eg{g}',
      'si{de}',
      'plea{se}',
      'col{d}',
    ],
    sentences: [
      'The foo{d} was goo{d}, but the be{d} was too har{d}.',
      'My jo{b} i{s} har{d}, but the day{s} go by fast.',
      'I ha{d} two egg{s} and some brea{d}.',
    ],
    questions: [
      'What kind of food do you like on a cold day?',
      'What is good and what is bad about your job or studies?',
      'What did you do last weekend?',
    ],
  },
  {
    ruleId: 8,
    pairs: [
      ['thing', 'think'],
      ['sing', 'sink'],
      ['wing', 'wink'],
      ['bang', 'bank'],
      ['rang', 'rank'],
      ['sung', 'sunk'],
      ['thing', 'thin'],
      ['wing', 'win'],
      ['rang', 'ran'],
      ['king', 'kin'],
    ],
    words: [
      'goi{ng}',
      'morni{ng}',
      'speaki{ng}',
      'lo{ng}',
      'so{ng}',
      'eveni{ng}',
      'bri{ng}',
      'meeti{ng}',
      'you{ng}',
      'buildi{ng}',
    ],
    sentences: [
      'I am goi{ng} to a meeti{ng} this eveni{ng}.',
      'She was singi{ng} a lo{ng} so{ng} in the morni{ng}.',
      'They are bringi{ng} somethi{ng} interesti{ng}.',
    ],
    questions: [
      'What are you doing this evening?',
      'What are you learning at the moment, and how is it going?',
      'What do you enjoy doing in the spring?',
    ],
  },
  {
    ruleId: 9,
    pairs: [
      ['bad', 'bed'],
      ['man', 'men'],
      ['sad', 'said'],
      ['pan', 'pen'],
      ['had', 'head'],
      ['land', 'lend'],
      ['gas', 'guess'],
      ['sat', 'set'],
      ['dad', 'dead'],
      ['salary', 'celery'],
    ],
    words: [
      'm{a}n',
      's{a}lary',
      'h{a}ppy',
      'f{a}mily',
      'pl{a}n',
      'bl{a}ck',
      'm{a}nager',
      '{a}nswer',
      'tr{a}vel',
      'b{a}nk',
    ],
    sentences: [
      'The m{a}nager h{a}d a b{a}d pl{a}n.',
      'My f{a}mily is h{a}ppy in the c{a}pital.',
      'The m{a}n h{a}s the {a}nswer in his b{a}g.',
    ],
    questions: [
      'What is your plan for Saturday?',
      'Is a big salary more important than free time? Why?',
      'What makes a manager good or bad?',
    ],
  },
  {
    ruleId: 10,
    pairs: [
      ['ship', 'sheep'],
      ['live', 'leave'],
      ['sit', 'seat'],
      ['fill', 'feel'],
      ['hit', 'heat'],
      ['rich', 'reach'],
      ['chip', 'cheap'],
      ['slip', 'sleep'],
      ['fit', 'feet'],
      ['still', 'steal'],
    ],
    words: [
      'sh{i}p',
      'sh{ee}p',
      'l{i}ve',
      'l{ea}ve',
      's{i}t',
      '{ea}t',
      'b{i}g',
      's{ee}',
      'm{i}nute',
      'm{ee}t',
    ],
    sentences: [
      'Pl{ea}se s{i}t in this s{ea}t for a m{i}nute.',
      'H{e} st{i}ll sl{ee}ps until s{i}x.',
      'W{e} {ea}t f{i}sh and gr{ee}n b{ea}ns.',
    ],
    questions: [
      'What do you eat in the evening?',
      'How much sleep do you need, and when do you get up?',
      'Which city would you like to live in, and why?',
    ],
  },
  {
    ruleId: 11,
    pairs: [
      ['thirteen', 'thirty'],
      ['fourteen', 'forty'],
      ['fifteen', 'fifty'],
      ['sixteen', 'sixty'],
      ['seventeen', 'seventy'],
      ['eighteen', 'eighty'],
      ['nineteen', 'ninety'],
      ['dessert', 'desert'],
      ['personnel', 'personal'],
      ['trustee', 'trusty'],
    ],
    words: [
      'de{vel}oper',
      '{com}fortable',
      '{in}teresting',
      'pho{tog}rapher',
      '{veg}etable',
      'e{con}omy',
      'engi{neer}',
      'uni{ver}sity',
      '{nec}essary',
      'oppor{tu}nity',
    ],
    sentences: [
      'The de{vel}oper had an {in}teresting i{de}a.',
      'This uni{ver}sity has a {com}fortable {li}brary.',
      'The pho{tog}rapher eats {veg}etables for {break}fast.',
    ],
    questions: [
      'What would you like to study at university?',
      'What is the most interesting opportunity you have had?',
      'Would you rather be a photographer or a developer? Why?',
    ],
  },
  {
    ruleId: 12,
    pairs: [
      ['I can go.', "I can't go."],
      ['He is here.', 'He was here.'],
      ['Look at them.', 'Look at him.'],
      ['I want to go.', 'I wanted to go.'],
      ['We are ready.', 'We were ready.'],
      ['She can swim.', "She can't swim."],
      ['What do you do?', 'What did you do?'],
      ['a cup of tea', 'a cup for tea'],
      ['some of us', 'some for us'],
      ['I like it.', 'I liked it.'],
    ],
    words: [
      'a cup {o}f tea',
      'want t{o} go',
      'fish {a}nd chips',
      'a lot {o}f time',
      '{a}bout',
      '{a}gain',
      'bread {a}nd butter',
      'going t{o} call',
      '{a}way',
      'at th{e} end',
    ],
    sentences: [
      'I want t{o} go f{o}r {a} walk {a}t six.',
      'Can you give me {a} cup {o}f tea {a}nd some water?',
      'We are going t{o} meet {a}t th{e} end {o}f th{e} week.',
    ],
    questions: [
      'What do you want to do at the end of the week?',
      'What are you going to do tomorrow?',
      'What do you have to do every day?',
    ],
  },
];

export const getSoundCourse = (ruleId: number): SoundCourse | undefined =>
  COURSES.find((course) => course.ruleId === ruleId);

/**
 * Full speaking exams: what is asked, how long each answer may be, and how marks become a result.
 * The national certificate follows the agency's published format (parts 1.1, 1.2, 2 and 3; 21 marks
 * in all), IELTS the published three parts. The questions are our own.
 */
export type ExamKind = 'MULTILEVEL' | 'IELTS' | 'LEVEL';

export interface ExamPicture {
  /** Name of the picture in the web app's `PICTURES`. */
  id: string;
  /** What it shows: for the examiner, and for learners whose device cannot draw it. */
  shows: string;
}

export interface ExamTask {
  id: string;
  /** "1.1", "1.2", "2" or "3" of the certificate; "1", "2" or "3" of IELTS. */
  part: string;
  question: string;
  /** Printed under the question: points to cover, or further questions of the same answer. */
  points?: string[];
  /** Arguments of the last certificate part. */
  arguments?: { for: string[]; against: string[] };
  pictures?: ExamPicture[];
  prepSec: number;
  answerSec: number;
  /** The voice of this answer is listened to for pronunciation; the others are only written down. */
  rateVoice?: boolean;
}

interface CertificateSet {
  id: string;
  about: [string, string, string];
  pictures: [ExamPicture, ExamPicture];
  compare: [string, string];
  story: { picture: ExamPicture; questions: [string, string, string] };
  debate: { statement: string; for: string[]; against: string[] };
}

const CERTIFICATE_SETS: CertificateSet[] = [
  {
    id: 'ml-travel',
    about: [
      'What kind of transport do you usually use?',
      'How long does it take you to get to work or to your place of study?',
      'Do you prefer to walk or to go by car? Why?',
    ],
    pictures: [
      { id: 'bus-stop', shows: 'People are waiting at a bus stop in a city while a bus arrives.' },
      { id: 'cycling', shows: 'A person is riding a bicycle through a green park.' },
    ],
    compare: [
      'What are the good sides of public transport?',
      'Would you like to go everywhere by bicycle? Why or why not?',
    ],
    story: {
      picture: { id: 'airport', shows: 'A traveller with a suitcase is standing at an airport, and a plane is taking off.' },
      questions: [
        'Tell me about a journey that did not go as you had planned.',
        'How did you feel, and what did you do?',
        'What can people do to travel without stress?',
      ],
    },
    debate: {
      statement: 'Private cars should not be allowed in city centres.',
      for: ['cleaner air and less noise', 'safer streets for people on foot', 'buses and ambulances get through faster'],
      against: ['harder for old and disabled people', 'shops may lose customers', 'public transport is not good enough everywhere'],
    },
  },
  {
    id: 'ml-learning',
    about: [
      'Do you work or study at the moment?',
      'What was your favourite subject at school?',
      'Where do you like to read or study?',
    ],
    pictures: [
      { id: 'home-study', shows: 'A student is studying alone at home, at a desk with a laptop and a lamp.' },
      { id: 'classroom', shows: 'A teacher is explaining something on a board to students in a classroom.' },
    ],
    compare: [
      'What are the advantages of learning together with other people?',
      'Which of these ways of learning works better for you, and why?',
    ],
    story: {
      picture: { id: 'interview', shows: 'Two people are sitting at a desk opposite each other, as in a job interview.' },
      questions: [
        'Tell me about an important conversation you had to prepare for.',
        'What did you do to get ready, and how did it go?',
        'Why do many people get nervous in such situations?',
      ],
    },
    debate: {
      statement: 'Schools should replace homework with projects done in class.',
      for: ['children get more rest and family time', 'teachers see who really did the work', 'projects teach teamwork'],
      against: ['less practice for each pupil', 'children do not learn to work on their own', 'lessons are too short for everything'],
    },
  },
  {
    id: 'ml-food',
    about: [
      'What food do you like most?',
      'Who usually cooks in your family?',
      'How often do you eat in a café or a restaurant?',
    ],
    pictures: [
      { id: 'family-meal', shows: 'A family is sitting around a table at home with a big plate of plov and bread.' },
      { id: 'cafe', shows: 'A waiter is bringing drinks to people sitting at small tables in a café.' },
    ],
    compare: [
      'Why is it important for families to eat together?',
      'Where would you rather celebrate your birthday: at home or in a café? Why?',
    ],
    story: {
      picture: { id: 'birthday', shows: 'Friends are standing around a birthday cake with candles, presents and balloons.' },
      questions: [
        'Tell me about a celebration you remember well.',
        'What made it different from other celebrations?',
        'How have celebrations changed since your parents were young?',
      ],
    },
    debate: {
      statement: 'Every pupil should learn to cook at school.',
      for: ['young people eat more healthily', 'it is useful for life on their own', 'practical lessons are a rest from books'],
      against: ['less time for main subjects', 'kitchens are expensive for schools', 'it is the job of the family'],
    },
  },
  {
    id: 'ml-shopping',
    about: [
      'How often do you go shopping?',
      'What do you like to buy for yourself?',
      'Do you prefer to go shopping alone or with somebody? Why?',
    ],
    pictures: [
      { id: 'market', shows: 'A seller is standing behind a market stall full of fruit, and a customer is choosing.' },
      { id: 'online-shopping', shows: 'A person at home is ordering things on a laptop, with parcels on the floor.' },
    ],
    compare: [
      'What do people enjoy about buying things at a market?',
      'What problems can people have when they buy things online?',
    ],
    story: {
      picture: { id: 'helping', shows: 'A young person is helping an old person to carry bags across the street.' },
      questions: [
        'Tell me about a time when you helped somebody.',
        'Why did you do it, and how did you feel afterwards?',
        'Why is it sometimes hard to ask other people for help?',
      ],
    },
    debate: {
      statement: 'Advertisements for children should be banned.',
      for: ['children believe everything they see', 'parents are put under pressure to buy', 'many of them sell unhealthy food'],
      against: ['parents should teach children to choose', 'they pay for free children’s programmes', 'a ban is hard to control on the internet'],
    },
  },
  {
    id: 'ml-free-time',
    about: [
      'What do you usually do in your free time?',
      'What kind of music do you listen to?',
      'What did you do last weekend?',
    ],
    pictures: [
      { id: 'football', shows: 'Children are playing football together on a sunny field.' },
      { id: 'video-games', shows: 'A teenager is sitting on a sofa and playing a video game on a big screen.' },
    ],
    compare: [
      'What can children learn from team games?',
      'How much time should a teenager spend in front of a screen? Why?',
    ],
    story: {
      picture: { id: 'stage', shows: 'A person is speaking into a microphone on a stage in front of an audience.' },
      questions: [
        'Tell me about a time when you had to speak or perform in front of people.',
        'How did you prepare, and what happened?',
        'How can young people become more confident?',
      ],
    },
    debate: {
      statement: 'Professional sportspeople earn too much money.',
      for: ['doctors and teachers earn far less', 'the money could build sports grounds for everyone', 'children start to think only of money'],
      against: ['their career is short and risky', 'millions of people pay to watch them', 'they inspire children to do sport'],
    },
  },
  {
    id: 'ml-places',
    about: [
      'Where are you from?',
      'What do you like about the place where you live?',
      'What is the weather like there in winter?',
    ],
    pictures: [
      { id: 'village', shows: 'Small houses, trees and sheep in a quiet village with hills behind it.' },
      { id: 'city', shows: 'Tall buildings, cars and people in a busy city street.' },
    ],
    compare: [
      'What is difficult about living in a big city?',
      'Where would you like to live in ten years? Why?',
    ],
    story: {
      picture: { id: 'planting', shows: 'Neighbours are planting young trees together with a spade and a watering can.' },
      questions: [
        'Tell me about something you have done for nature or for your neighbourhood.',
        'What was the result, and who helped you?',
        'What should people do themselves, and what should the government do?',
      ],
    },
    debate: {
      statement: 'Tourism does more harm than good to historic cities.',
      for: ['old buildings are damaged by crowds', 'prices rise for local people', 'streets become noisy and dirty'],
      against: ['it creates jobs for many families', 'money helps to restore old buildings', 'people learn to respect other cultures'],
    },
  },
];

interface IeltsSet {
  id: string;
  talk: [string, string, string, string, string, string, string, string];
  card: { title: string; points: [string, string, string, string] };
  after: string;
  discussion: [string, string, string, string, string];
}

const IELTS_SETS: IeltsSet[] = [
  {
    id: 'ielts-home',
    talk: [
      'Let’s talk about where you live. Do you live in a house or a flat?',
      'Which room do you like most, and why?',
      'What would you like to change about your home?',
      'Do you think you will live there for a long time?',
      'Now let’s talk about mornings. What time do you usually get up?',
      'What is the first thing you do in the morning?',
      'Are your weekend mornings different from your weekday mornings?',
      'Do you get more done in the morning or in the evening?',
    ],
    card: {
      title: 'Describe a person who has taught you something useful.',
      points: ['who this person is', 'what they taught you', 'how they taught you', 'and explain why it has been useful to you'],
    },
    after: 'Do you still keep in touch with this person?',
    discussion: [
      'What makes someone a good teacher?',
      'Do people learn better from their own mistakes or from advice? Why?',
      'How has technology changed the way people learn new skills?',
      'Should practical skills be taught at school, or is that the job of the family?',
      'Will teachers still be needed in fifty years?',
    ],
  },
  {
    id: 'ielts-work',
    talk: [
      'Let’s talk about what you do. Do you work, or are you a student?',
      'What do you like most about it?',
      'What is a typical day like for you?',
      'Would you like to do something different in the future?',
      'Now let’s talk about phones. How often do you use your phone?',
      'What do you mostly use it for?',
      'When did you get your first phone?',
      'Is there a time of day when you prefer not to use it?',
    ],
    card: {
      title: 'Describe a goal you worked hard to reach.',
      points: ['what the goal was', 'why you wanted to reach it', 'what you did to reach it', 'and explain how you felt when you reached it'],
    },
    after: 'Have you set yourself a new goal since then?',
    discussion: [
      'Why do some people find it hard to reach their goals?',
      'Is it better to have one big goal or many small ones?',
      'Do parents today expect too much from their children?',
      'How important is luck in being successful?',
      'Should success be measured by money? Why or why not?',
    ],
  },
  {
    id: 'ielts-travel',
    talk: [
      'Let’s talk about your home town. Where is it?',
      'What is it known for?',
      'Is it a good place for young people?',
      'Has it changed much in the last few years?',
      'Now let’s talk about weather. What is your favourite season?',
      'What do you like to do when it is very hot?',
      'Does the weather change your mood?',
      'Would you like to live in a country with a different climate?',
    ],
    card: {
      title: 'Describe a place you would like to visit again.',
      points: ['where it is', 'when you went there', 'what you did there', 'and explain why you would like to go back'],
    },
    after: 'Is it easy to get there from where you live?',
    discussion: [
      'Why do people like to visit famous places?',
      'What are the disadvantages of tourism for local people?',
      'Do people learn more from travelling or from books?',
      'How might travel change in the next twenty years?',
      'Should governments limit the number of tourists in historic cities?',
    ],
  },
  {
    id: 'ielts-food',
    talk: [
      'Let’s talk about food. What do you usually eat for breakfast?',
      'Can you cook? What can you make?',
      'Is there any food you did not like as a child but like now?',
      'Which dish should every visitor to your country try?',
      'Now let’s talk about friends. Do you have many close friends?',
      'How did you meet your best friend?',
      'What do you usually do when you meet?',
      'Is it easy for adults to make new friends?',
    ],
    card: {
      title: 'Describe a meal you remember well.',
      points: ['when and where you had it', 'who you were with', 'what you ate', 'and explain why you remember it so well'],
    },
    after: 'Would you like to have that meal again?',
    discussion: [
      'How have people’s eating habits changed in your country?',
      'Why is fast food so popular, although people know it is unhealthy?',
      'Should the government tax unhealthy food?',
      'Why does eating together matter in many cultures?',
      'How can we stop wasting so much food?',
    ],
  },
  {
    id: 'ielts-media',
    talk: [
      'Let’s talk about reading. What do you like to read?',
      'Do you prefer paper books or screens?',
      'Did you read a lot when you were a child?',
      'Is there a book you would like to read soon?',
      'Now let’s talk about music. What music do you listen to these days?',
      'Can you play a musical instrument?',
      'Do you listen to music while you work or study?',
      'Is traditional music popular in your country?',
    ],
    card: {
      title: 'Describe a film or a series that made you think.',
      points: ['what it was about', 'when you watched it', 'who you watched it with', 'and explain what it made you think about'],
    },
    after: 'Would you recommend it to your friends?',
    discussion: [
      'Why do people enjoy watching the same films again?',
      'How do films influence the way young people behave?',
      'Is it a problem that most people get their news from social media?',
      'Should there be limits on what can be shown on television?',
      'Will cinemas disappear one day?',
    ],
  },
  {
    id: 'ielts-technology',
    talk: [
      'Let’s talk about your free time. How do you like to relax?',
      'Do you do any sport?',
      'Do you have enough free time these days?',
      'What new hobby would you like to try?',
      'Now let’s talk about shopping. Do you enjoy it?',
      'Do you buy things online?',
      'What was the last thing you bought?',
      'Do you compare prices before you buy something?',
    ],
    card: {
      title: 'Describe a piece of technology you could not live without.',
      points: ['what it is', 'how long you have had it', 'what you use it for', 'and explain why it is so important to you'],
    },
    after: 'What would you do if it stopped working tomorrow?',
    discussion: [
      'Which inventions have changed daily life the most?',
      'Do people depend too much on technology?',
      'How is artificial intelligence changing the jobs people do?',
      'Is it hard for older people to keep up with new technology? How can they be helped?',
      'Should children be allowed to have their own phones? At what age?',
    ],
  },
];

function certificateTasks(set: CertificateSet): ExamTask[] {
  return [
    ...set.about.map((question, i) => ({
      id: `1.1-${i + 1}`,
      part: '1.1',
      question,
      prepSec: 0,
      answerSec: 30,
    })),
    {
      id: '1.2-1',
      part: '1.2',
      question: 'Look at the two pictures. Describe what you see and compare them.',
      pictures: set.pictures,
      prepSec: 0,
      answerSec: 45,
      rateVoice: true,
    },
    ...set.compare.map((question, i) => ({
      id: `1.2-${i + 2}`,
      part: '1.2',
      question,
      pictures: set.pictures,
      prepSec: 0,
      answerSec: 30,
    })),
    {
      id: '2-1',
      part: '2',
      question: set.story.questions[0],
      points: set.story.questions.slice(1),
      pictures: [set.story.picture],
      prepSec: 60,
      answerSec: 120,
      rateVoice: true,
    },
    {
      id: '3-1',
      part: '3',
      question: set.debate.statement,
      arguments: { for: set.debate.for, against: set.debate.against },
      prepSec: 60,
      answerSec: 120,
      rateVoice: true,
    },
  ];
}

function ieltsTasks(set: IeltsSet): ExamTask[] {
  return [
    ...set.talk.map((question, i) => ({
      id: `1-${i + 1}`,
      part: '1',
      question,
      prepSec: 0,
      answerSec: 30,
      ...(i === 1 ? { rateVoice: true } : {}),
    })),
    {
      id: '2-1',
      part: '2',
      question: set.card.title,
      points: set.card.points,
      prepSec: 60,
      answerSec: 120,
      rateVoice: true,
    },
    { id: '2-2', part: '2', question: set.after, prepSec: 0, answerSec: 30 },
    ...set.discussion.map((question, i) => ({
      id: `3-${i + 1}`,
      part: '3',
      question,
      prepSec: 0,
      answerSec: 55,
      ...(i === 1 ? { rateVoice: true } : {}),
    })),
  ];
}

/** Five questions, each a level harder: together about three minutes. */
const LEVEL_SETS: Array<{ id: string; questions: [string, string, string, string, string] }> = [
  {
    id: 'level-days',
    questions: [
      'Where do you live, and what do you do every day?',
      'What did you do last weekend?',
      'Tell me about something you learned to do, and how you learned it.',
      'Some people like big cities, others prefer small towns. What do you think, and why?',
      'How is technology changing the way people treat each other, for better or for worse?',
    ],
  },
  {
    id: 'level-people',
    questions: [
      'Tell me about your family or your friends.',
      'What did you do yesterday evening?',
      'Tell me about a trip you remember well. What happened?',
      'Is it better to work for a big company or for yourself? Why?',
      'Why do people find it so hard to change their habits, even when they want to?',
    ],
  },
  {
    id: 'level-things',
    questions: [
      'What food do you like, and when do you eat it?',
      'What did you buy last week, and why?',
      'Tell me about a problem you had, and how you solved it.',
      'Should children have their own phones? Give your reasons.',
      'To what extent does money decide how happy people are?',
    ],
  },
];
const LEVEL_SECONDS = [30, 35, 35, 40, 40];

export interface ExamSet {
  id: string;
  kind: ExamKind;
  tasks: ExamTask[];
}

export const EXAM_SETS: readonly ExamSet[] = [
  ...CERTIFICATE_SETS.map((set) => ({
    id: set.id,
    kind: 'MULTILEVEL' as const,
    tasks: certificateTasks(set),
  })),
  ...IELTS_SETS.map((set) => ({ id: set.id, kind: 'IELTS' as const, tasks: ieltsTasks(set) })),
  ...LEVEL_SETS.map((set) => ({
    id: set.id,
    kind: 'LEVEL' as const,
    tasks: set.questions.map((question, i) => ({
      id: `level-${i + 1}`,
      part: 'level',
      question,
      prepSec: 0,
      answerSec: LEVEL_SECONDS[i],
      ...(i === 1 || i === 3 ? { rateVoice: true } : {}),
    })),
  })),
];

/** A set the learner has not had yet, or the one they had longest ago. `had` is newest first. */
export function pickExamSet(
  kind: ExamKind,
  had: readonly string[],
  random: () => number = Math.random,
): ExamSet {
  const sets = EXAM_SETS.filter((set) => set.kind === kind);
  const fresh = sets.filter((set) => !had.includes(set.id));
  if (fresh.length > 0) return fresh[Math.floor(random() * fresh.length)];
  return [...sets].sort((a, b) => had.indexOf(b.id) - had.indexOf(a.id))[0];
}

/** Marks each certificate part is worth: 21 in all. */
export const CERTIFICATE_MARKS: Record<string, number> = { '1.1': 5, '1.2': 5, '2': 5, '3': 6 };
const CERTIFICATE_TOTAL = 21;
const CERTIFICATE_MAX = 75;

/** Lowest certificate score of each level it is awarded for. */
export const CERTIFICATE_LEVELS = [
  { level: 'C1', from: 65 },
  { level: 'B2', from: 51 },
  { level: 'B1', from: 38 },
] as const;

export const certificateLevel = (score: number): 'C1' | 'B2' | 'B1' | null =>
  CERTIFICATE_LEVELS.find((step) => score >= step.from)?.level ?? null;

/**
 * Marks of the four parts on the 75-point scale. The agency does not publish its conversion table,
 * so this is an even one: an estimate, and shown to the learner as such.
 */
export function certificateScore(marks: Readonly<Record<string, number>>): number {
  const total = Object.entries(CERTIFICATE_MARKS).reduce(
    (sum, [part, max]) => sum + Math.max(0, Math.min(max, marks[part] ?? 0)),
    0,
  );
  return Math.round((total / CERTIFICATE_TOTAL) * CERTIFICATE_MAX);
}

/** Average of the equally weighted criteria as a band. In-between results go down, never up. */
export function ieltsBand(criteria: ReadonlyArray<number>): number {
  if (criteria.length === 0) return 0;
  const average = criteria.reduce((sum, band) => sum + band, 0) / criteria.length;
  return Math.floor(average * 2 + 1e-9) / 2;
}

/** A pronunciation score measured from the voice, as an IELTS band. */
export function pronunciationBand(clarityPct: number): number {
  const steps: Array<[number, number]> = [
    [95, 9],
    [90, 8],
    [84, 7],
    [76, 6],
    [66, 5],
    [54, 4],
    [40, 3],
  ];
  return steps.find(([from]) => clarityPct >= from)?.[1] ?? 2;
}

/** The CEFR level an IELTS band stands for. */
export function bandToCefr(band: number): 'A2' | 'B1' | 'B2' | 'C1' | 'C2' {
  if (band >= 8.5) return 'C2';
  if (band >= 7) return 'C1';
  if (band >= 5.5) return 'B2';
  if (band >= 4) return 'B1';
  return 'A2';
}

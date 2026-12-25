import type { AccentTarget, UiLang } from './phonetics.js';

/** People who can speak in the app. Every speech service has somebody for each of them. */
export const SPEAKERS = [
  'woman',
  'man',
  'woman2',
  'man2',
  'woman3',
  'man3',
  'woman4',
  'man4',
] as const;
export type Speaker = (typeof SPEAKERS)[number];
export const DEFAULT_SPEAKER: Speaker = 'woman';

/**
 * A voice and how many percent slower it reads than it would by itself: among friends people talk
 * faster than a learner can follow. Measured, so that all of them come to about the same pace.
 */
type PacedVoice = [name: string, pace: number];

interface Cast {
  /** Azure's HD voices sound most like people, so they are asked first. */
  hd: PacedVoice;
  /** The same person without HD. Only this kind is promised to read slowly. */
  even: PacedVoice;
  /** Who speaks for free when `even` cannot be had there: somebody else, but of the same kind. */
  edge?: string;
  kokoro: string;
  deepgram: string;
  gemini: string;
  /** How the voice sounds, for whoever chooses one. */
  about: Record<UiLang, string>;
}

const hd = (person: string, pace: number): PacedVoice => [`${person}:DragonHDLatestNeural`, pace];

const US: Record<Speaker, Cast> = {
  woman: {
    hd: hd('en-US-Ava', -12),
    even: ['en-US-AvaNeural', -10],
    kokoro: 'af_heart',
    deepgram: 'aura-2-thalia-en',
    gemini: 'Kore',
    about: {
      uz_latn: 'Jonli va samimiy',
      uz_cyrl: 'Жонли ва самимий',
      ru: 'Живой и приветливый',
      en: 'Lively and friendly',
    },
  },
  man: {
    hd: hd('en-US-Andrew', -20),
    even: ['en-US-AndrewNeural', -20],
    kokoro: 'am_michael',
    deepgram: 'aura-2-apollo-en',
    gemini: 'Charon',
    about: {
      uz_latn: 'Iliq va ishonchli',
      uz_cyrl: 'Илиқ ва ишончли',
      ru: 'Тёплый и уверенный',
      en: 'Warm and confident',
    },
  },
  woman2: {
    hd: hd('en-US-Nova', -16),
    even: ['en-US-NovaTurboMultilingualNeural', -18],
    edge: 'en-US-MichelleNeural',
    kokoro: 'af_bella',
    deepgram: 'aura-2-helena-en',
    gemini: 'Aoede',
    about: {
      uz_latn: 'Past ohangli va vazmin',
      uz_cyrl: 'Паст оҳангли ва вазмин',
      ru: 'Низкий и спокойный',
      en: 'Low and composed',
    },
  },
  man2: {
    hd: hd('en-US-Brian', -10),
    even: ['en-US-BrianNeural', -12],
    kokoro: 'am_fenrir',
    deepgram: 'aura-2-arcas-en',
    gemini: 'Fenrir',
    about: {
      uz_latn: 'Sodda va samimiy',
      uz_cyrl: 'Содда ва самимий',
      ru: 'Простой и искренний',
      en: 'Casual and sincere',
    },
  },
  woman3: {
    hd: hd('en-US-Emma', -18),
    even: ['en-US-EmmaNeural', -14],
    kokoro: 'af_sarah',
    deepgram: 'aura-2-andromeda-en',
    gemini: 'Leda',
    about: {
      uz_latn: 'Quvnoq va tetik',
      uz_cyrl: 'Қувноқ ва тетик',
      ru: 'Весёлый и бодрый',
      en: 'Cheerful and upbeat',
    },
  },
  man3: {
    hd: hd('en-US-Adam', -6),
    even: ['en-US-AdamMultilingualNeural', -7],
    edge: 'en-US-ChristopherNeural',
    kokoro: 'am_onyx',
    deepgram: 'aura-2-zeus-en',
    gemini: 'Orus',
    about: {
      uz_latn: 'Yo‘g‘on va iliq',
      uz_cyrl: 'Йўғон ва илиқ',
      ru: 'Глубокий и тёплый',
      en: 'Deep and warm',
    },
  },
  woman4: {
    hd: hd('en-US-Jenny', -18),
    even: ['en-US-JennyNeural', -4],
    kokoro: 'af_aoede',
    deepgram: 'aura-2-luna-en',
    gemini: 'Zephyr',
    about: {
      uz_latn: 'Yumshoq va do‘stona',
      uz_cyrl: 'Юмшоқ ва дўстона',
      ru: 'Мягкий и дружелюбный',
      en: 'Soft and easy-going',
    },
  },
  man4: {
    hd: hd('en-US-Davis', -18),
    even: ['en-US-DavisNeural', -5],
    edge: 'en-US-RogerNeural',
    kokoro: 'am_puck',
    deepgram: 'aura-2-orpheus-en',
    gemini: 'Puck',
    about: {
      uz_latn: 'Sokin va bosiq',
      uz_cyrl: 'Сокин ва босиқ',
      ru: 'Тихий и размеренный',
      en: 'Calm and relaxed',
    },
  },
};

/** Azure has four British people with an HD voice, so two speakers share each of them. */
const UK = {
  woman: {
    hd: hd('en-GB-Ada', -5),
    even: ['en-GB-AdaMultilingualNeural', -4],
    edge: 'en-GB-LibbyNeural',
    kokoro: 'bf_emma',
    deepgram: 'aura-2-pandora-en',
    gemini: 'Kore',
    about: {
      uz_latn: 'Sokin va aniq',
      uz_cyrl: 'Сокин ва аниқ',
      ru: 'Спокойный и чёткий',
      en: 'Calm and clear',
    },
  },
  man: {
    hd: hd('en-GB-Ollie', -12),
    even: ['en-GB-OllieMultilingualNeural', -3],
    edge: 'en-GB-ThomasNeural',
    kokoro: 'bm_george',
    deepgram: 'aura-2-draco-en',
    gemini: 'Charon',
    about: {
      uz_latn: 'Bosiq va sokin',
      uz_cyrl: 'Босиқ ва сокин',
      ru: 'Размеренный и спокойный',
      en: 'Measured and calm',
    },
  },
  woman2: {
    hd: hd('en-GB-Sonia', -22),
    even: ['en-GB-SoniaNeural', -4],
    kokoro: 'bf_isabella',
    deepgram: 'aura-athena-en',
    gemini: 'Aoede',
    about: {
      uz_latn: 'Yorqin va aniq',
      uz_cyrl: 'Ёрқин ва аниқ',
      ru: 'Звонкий и чёткий',
      en: 'Bright and clear',
    },
  },
  man2: {
    hd: hd('en-GB-Ryan', -12),
    even: ['en-GB-RyanNeural', -5],
    kokoro: 'bm_lewis',
    deepgram: 'aura-helios-en',
    gemini: 'Fenrir',
    about: {
      uz_latn: 'Vazmin va ravon',
      uz_cyrl: 'Вазмин ва равон',
      ru: 'Сдержанный и плавный',
      en: 'Even and fluent',
    },
  },
} satisfies Partial<Record<Speaker, Cast>>;

const CAST: Record<AccentTarget, Record<Speaker, Cast>> = {
  US,
  UK: { ...UK, woman3: UK.woman, man3: UK.man, woman4: UK.woman2, man4: UK.man2 },
};

export const castOf = (accent: AccentTarget, speaker: Speaker = DEFAULT_SPEAKER): Cast =>
  CAST[accent][speaker];

/** A voice that can be chosen, and the speakers who have it: one, or two who share it. */
export interface VoiceChoice {
  speakers: Speaker[];
  about: Record<UiLang, string>;
}

/** The voices there are in an accent, each once. */
export function voicesIn(accent: AccentTarget): VoiceChoice[] {
  const voices = new Map<Cast, Speaker[]>();
  for (const speaker of SPEAKERS) {
    const cast = castOf(accent, speaker);
    voices.set(cast, [...(voices.get(cast) ?? []), speaker]);
  }
  return [...voices].map(([{ about }, speakers]) => ({ speakers, about }));
}

/** Reads the words and sentences that nobody in particular says. */
export const READER = 'reader';
/** The voices a learner has chosen: for the reader, and for partners by their id. */
export type ChosenVoices = Partial<Record<string, Speaker>>;

/** What is stored may be older than this list of speakers. */
export function chosenVoices(stored: unknown): ChosenVoices {
  if (typeof stored !== 'object' || stored === null) return {};
  return Object.fromEntries(
    Object.entries(stored).filter(([, speaker]) => SPEAKERS.some((known) => known === speaker)),
  );
}

export const readerOf = (chosen: ChosenVoices): Speaker => chosen[READER] ?? DEFAULT_SPEAKER;

const isWoman = (speaker: Speaker): boolean => speaker.startsWith('woman');

/** A partner's voice for one learner. Emma can get another woman's voice, but not a man's. */
export function voiceOfPartner(
  partner: { id: string; speaker: Speaker },
  chosen: ChosenVoices,
): Speaker {
  const choice = chosen[partner.id];
  return choice && isWoman(choice) === isWoman(partner.speaker) ? choice : partner.speaker;
}

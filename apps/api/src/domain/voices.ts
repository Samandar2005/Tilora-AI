import type { AccentTarget } from './phonetics.js';

/** People who can speak in the app. Every speech service has somebody for each of them. */
export const SPEAKERS = ['woman', 'man', 'woman2', 'man2'] as const;
export type Speaker = (typeof SPEAKERS)[number];
export const DEFAULT_SPEAKER: Speaker = 'woman';

interface Cast {
  kokoro: string;
  azure: string;
  deepgram: string;
  gemini: string;
}

const CAST: Record<AccentTarget, Record<Speaker, Cast>> = {
  US: {
    woman: {
      kokoro: 'af_heart',
      azure: 'en-US-JennyNeural',
      deepgram: 'aura-2-thalia-en',
      gemini: 'Kore',
    },
    man: {
      kokoro: 'am_michael',
      azure: 'en-US-GuyNeural',
      deepgram: 'aura-2-apollo-en',
      gemini: 'Charon',
    },
    woman2: {
      kokoro: 'af_bella',
      azure: 'en-US-AriaNeural',
      deepgram: 'aura-2-helena-en',
      gemini: 'Aoede',
    },
    man2: {
      kokoro: 'am_fenrir',
      azure: 'en-US-DavisNeural',
      deepgram: 'aura-2-arcas-en',
      gemini: 'Fenrir',
    },
  },
  UK: {
    woman: {
      kokoro: 'bf_emma',
      azure: 'en-GB-SoniaNeural',
      deepgram: 'aura-2-pandora-en',
      gemini: 'Kore',
    },
    man: {
      kokoro: 'bm_george',
      azure: 'en-GB-RyanNeural',
      deepgram: 'aura-2-draco-en',
      gemini: 'Charon',
    },
    woman2: {
      kokoro: 'bf_isabella',
      azure: 'en-GB-LibbyNeural',
      deepgram: 'aura-athena-en',
      gemini: 'Aoede',
    },
    man2: {
      kokoro: 'bm_lewis',
      azure: 'en-GB-ThomasNeural',
      deepgram: 'aura-helios-en',
      gemini: 'Fenrir',
    },
  },
};

export const castOf = (accent: AccentTarget, speaker: Speaker = DEFAULT_SPEAKER): Cast =>
  CAST[accent][speaker];

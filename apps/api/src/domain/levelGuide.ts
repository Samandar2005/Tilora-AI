import { CEFR_BANDS, normalizeCefrLevel, type CefrLevel } from './cefrProgress.js';

const GUIDE: Record<CefrLevel, string> = {
  A1: 'the 500 most common words, present tense, sentences of up to 8 words; ask one simple question that a few words can answer',
  A2: 'everyday words, simple past and future, sentences of up to 12 words; ask about familiar things',
  B1: 'clear everyday English with common linking words; make a less common word clear from its context; ask for short explanations',
  B2: 'natural English with common idioms; ask for reasons, examples and comparisons',
  C1: 'fully natural speech with idioms and precise words; ask probing questions and politely challenge opinions',
  C2: 'speech as to a well-read native speaker; nuance, humour and abstract ideas are welcome',
};

/** How a partner should speak so that a learner of this level follows and still grows. */
export function levelGuide(level: string): string {
  const cefr = normalizeCefrLevel(level);
  return `CEFR ${cefr} (speak like this: ${GUIDE[cefr]})`;
}

function levelBeside(level: string, steps: number): CefrLevel {
  const at = CEFR_BANDS.findIndex((band) => band.level === normalizeCefrLevel(level));
  return CEFR_BANDS[Math.max(0, Math.min(at + steps, CEFR_BANDS.length - 1))].level;
}

/** The next level up, or the same one at the top. */
export const levelAbove = (level: string): CefrLevel => levelBeside(level, 1);
/** The level before, or the same one at the bottom. */
export const levelBelow = (level: string): CefrLevel => levelBeside(level, -1);

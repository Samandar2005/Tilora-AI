import type { SolidName } from './solidNames.ts';
import { PAIRS } from './soundName.ts';

export interface SoundThing {
  solid: SolidName;
  /** An English word with the sound; braces mark the letters that carry it. */
  word: string;
}

/** What stands for each of the 12 sounds: a thing whose name has it. Pairs have two of them. */
const THINGS: Record<number, SoundThing[]> = {
  1: [{ solid: 'thread', word: '{th}read' }],
  2: [{ solid: 'weather', word: 'wea{th}er' }],
  3: [
    { solid: 'watch', word: '{w}atch' },
    { solid: 'vase', word: '{v}ase' },
  ],
  4: [{ solid: 'house', word: '{h}ouse' }],
  5: [
    { solid: 'plane', word: '{p}lane' },
    { solid: 'phone', word: '{ph}one' },
  ],
  6: [{ solid: 'rocket', word: '{r}ocket' }],
  7: [{ solid: 'bag', word: '{b}a{g}' }],
  8: [{ solid: 'ring', word: 'ri{ng}' }],
  9: [
    { solid: 'pan', word: 'p{a}n' },
    { solid: 'pen', word: 'p{e}n' },
  ],
  10: [
    { solid: 'ship', word: 'sh{i}p' },
    { solid: 'sheep', word: 'sh{ee}p' },
  ],
  11: [{ solid: 'laptop', word: 'de{ve}loper' }],
  12: [{ solid: 'piyola', word: 'a cup {o}f tea' }],
};

export const thingsOfSound = (ruleId: number): SoundThing[] => THINGS[ruleId] ?? THINGS[12];

/** The thing for one sound of a pair, or the first one. */
export const solidOfSound = (ruleId: number, side = 0): SolidName =>
  (thingsOfSound(ruleId)[side] ?? thingsOfSound(ruleId)[0]).solid;

/** How one of the sounds is written: "/w/" for the first of "/w/ vs /v/". */
export const symbolOf = (rule: { id: number; ipa: string }, side: number): string => {
  const pair = PAIRS[rule.id];
  return pair ? `/${pair[side] ?? pair[0]}/` : rule.ipa;
};

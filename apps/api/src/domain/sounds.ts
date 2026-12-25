/** Azure names American sounds with SAPI codes; learners see the symbols the 12 rules use. */
const SYMBOLS: Record<string, string> = {
  th: 'θ',
  dh: 'ð',
  ng: 'ŋ',
  sh: 'ʃ',
  zh: 'ʒ',
  ch: 'tʃ',
  jh: 'dʒ',
  y: 'j',
  iy: 'i:',
  ih: 'ɪ',
  eh: 'e',
  ae: 'æ',
  ah: 'ʌ',
  ax: 'ə',
  aa: 'ɑ:',
  ao: 'ɔ:',
  uh: 'ʊ',
  uw: 'u:',
  er: 'ɜ:',
  ey: 'eɪ',
  ay: 'aɪ',
  oy: 'ɔɪ',
  aw: 'aʊ',
  ow: 'oʊ',
};

/** "th" becomes "θ"; a code of two parts such as "ax r" becomes "ər". */
export function soundSymbol(code: string): string {
  return code
    .trim()
    .split(/\s+/)
    .map((part) => SYMBOLS[part] ?? part)
    .join('');
}

/**
 * Which of the 12 rules a sound tests, or `null` when it is not one Uzbek speakers confuse.
 * Word stress (rule 11) is not a sound of its own and cannot be told from sound scores.
 */
export function ruleOfSound(sound: string, heard: string | null, isLastInWord: boolean): number | null {
  if (isLastInWord && ['d', 'g', 'b', 'z'].includes(sound)) return 7;
  if (isLastInWord && sound === 'v' && heard === 'f') return 7;
  switch (sound) {
    case 'θ':
      return 1;
    case 'ð':
      return 2;
    case 'w':
    case 'v':
      return 3;
    case 'h':
      return 4;
    case 'f':
      return 5;
    case 'p':
      return heard === 'f' ? 5 : null;
    case 'r':
      return 6;
    case 'ŋ':
      return 8;
    case 'æ':
      return 9;
    case 'e':
      return heard === 'æ' ? 9 : null;
    case 'ɪ':
    case 'i:':
      return 10;
    case 'ə':
      return 12;
    default:
      return null;
  }
}

/** One sound of a word, scored from the voice itself. */
export interface MeasuredSound {
  sound: string;
  score: number;
  /** The sound that was said instead, when it was recognisably another one. */
  heard: string | null;
  ruleId: number | null;
}

/**
 * The sound that spoiled a word, if one did. Sounds of the 12 rules come first: they have advice.
 * Inside a word that was clear as a whole, only an obvious miss counts.
 */
export function slipOf(word: { score: number; sounds: MeasuredSound[] }): MeasuredSound | null {
  const limit = word.score < 80 ? 80 : 60;
  const slips = word.sounds.filter((s) => s.score < limit).sort((a, b) => a.score - b.score);
  return slips.find((s) => s.ruleId !== null) ?? slips[0] ?? null;
}

export interface RuleScore {
  ruleId: number;
  score: number;
}

/** One average per rule, so that a sentence full of the same sound still counts as one attempt. */
export function averageByRule(
  scores: ReadonlyArray<{ ruleId: number | null; score: number }>,
): RuleScore[] {
  const byRule = new Map<number, number[]>();
  for (const { ruleId, score } of scores) {
    if (ruleId !== null) byRule.set(ruleId, [...(byRule.get(ruleId) ?? []), score]);
  }
  return [...byRule].map(([ruleId, list]) => ({
    ruleId,
    score: list.reduce((sum, score) => sum + score, 0) / list.length,
  }));
}

const RECENT_ATTEMPTS = 10;

/** Adds a result to a sound's average over about the last ten, so practice shows and old misses fade. */
export function addSoundScore(
  stat: { attempts: number; avgScore: number } | null | undefined,
  score: number,
): { attempts: number; avgScore: number; lastScore: number } {
  const attempts = (stat?.attempts ?? 0) + 1;
  const before = stat?.avgScore ?? 0;
  return {
    attempts,
    avgScore: before + (score - before) / Math.min(attempts, RECENT_ATTEMPTS),
    lastScore: score,
  };
}

/** "/θ/ (voiceless th)" next to a large /θ/ would say the symbol twice, so only the name is kept. */
export function soundName(title: string): string {
  const name = title.replace(/^\/[^/]+\/ \((.+)\)$/, '$1');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The two sounds of a pair, in the order in which the mouth shows them. */
export const PAIRS: Record<number, [string, string]> = {
  3: ['w', 'v'],
  5: ['p', 'f'],
  9: ['æ', 'e'],
  10: ['ɪ', 'i:'],
};

/** Which of the two positions belongs to a sound, or `null` when the rule has only one. */
export function poseOf(ruleId: number, sound: string | null | undefined): number | null {
  const at = sound ? (PAIRS[ruleId]?.indexOf(sound) ?? -1) : -1;
  return at < 0 ? null : at;
}

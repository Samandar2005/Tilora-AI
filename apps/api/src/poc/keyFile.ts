/** The Gemini keys the project has room for, in the order in which they are needed. */
export const GEMINI_ROLES = ['DEV', 'STAGING', 'PROD', 'CONTENT'] as const;

/**
 * Finds Gemini keys in a text they were copied with. Both forms have a fixed length, so a word that
 * was typed right after a key does not become a part of it.
 */
export const findGeminiKeys = (text: string): string[] => [
  ...new Set(text.match(/AQ\.[\w-]{50}|AIza[\w-]{35}/g) ?? []),
];

/** Puts keys into the text of an `.env` file. Every other line stays as it is. */
export function withGeminiKeys(file: string, keys: readonly string[]): string {
  let next = file;
  for (const [i, key] of keys.slice(0, GEMINI_ROLES.length).entries()) {
    const name = `GEMINI_API_KEY_${GEMINI_ROLES[i]}`;
    const line = new RegExp(`^${name}=.*$`, 'm');
    next = line.test(next)
      ? next.replace(line, () => `${name}=${key}`)
      : `${next.replace(/\n*$/, '\n')}${name}=${key}\n`;
  }
  return next;
}

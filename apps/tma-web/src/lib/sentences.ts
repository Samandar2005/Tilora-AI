/** Shorter beginnings such as "Oh!" are read together with what follows. */
const SHORTEST = 14;
/** The API reads at most 500 characters at once. */
const LONGEST = 480;

/** A sentence ends before a capital letter, but not after "Mr." or in "8 a.m. Monday". */
const END =
  /(?<!\b(?:mr|mrs|ms|dr|st|vs|no|etc|[a-z]\.[a-z]|[a-z]))[.!?]+["”’)]*\s+(?=["“‘(]?[A-ZА-ЯЁЎҚҒҲ0-9])/gi;

/**
 * Splits a line to be read aloud into its first sentence and the rest. The first one is short, so
 * its voice is ready soon, and the rest is made while it is being heard.
 */
export function speechParts(line: string): string[] {
  const text = line.trim();
  const sentences: string[] = [];
  let from = 0;
  for (const match of text.matchAll(END)) {
    const to = match.index + match[0].length;
    if (!/[A-ZА-ЯЁЎҚҒҲ0-9"“‘(]/.test(text[to] ?? '')) continue; // the flag above ignores case
    if (to - from < SHORTEST) continue;
    sentences.push(text.slice(from, to).trim());
    from = to;
  }
  sentences.push(text.slice(from).trim());

  const parts: string[] = [];
  for (const sentence of sentences.filter(Boolean)) {
    const last = parts.at(-1);
    const fits = last !== undefined && last.length + sentence.length < LONGEST;
    if (parts.length > 1 && fits) parts[parts.length - 1] = `${last} ${sentence}`;
    else parts.push(sentence.slice(0, LONGEST));
  }
  return parts;
}

/** Uzbek is written in two scripts. The learner reads one of them, the voices know only the other. */

const LETTER_PAIRS: Record<string, string> = {
  'o‘': 'ў', 'g‘': 'ғ', sh: 'ш', ch: 'ч', yo: 'ё', yu: 'ю', ya: 'я', ye: 'е',
}; // prettier-ignore
const LETTERS: Record<string, string> = {
  a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'ҳ', i: 'и', j: 'ж', k: 'к', l: 'л',
  m: 'м', n: 'н', o: 'о', p: 'п', q: 'қ', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'х',
  y: 'й', z: 'з', '’': 'ъ',
}; // prettier-ignore

/** Heard speech is written in Latin letters; this is the same for those who read Cyrillic. */
export function toCyrillic(text: string): string {
  return text.replace(/[A-Za-z][A-Za-z'‘’ʻʼ`]*/g, (word) => {
    if (/^[A-Z]{2,}$/.test(word)) return word; // IELTS, AQSH
    return word
      .replace(/([oOgG])['‘’ʻʼ`]/g, '$1‘')
      .replace(/['ʻʼ`]/g, '’')
      .replace(/^e/, 'э')
      .replace(/^E/, 'Э')
      .replace(/[oOgG]‘|[sScC][hH]|[yY](?:[uUaAeE]|[oO](?!‘))|[A-Za-z’]/g, (letters) => {
        const small = letters.toLowerCase();
        const cyrl = LETTER_PAIRS[small] ?? LETTERS[small] ?? letters;
        return letters[0] === small[0] ? cyrl : cyrl.toUpperCase();
      });
  });
}

const FROM_CYRILLIC = new Map(
  Object.entries({ ...LETTER_PAIRS, ...LETTERS })
    .filter(([latn]) => latn !== 'c' && latn !== 'w')
    .map(([latn, cyrl]) => [cyrl, latn]),
);

/**
 * A line of the AI in clean Latin script: a Cyrillic letter that slipped into a Latin word ("ҳis"), and
 * the many kinds of apostrophes, which the voice and the eye stumble over.
 */
export function tidyLatin(text: string): string {
  return (
    text
      // Speech recognition now and then drops in a letter of Gujarati or Thai
      .replace(/[^\P{L}\p{Script=Latin}\p{Script=Cyrillic}]+/gu, '')
      .replace(/[A-Za-zЀ-ӿ'‘’ʻʼ`]+/g, (word) =>
        /[A-Za-z]/.test(word)
          ? word.replace(/[Ѐ-ӿ]/g, (letter) => {
              const small = letter.toLowerCase();
              const latn = FROM_CYRILLIC.get(small) ?? letter;
              return letter === small ? latn : latn.charAt(0).toUpperCase() + latn.slice(1);
            })
          : word,
      )
      .replace(/([oOgG])['‘’ʻʼ`](?=[A-Za-z])/g, '$1‘')
      .replace(/([A-Za-z])['ʻʼ`](?=[A-Za-z])/g, '$1’')
  );
}

const ONLY_CYRILLIC: Record<string, string> = { э: 'e', ц: 'ts', щ: 'sh', ы: 'i', ь: '' };

/** For the voices: they read Uzbek in Latin letters only and are silent before Cyrillic ones. */
export function toLatin(text: string): string {
  return text.replace(/[Ѐ-ӿ]+/g, (word) =>
    word.replace(/[Ѐ-ӿ]/g, (letter, at: number) => {
      const small = letter.toLowerCase();
      const isOpenE = small === 'е' && (at === 0 || /[аеёиоуэюяў]/i.test(word[at - 1]));
      const latn = isOpenE ? 'ye' : (ONLY_CYRILLIC[small] ?? FROM_CYRILLIC.get(small) ?? letter);
      return letter === small ? latn : latn.charAt(0).toUpperCase() + latn.slice(1);
    }),
  );
}

/**
 * Turns words into Cyrillic while they are still coming. The last word waits for its end: "s" may
 * become "sh", and an "e" is written in two ways.
 */
export class ScriptStream {
  private waiting = '';

  push(piece: string): string {
    const text = this.waiting + piece;
    const cut = text.search(/[A-Za-z'‘’ʻʼ`]+$/);
    this.waiting = cut < 0 ? '' : text.slice(cut);
    return toCyrillic(cut < 0 ? text : text.slice(0, cut));
  }

  /** Whatever was still waiting. */
  end(): string {
    const rest = toCyrillic(this.waiting);
    this.waiting = '';
    return rest;
  }
}

/**
 * Everyday English words that are also given names, or that people put into a display name.
 * They are never replaced throughout a text: "I will go" must survive a learner called Will.
 */
const COMMON_WORDS = new Set(
  `said will mark may grace hope rose art bill jack pat june april august joy faith summer angel king
  queen prince star future happy lucky smart user learner student teacher test tester admin pro english
  uzbek russian tilora dispatcher driver developer engineer doctor manager boss baby girl boy man lady
  mister miss learn speak speaker ielts guest demo new sky sun moon gold diamond dream winner best good
  big love life work world home dear friend nick rob sue ray jay gene dean frank drew chase hunter mason
  carter cook baker smith young brown white black green gray long short price rich miles wade dawn eve
  iris ivy olive pearl ruby crystal amber holly sandy melody harmony justice major norm don guy max sunny
  river brook forest islam nor the and not you name mrs sir`.split(/\s+/),
);

/** Words that follow "my name is" or "I'm" without being a name. */
const NOT_A_NAME = new Set(
  `a an the not very so really just also on in at from of to and or but i it is was that this my your
  hard difficult easy long short common popular rare written spelled pronounced unique sorry fine ready
  here okay sure mr mrs ms dr uzbek kazakh kyrgyz tajik turkmen karakalpak russian american british
  english korean turkish german french chinese indian japanese muslim christian asian european`.split(
    /\s+/,
  ),
);

const APOSTROPHES = "'’‘ʻʼ`";
const WORD = String.raw`\p{L}[\p{L}${APOSTROPHES}-]*`;

const NAME_INTRO_RE = new RegExp(
  String.raw`(?<!\p{L})(?:my\s+(?:full\s+|first\s+|last\s+|sur\s?)?name(?:['’]s|\s+is)|i\s+am\s+called|people\s+call\s+me|(?:mening\s+)?(?:ismim|familiyam)|(?:менинг\s+)?(?:исмим|фамилиям)|меня\s+зовут|моя\s+фамилия)\s+`,
  'giu',
);
/** Weaker introductions: only trusted when the next word is capitalized. */
const CAPITALIZED_INTRO_RE = new RegExp(
  String.raw`(?<!\p{L})(?:[Cc]all\s+me|[Ii](?:['’]m|\s+am)|[Tt]his\s+is)\s+(?=\p{Lu}\p{Ll}{2,}(?:\s*(?:[,.!?]|$)|\s+(?:and|from|speaking|calling|here)(?!\p{L})|\s+\p{Lu}))`,
  'gu',
);

const isCapitalized = (word: string) => /^\p{Lu}/u.test(word);
const isNotName = (word: string) => NOT_A_NAME.has(word.toLowerCase());

export function isCommonWord(word: string): boolean {
  return COMMON_WORDS.has(word.toLowerCase());
}

/** Finds names people introduce themselves with ("My name is Dilnoza Karimova"), in text order. */
export function findIntroducedNames(
  text: string,
): Array<{ start: number; end: number; name: string }> {
  const found: Array<{ start: number; end: number; name: string }> = [];
  for (const [intro, needsCapital] of [
    [NAME_INTRO_RE, false],
    [CAPITALIZED_INTRO_RE, true],
  ] as const) {
    for (const match of text.matchAll(intro)) {
      let position = match.index + match[0].length;
      for (let i = 0; i < 3; i += 1) {
        const word = new RegExp(WORD, 'uy');
        word.lastIndex = position;
        const name = word.exec(text)?.[0].replace(/['’]s$/, '');
        // The first word may be lower case ("my name is ali"); a surname must be capitalized
        if (!name || isNotName(name) || ((i > 0 || needsCapital) && !isCapitalized(name))) break;
        const start = position;
        if (!found.some((f) => f.start === start)) {
          found.push({ start, end: start + name.length, name });
        }
        position = start + name.length + 1;
        if (text[position - 1] !== ' ') break;
      }
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/** Name parts of a profile name worth protecting: "Samandar (PRO)" -> ["Samandar"]. */
export function splitDisplayName(displayName: string): string[] {
  return (displayName.match(new RegExp(WORD, 'gu')) ?? []).filter(
    (part) => part.length >= 3 && !isCommonWord(part),
  );
}

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k',
  л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: "o'", қ: 'q',
  ғ: "g'", ҳ: 'h',
};

/** Whole-word patterns for a name: as written, in Latin script, and with x/kh swapped. */
export function nameSpellings(name: string): RegExp[] {
  const lower = name.toLowerCase();
  const latin = Array.from(lower, (ch) => CYRILLIC_TO_LATIN[ch] ?? ch).join('');
  const spellings = new Set([lower, latin, latin.replaceAll('x', 'kh')]);
  return Array.from(spellings, (spelling) => {
    const source = Array.from(spelling, (ch) =>
      APOSTROPHES.includes(ch)
        ? `[${APOSTROPHES}]?`
        : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    ).join('');
    return new RegExp(String.raw`(?<![\p{L}\p{N}_\[])${source}(?![\p{L}\p{N}_])`, 'giu');
  });
}

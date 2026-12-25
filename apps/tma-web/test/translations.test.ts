import { describe, expect, it } from 'vitest';
import { LANG_LABELS, loadLanguage, TRANSLATIONS } from '../src/i18n/translations.ts';
import type { UiLang } from '../src/types.ts';

await Promise.all((['uz_cyrl', 'ru', 'en'] as const).map(loadLanguage));

const LANGS: UiLang[] = ['uz_latn', 'uz_cyrl', 'ru', 'en'];

/** Every text of a language as plain strings; texts with parameters are called with sample values. */
function texts(lang: UiLang): Map<string, string> {
  return new Map(
    Object.entries(TRANSLATIONS[lang]).map(([key, value]) => [
      key,
      typeof value === 'function' ? (value as (...args: unknown[]) => string)(7, 9) : value,
    ]),
  );
}

describe('Interface texts', () => {
  it('has every text in all four languages', () => {
    const keys = [...texts('uz_latn').keys()];
    expect(keys.length).toBeGreaterThan(100);
    for (const lang of LANGS) {
      expect(LANG_LABELS[lang]).toBeTruthy();
      expect([...texts(lang).keys()]).toEqual(keys);
      for (const [key, text] of texts(lang)) {
        expect(text.trim(), `${lang}.${key}`).not.toBe('');
        expect(text, `${lang}.${key}`).not.toMatch(/undefined|NaN|\[object/);
      }
    }
  });

  it('downloads each language once and keeps the current texts when that fails', async () => {
    const before = TRANSLATIONS.ru;
    await loadLanguage('ru');
    expect(TRANSLATIONS.ru).toBe(before);
    await expect(loadLanguage('de' as UiLang)).rejects.toThrow();
    expect(TRANSLATIONS['de' as UiLang]).toBeUndefined();
  });

  it('writes Cyrillic languages in Cyrillic', () => {
    for (const lang of ['uz_cyrl', 'ru'] as UiLang[]) {
      const latinOnly = [...texts(lang)].filter(([, text]) => !/\p{Script=Cyrillic}/u.test(text));
      // Names of exams and products stay as they are
      for (const [key, text] of latinOnly) {
        expect(text, `${lang}.${key}`).toMatch(
          /^[\d\s/%.,-]*$|IELTS|US|Dispatch|Pro|Telegram|Tilora/,
        );
      }
    }
  });

  it('keeps emoji and internal jargon out of the interface', () => {
    for (const lang of LANGS) {
      for (const [key, text] of texts(lang)) {
        expect(text, `${lang}.${key}`).not.toMatch(/\p{Extended_Pictographic}/u);
        expect(text, `${lang}.${key}`).not.toMatch(
          /SM-2|\bEF\b|\bVAD\b|\bTTS\b|\bL1\b|1\.0x|0\.75x/,
        );
      }
    }
  });

  it('puts the numbers it is given into the text', () => {
    for (const lang of LANGS) {
      const t = TRANSLATIONS[lang];
      expect(t.storySubline(71)).toContain('71%');
      expect(t.understood(64)).toContain('64%');
      expect(t.heardInstead('θ', 's')).toMatch(/\/θ\/.*\/s\/|\/s\/.*\/θ\//);
      expect(t.reviewTitle(12)).toContain('12');
      expect(t.levelNext('B2', 16)).toMatch(/B2.*16|16.*B2/);
      expect(t.proJoined(60, 100)).toContain('60');
    }
  });
});

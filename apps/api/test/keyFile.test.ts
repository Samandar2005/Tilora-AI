import { describe, expect, it } from 'vitest';
import { findGeminiKeys, withGeminiKeys } from '../src/poc/keyFile.js';

const key = (letter: string) => `AQ.${letter.repeat(50)}`;
const old = `AIza${'x'.repeat(35)}`;

describe('Keys that were copied', () => {
  it('are found in any text, once each', () => {
    const text = `bor: ${key('a')}\r\n${key('b')}ushbu keylarni tekshir ${key('a')} ${old}, AQ.short`;
    expect(findGeminiKeys(text)).toEqual([key('a'), key('b'), old]);
    expect(findGeminiKeys('hech narsa')).toEqual([]);
  });

  it('go to their lines and leave the others alone', () => {
    const file = '# izoh\nAZURE_SPEECH_KEY=azure\nGEMINI_API_KEY_DEV=\nGEMINI_API_KEY_PROD=eski\n';
    expect(withGeminiKeys(file, [key('a'), key('b')])).toBe(
      `# izoh\nAZURE_SPEECH_KEY=azure\nGEMINI_API_KEY_DEV=${key('a')}\nGEMINI_API_KEY_PROD=eski\nGEMINI_API_KEY_STAGING=${key('b')}\n`,
    );
    expect(withGeminiKeys('', [key('a')]).trim()).toBe(`GEMINI_API_KEY_DEV=${key('a')}`);
    expect(withGeminiKeys(file, 'abcdef'.split('').map(key))).not.toContain(key('e'));
  });
});

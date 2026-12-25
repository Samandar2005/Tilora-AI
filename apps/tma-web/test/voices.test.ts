import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VoicePicker, VoiceRow } from '../src/components/VoicePicker.tsx';
import { loadLanguage, TRANSLATIONS } from '../src/i18n/translations.ts';
import {
  fetchPartners,
  fetchVoices,
  forgetClips,
  synthesizeSpeechWithMeta,
} from '../src/lib/apiClient.ts';
import { browserVoice, playAudioUrl, stopActiveAudioPlayback } from '../src/lib/speechFallback.ts';
import { aboutVoice, isWoman } from '../src/lib/useVoices.ts';
import type { Speaker, UiLang, VoiceChoice } from '../src/types.ts';

await Promise.all((['uz_cyrl', 'ru', 'en'] as const).map(loadLanguage));
afterEach(() => vi.unstubAllGlobals());

const voice = (about: string, ...speakers: Speaker[]): VoiceChoice => ({
  speakers,
  about: { uz_latn: about, uz_cyrl: about, ru: about, en: about },
});
const british = [
  voice('Calm', 'woman', 'woman3'),
  voice('Measured', 'man', 'man3'),
  voice('Bright', 'woman2', 'woman4'),
];

describe('The browser’s own voice', () => {
  const chrome = [
    { name: 'Microsoft David - English (United States)', lang: 'en-US' },
    { name: 'Microsoft Mark - English (United States)', lang: 'en-US' },
    { name: 'Microsoft Zira - English (United States)', lang: 'en-US' },
    { name: 'Google Deutsch', lang: 'de-DE' },
    { name: 'Google US English', lang: 'en-US' },
    { name: 'Google UK English Female', lang: 'en-GB' },
    { name: 'Google UK English Male', lang: 'en-GB' },
  ];
  const edge = [
    ...chrome.slice(0, 3),
    { name: 'Microsoft Ava Online (Natural) - English (United States)', lang: 'en-US' },
    { name: 'Microsoft Emma Online (Natural) - English (United States)', lang: 'en-US' },
    { name: 'Microsoft Andrew Online (Natural) - English (United States)', lang: 'en-US' },
    { name: 'Microsoft Sonia Online (Natural) - English (United Kingdom)', lang: 'en-GB' },
  ];
  const name = (...args: Parameters<typeof browserVoice>) => browserVoice(...args)?.name;

  it('is a natural one, although the old ones come first in the list', () => {
    expect(name(chrome, 'en-US')).toBe('Google US English');
    expect(name(chrome, 'en-GB')).toBe('Google UK English Female');
    expect(name(chrome, 'en-GB', 'man')).toBe('Google UK English Male');
    expect(name(edge, 'en-US')).toContain('Ava');
    expect(name(edge, 'en-US', 'woman2')).toContain('Emma');
    expect(name(edge, 'en-US', 'woman3')).toContain('Ava'); // there are only two
    expect(name(edge, 'en-GB')).toContain('Sonia');
    expect(name(edge, 'en-US', 'man4')).toContain('Andrew');
  });

  it('is an old one only when there is no other, and none in another language', () => {
    expect(name(chrome.slice(0, 4), 'en-US')).toContain('Zira');
    expect(name(chrome.slice(0, 4), 'en-US', 'man')).toContain('David');
    expect(name(chrome.slice(0, 4), 'en-US', 'man2')).toContain('Mark');
    expect(name([{ name: 'Fiona', lang: 'en-US' }], 'en-US')).toBe('Fiona');
    expect(name([{ name: 'Google Deutsch', lang: 'de-DE' }], 'en-US')).toBeUndefined();
  });
});

describe('A voice that is being heard', () => {
  it('falls silent when it is stopped, and two never speak at once', async () => {
    const clips: Array<{ paused: boolean }> = [];
    vi.stubGlobal(
      'Audio',
      class {
        paused = true;
        constructor() {
          clips.push(this);
        }
        play() {
          this.paused = false;
          return Promise.resolve();
        }
        pause() {
          this.paused = true;
        }
      },
    );
    const speaking = () => clips.map((clip) => !clip.paused);
    const first = playAudioUrl('blob:1');
    expect(speaking()).toEqual([true]);
    const second = playAudioUrl('blob:2');
    expect(speaking()).toEqual([false, true]);
    await first; // whoever waited for it goes on
    stopActiveAudioPlayback();
    expect(speaking()).toEqual([false, false]);
    await second;
  });
});

describe('Voices from the API', () => {
  it('are asked for once in a session, for each accent, and again after a failure', async () => {
    const asked: string[] = [];
    let isDown = true;
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url.replace(/^.*\/v1/, ''));
      if (isDown) return new Response('{}', { status: 503 });
      return Response.json(url.includes('partners') ? { partners: [] } : { voices: british });
    });
    await expect(fetchVoices('one', 'US')).rejects.toThrow();
    isDown = false;
    expect(await fetchVoices('one', 'US')).toHaveLength(3);
    await fetchVoices('one', 'US');
    await fetchVoices('one', 'UK');
    await fetchPartners('one');
    await fetchPartners('one');
    await fetchPartners('two'); // somebody else has signed in, with voices of their own
    expect(asked).toEqual([
      '/voices?accent=US',
      '/voices?accent=US',
      '/voices?accent=UK',
      '/partners',
      '/partners',
    ]);
  });

  it('read the same words again once another reader is chosen', async () => {
    const fetched = vi.fn(async () => new Response('mp3'));
    vi.stubGlobal('fetch', fetched);
    const word = { token: 't', text: 'think', targetAccent: 'US' as const };
    await synthesizeSpeechWithMeta(word);
    await synthesizeSpeechWithMeta(word);
    expect(fetched).toHaveBeenCalledTimes(1);
    forgetClips();
    await synthesizeSpeechWithMeta(word);
    expect(fetched).toHaveBeenCalledTimes(2);
  });
});

describe('The window with the voices', () => {
  const show = (voices: VoiceChoice[], chosen: Speaker, uiLang: UiLang = 'uz_latn') =>
    renderToStaticMarkup(
      createElement(VoicePicker, {
        token: 't',
        t: TRANSLATIONS[uiLang],
        uiLang,
        targetAccent: 'UK',
        voices,
        chosen,
        onChoose: () => undefined,
      }),
    );

  it('shows women and men apart, and marks the one that is chosen', () => {
    for (const uiLang of ['uz_latn', 'uz_cyrl', 'ru', 'en'] as const) {
      const html = show(british, 'woman4', uiLang); // shares the voice of "woman2"
      const t = TRANSLATIONS[uiLang];
      expect(html.indexOf(t.voicesWomen)).toBeGreaterThan(-1);
      expect(html.indexOf(t.voicesMen)).toBeGreaterThan(html.indexOf('Bright'));
      expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
      expect(html.split('aria-pressed="true"')[1]).toMatch(/^[^]*?Bright/);
    }
  });

  it('is one list for a partner', () => {
    const women = british.filter(({ speakers }) => isWoman(speakers[0]));
    const html = show(women, 'woman');
    expect(html).not.toContain(TRANSLATIONS.uz_latn.voicesWomen);
    expect(html).not.toContain('Measured');
  });

  it('opens from a row that tells whose voice it is now', () => {
    const about = aboutVoice(british, 'man3', 'ru');
    const label = TRANSLATIONS.ru.voiceOf('Jack');
    const html = renderToStaticMarkup(
      createElement(VoiceRow, { label, about, onOpen: () => undefined }),
    );
    expect(html).toContain('Голос: Jack');
    expect(html).toContain('Measured');
    expect(aboutVoice([], 'man', 'ru')).toBe('');
  });
});

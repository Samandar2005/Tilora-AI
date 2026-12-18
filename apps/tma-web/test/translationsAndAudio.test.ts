import { describe, expect, it } from 'vitest';
import { LANG_LABELS, TRANSLATIONS } from '../src/i18n/translations.ts';
import { encodePcmWavBytes } from '../src/lib/audioRecorder.ts';
import { isVocabWordDueOnDate, previewSm2NextIntervals } from '../src/lib/vocabSm2.ts';
import type { UiLang, UserVocabWord } from '../src/types.ts';

describe('Tilora TMA 4-Alphabet i18n & PCM WAV Recorder', () => {
  it('provides complete localized copy across all 4 scripts (uz_latn, uz_cyrl, ru, en)', () => {
    const langs: UiLang[] = ['uz_latn', 'uz_cyrl', 'ru', 'en'];
    for (const lang of langs) {
      expect(LANG_LABELS[lang]).toBeTruthy();
      expect(TRANSLATIONS[lang].slogan.length).toBeGreaterThan(5);
      expect(TRANSLATIONS[lang].storySubline(71)).toContain('71%');
      expect(TRANSLATIONS[lang].waitlistSuccess(60, 60)).toContain('60/60');
      expect(TRANSLATIONS[lang].accountTitle.length).toBeGreaterThan(3);
      expect(TRANSLATIONS[lang].liveSavedChats.length).toBeGreaterThan(3);
      expect(TRANSLATIONS[lang].liveContinueChat.length).toBeGreaterThan(3);
      expect(TRANSLATIONS[lang].liveLevelUpBanner('A2', 'B1')).toContain('B1');
      expect(TRANSLATIONS[lang].navVocab.length).toBeGreaterThan(2);
      expect(TRANSLATIONS[lang].vocabTitle.length).toBeGreaterThan(5);
      expect(TRANSLATIONS[lang].memoryTitle.length).toBeGreaterThan(5);
      expect(TRANSLATIONS[lang].liveTargetVocabTitle.length).toBeGreaterThan(5);
      expect(TRANSLATIONS[lang].liveTextPlaceholder.length).toBeGreaterThan(5);
      expect(TRANSLATIONS[lang].liveIdeaSendBtn.length).toBeGreaterThan(2);
      expect(TRANSLATIONS[lang].liveSpaceHint.length).toBeGreaterThan(5);
      expect(TRANSLATIONS[lang].accountStreakLabel.length).toBeGreaterThan(3);
      expect(TRANSLATIONS[lang].streakDays(5)).toContain('5');
      expect(TRANSLATIONS[lang].compareVoiceTitle.length).toBeGreaterThan(5);
      expect(TRANSLATIONS[lang].playMyVoice.length).toBeGreaterThan(4);
      expect(TRANSLATIONS[lang].nativeNormalBtn).toContain('1.0x');
      expect(TRANSLATIONS[lang].nativeSlowBtn).toContain('0.75x');
      expect(TRANSLATIONS[lang].themeDarkLabel.length).toBeGreaterThan(4);
      expect(TRANSLATIONS[lang].themeLightLabel.length).toBeGreaterThan(4);
      expect(TRANSLATIONS[lang].vocabFilterDue.length).toBeGreaterThan(4);
      expect(TRANSLATIONS[lang].vocabSm2Hard.length).toBeGreaterThan(2);
      expect(TRANSLATIONS[lang].vocabSm2Good.length).toBeGreaterThan(2);
      expect(TRANSLATIONS[lang].vocabSm2Easy.length).toBeGreaterThan(2);
      expect(TRANSLATIONS[lang].vocabSm2DaysShort(4)).toContain('4');
    }
  });

  it('computes SM-2 due state and interval previews accurately on client', () => {
    const baseWord: UserVocabWord = {
      id: 'w1',
      userId: 'u1',
      assignedDate: '2026-12-18',
      word: 'resilient',
      ipa: '/rɪˈzɪljənt/',
      partOfSpeech: 'adjective',
      cefrLevel: 'B2',
      topic: 'general',
      meaningLocalized: 'chidamli',
      examplesJson: [],
      status: 'new',
      usageCountInChat: 0,
      targetUseCount: 3,
      easeFactor: 2.5,
      intervalDays: 1,
      lastUsedAt: null,
      createdAt: '',
      updatedAt: '',
    };

    expect(isVocabWordDueOnDate(baseWord, '2026-12-18')).toBe(true);
    expect(previewSm2NextIntervals(baseWord)).toEqual({ hard: 1, good: 2, easy: 4 });

    const reviewedToday: UserVocabWord = {
      ...baseWord,
      status: 'learning',
      intervalDays: 4,
      easeFactor: 2.6,
      lastUsedAt: '2026-12-18T12:00:00.000Z',
    };
    expect(isVocabWordDueOnDate(reviewedToday, '2026-12-18')).toBe(false);
    expect(isVocabWordDueOnDate(reviewedToday, '2026-12-22')).toBe(true);
    expect(previewSm2NextIntervals(reviewedToday)).toEqual({ hard: 1, good: 10, easy: 14 });
  });

  it('encodes valid 16kHz mono PCM WAV headers in RAM', () => {
    const chunk = new Float32Array([0, 0.5, -0.5, 1.2, -1.2]);
    const wav = encodePcmWavBytes([chunk], 16_000);

    expect(wav.byteLength).toBe(44 + chunk.length * 2);
    const ascii = String.fromCharCode(...wav.slice(0, 4));
    const wave = String.fromCharCode(...wav.slice(8, 12));
    expect(ascii).toBe('RIFF');
    expect(wave).toBe('WAVE');

    const view = new DataView(wav.buffer);
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16_000); // 16kHz
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
  });
});

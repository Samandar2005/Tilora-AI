import { describe, expect, it } from 'vitest';
import { encodePcmWavBytes } from '../src/lib/audioRecorder.ts';
import { isVocabWordDueOnDate, previewSm2NextIntervals } from '../src/lib/vocabSm2.ts';
import type { UserVocabWord } from '../src/types.ts';

describe('Word review schedule and the voice recorder', () => {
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

import { describe, expect, it } from 'vitest';
import {
  adviceOn,
  drawTune,
  endingOf,
  layOver,
  rangeOf,
  togetherness,
  tuneOf,
} from '../src/lib/pitch.ts';
import { MELODIES } from '../src/lib/melodies.ts';
import { markedParts, plainText } from '../src/lib/marked.ts';

const RATE = 16_000;

/**
 * A voice: a sum of harmonics whose pitch follows `melody` (semitones around `base` Hz), with a
 * pause wherever the melody is `null`.
 */
function voice(melody: Array<number | null>, base: number, seconds: number): Float32Array {
  const samples = new Float32Array(Math.round(seconds * RATE));
  let phase = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const at = (i / samples.length) * (melody.length - 1);
    const [a, b] = [melody[Math.floor(at)], melody[Math.ceil(at)]];
    if (a === null || b === null) {
      samples[i] = 0.0004 * Math.sin(i);
      continue;
    }
    const tone = a + (b - a) * (at - Math.floor(at));
    phase += (2 * Math.PI * base * 2 ** (tone / 12)) / RATE;
    samples[i] = 0.2 * (Math.sin(phase) + 0.7 * Math.sin(2 * phase) + 0.45 * Math.sin(3 * phase));
  }
  return samples;
}

const RISING = [0, 1, 4, 2, 0, null, 0, -1, 1, 5, 8];
const FALLING = [0, 2, 5, 3, 1, null, 1, 0, -2, -4, -6];
const tune = (melody: Array<number | null>, base = 120, seconds = 1.8) =>
  tuneOf(voice(melody, base, seconds), RATE)!;

describe('The tune of speech', () => {
  it('is measured in semitones, for low and high voices alike', () => {
    for (const base of [95, 140, 220, 300]) {
      const heard = tune([0, 6], base);
      const tones = heard.tones.filter((t): t is number => t !== null);
      expect(tones.length).toBeGreaterThan(150);
      expect(tones.at(-1)! - tones[0], `${base} Hz`).toBeCloseTo(6, 0);
      expect(rangeOf(heard)).toBeGreaterThan(4);
    }
  });

  it('knows pauses, silence and noise from a voice', () => {
    expect(tune(RISING).tones.filter((t) => t === null).length).toBeGreaterThan(10);
    expect(tuneOf(new Float32Array(RATE), RATE)).toBeNull();
    expect(tuneOf(new Float32Array(200), RATE)).toBeNull();
    let seed = 7;
    const noise = Float32Array.from({ length: RATE }, () => {
      seed = (seed * 16_807) % 2_147_483_647;
      return (seed / 2_147_483_647 - 0.5) * 0.4;
    });
    expect(tuneOf(noise, RATE)).toBeNull();
  });

  it('tells how a sentence ends', () => {
    expect(endingOf(tune(RISING))).toBeGreaterThan(3);
    expect(endingOf(tune(FALLING))).toBeLessThan(-3);
    expect(Math.abs(endingOf(tune([0, 3, 0, 0, 0, 0])))).toBeLessThan(1);
  });

  it('is compared whatever the voice and the speed', () => {
    const model = tune(RISING, 210, 1.6);
    const slowMan = tune(RISING, 105, 2.4);
    const laid = layOver(model, slowMan);
    expect(laid).toHaveLength(model.tones.length);
    expect(togetherness(model.tones, laid)).toBeGreaterThan(0.85);
    expect(togetherness(model.tones, layOver(model, tune(FALLING, 105, 2)))).toBeLessThan(0.6);
  });

  it('gives one piece of advice, the most important one', () => {
    const model = tune(RISING, 210);
    expect(adviceOn(tune(RISING, 110, 2.3), model, 'up')).toBe('close');
    expect(adviceOn(tune([0, 0.5, 0.2, 0.4, 0.8], 110), model, 'up')).toBe('flat');
    expect(adviceOn(tune(FALLING, 110), model, 'up')).toBe('endUp');
    expect(adviceOn(tune(RISING, 110), tune(FALLING, 210), 'down')).toBe('endDown');
    // Without a speaker to compare with, only the ending is known
    expect(adviceOn(tune(RISING, 110), null, 'up')).toBe('near');
    expect(adviceOn(tune(FALLING, 110), null, 'up')).toBe('endUp');
  });

  it('is drawn as lines with gaps where the voice pauses', () => {
    const box = { width: 300, height: 100, low: -6, high: 6 };
    const path = drawTune([0, 1, 2, null, null, 3, ...Array<null>(20).fill(null), -2, -20], box);
    expect(path.match(/M/g)).toHaveLength(2);
    expect(path).not.toMatch(/NaN|Infinity|-/);
    expect(drawTune([null, null], box)).toBe('');
  });
});

describe('Sentences for the tune', () => {
  it('cover every pattern and mark one word', () => {
    expect(new Set(MELODIES.map((m) => m.kind)).size).toBe(6);
    expect(new Set(MELODIES.map((m) => m.text)).size).toBe(MELODIES.length);
    for (const { text, kind, end } of MELODIES) {
      expect(markedParts(text).filter((part) => part.hot)).toHaveLength(1);
      expect(plainText(text)).not.toMatch(/[{}]/);
      expect(end).toBe(kind === 'yesNo' || kind === 'polite' ? 'up' : 'down');
    }
  });

  it('splits marked letters from the rest', () => {
    expect(markedParts('{th}ink')).toEqual([
      { text: 'th', hot: true },
      { text: 'ink', hot: false },
    ]);
    expect(markedParts('no marks')).toEqual([{ text: 'no marks', hot: false }]);
  });
});

/**
 * The tune of speech, measured from the sound itself. Everything happens on the device: nothing is
 * sent anywhere, and no AI guesses anything.
 */

/** One value for every hundredth of a second. */
export interface Tune {
  /** Semitones above or below the speaker's own middle; `null` where the voice pauses. */
  tones: Array<number | null>;
  loudness: number[];
}

/** Pitch needs no more than this, and phones thank us for it. */
const RATE = 8_000;
const HOP = RATE / 100;
const FRAME = RATE / 25;
const LOWEST_HZ = 70;
const HIGHEST_HZ = 480;
/** How much a frame must resemble itself one period later to count as voice. */
const VOICED = 0.62;

function toRate(samples: Float32Array, rate: number): Float32Array {
  const step = rate / RATE;
  if (step <= 1) return samples;
  const out = new Float32Array(Math.floor(samples.length / step));
  for (let i = 0; i < out.length; i += 1) {
    const from = Math.floor(i * step);
    const to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = from; j < to; j += 1) sum += samples[j];
    out[i] = sum / (to - from);
  }
  return out;
}

const middle = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

/** The frequency of one frame, or `null` when it is not a voice. */
function frequencyAt(x: Float32Array, from: number): number | null {
  const longest = Math.ceil(RATE / LOWEST_HZ);
  const shortest = Math.floor(RATE / HIGHEST_HZ);
  const likeness = new Float32Array(longest + 2);
  let best = 0;
  for (let lag = shortest - 1; lag <= longest + 1; lag += 1) {
    let same = 0;
    let energy = 0;
    for (let i = from; i < from + FRAME - lag; i += 1) {
      same += x[i] * x[i + lag];
      energy += x[i] * x[i] + x[i + lag] * x[i + lag];
    }
    likeness[lag] = energy > 0 ? (2 * same) / energy : 0;
    if (lag >= shortest && lag <= longest) best = Math.max(best, likeness[lag]);
  }
  if (best < VOICED) return null;
  // The first good peak: later ones are the same period counted twice
  for (let lag = shortest; lag <= longest; lag += 1) {
    const [before, here, after] = [likeness[lag - 1], likeness[lag], likeness[lag + 1]];
    if (here < best * 0.88 || here < before || here < after) continue;
    const bend = before - 2 * here + after;
    return RATE / (lag + (bend === 0 ? 0 : (0.5 * (before - after)) / bend));
  }
  return null;
}

/** Follows the tune of a clip. Returns `null` when there is too little voice in it. */
export function tuneOf(samples: Float32Array, rate: number): Tune | null {
  const x = toRate(samples, rate);
  const count = Math.floor((x.length - FRAME) / HOP);
  if (count < 10) return null;
  const loudness: number[] = [];
  for (let f = 0; f < count; f += 1) {
    let sum = 0;
    for (let i = f * HOP; i < f * HOP + FRAME; i += 1) sum += x[i] * x[i];
    loudness.push(Math.sqrt(sum / FRAME));
  }
  const loudest = Math.max(...loudness);
  const quiet = Math.max(0.004, loudest * 0.07);
  const hz = loudness.map((loud, f) => (loud < quiet ? null : frequencyAt(x, f * HOP)));

  const voiced = hz.filter((value): value is number => value !== null);
  if (voiced.length < 15) return null;
  const usual = middle(voiced);
  let tones = hz.map((value) => {
    if (value === null) return null;
    let tone = 12 * Math.log2(value / usual);
    // A period counted double or by half is an octave off
    while (tone > 9.5) tone -= 12;
    while (tone < -9.5) tone += 12;
    return tone;
  });
  // Single frames that jump away from their neighbours are slips of the measuring
  tones = tones.map((tone, i) => {
    if (tone === null) return null;
    const near = tones.slice(Math.max(0, i - 2), i + 3).filter((t): t is number => t !== null);
    return near.length < 3 ? null : middle(near);
  });

  const first = tones.findIndex((tone) => tone !== null);
  let last = tones.length - 1;
  while (last > 0 && tones[last] === null) last -= 1;
  if (first < 0 || last - first < 15) return null;
  return {
    tones: tones.slice(first, last + 1),
    loudness: loudness.slice(first, last + 1).map((loud) => loud / loudest),
  };
}

const known = (tones: Array<number | null>): number[] =>
  tones.filter((tone): tone is number => tone !== null);

/** How far the voice goes up and down, in semitones, without the rare extremes. */
export function rangeOf(tune: Tune): number {
  const sorted = known(tune.tones).sort((a, b) => a - b);
  const at = (part: number) => sorted[Math.round((sorted.length - 1) * part)] ?? 0;
  return at(0.92) - at(0.08);
}

/** Where the voice goes at the end: semitones up (+) or down (-) over the last third. */
export function endingOf(tune: Tune): number {
  const from = Math.floor(tune.tones.length * 0.67);
  const points = tune.tones
    .slice(from)
    .flatMap((tone, i): Array<[number, number]> => (tone === null ? [] : [[i, tone]]));
  if (points.length < 5) return 0;
  const mean = (pick: 0 | 1) => points.reduce((sum, p) => sum + p[pick], 0) / points.length;
  const [mx, my] = [mean(0), mean(1)];
  const over = points.reduce((sum, [x, y]) => sum + (x - mx) * (y - my), 0);
  const under = points.reduce((sum, [x]) => sum + (x - mx) ** 2, 0);
  return under === 0 ? 0 : (over / under) * (points[points.length - 1][0] - points[0][0]);
}

/**
 * Lays one tune over another although nobody speaks at the same speed: for every moment of `model`
 * the tone the learner had at that place of the sentence.
 */
export function layOver(model: Tune, own: Tune): Array<number | null> {
  const [n, m] = [model.tones.length, own.tones.length];
  const width = m + 1;
  const cost = new Float32Array((n + 1) * width).fill(Infinity);
  cost[0] = 0;
  const reach = Math.max(12, Math.round(m * 0.22));
  const apart = (i: number, j: number) => {
    const [a, b] = [model.tones[i], own.tones[j]];
    const tone =
      a === null || b === null ? (a === b ? 0 : 2.5) : Math.min(6, Math.abs(a - b)) * 0.5;
    return tone + 4 * Math.abs(model.loudness[i] - own.loudness[j]);
  };
  for (let i = 1; i <= n; i += 1) {
    const at = Math.round((i / n) * m);
    for (let j = Math.max(1, at - reach); j <= Math.min(m, at + reach); j += 1) {
      const from = Math.min(
        cost[(i - 1) * width + j - 1],
        cost[(i - 1) * width + j] + 0.35,
        cost[i * width + j - 1] + 0.35,
      );
      cost[i * width + j] = from + apart(i - 1, j - 1);
    }
  }
  const met: number[][] = Array.from({ length: n }, () => []);
  let [i, j] = [n, m];
  while (i > 0 && j > 0) {
    const tone = own.tones[j - 1];
    if (tone !== null) met[i - 1].push(tone);
    const diagonal = cost[(i - 1) * width + j - 1];
    const up = cost[(i - 1) * width + j] + 0.35;
    const left = cost[i * width + j - 1] + 0.35;
    if (diagonal <= up && diagonal <= left) [i, j] = [i - 1, j - 1];
    else if (up <= left) i -= 1;
    else j -= 1;
  }
  return met.map((list) =>
    list.length > 0 ? list.reduce((a, b) => a + b, 0) / list.length : null,
  );
}

/** From -1 to 1: whether two tunes go up and down together. */
export function togetherness(a: Array<number | null>, b: Array<number | null>): number {
  const pairs = a.flatMap((tone, i): Array<[number, number]> => {
    const other = b[i];
    return tone === null || other === null || other === undefined ? [] : [[tone, other]];
  });
  if (pairs.length < 10) return 0;
  const mean = (pick: 0 | 1) => pairs.reduce((sum, p) => sum + p[pick], 0) / pairs.length;
  const [ma, mb] = [mean(0), mean(1)];
  let [both, va, vb] = [0, 0, 0];
  for (const [x, y] of pairs) {
    both += (x - ma) * (y - mb);
    va += (x - ma) ** 2;
    vb += (y - mb) ** 2;
  }
  return va === 0 || vb === 0 ? 0 : both / Math.sqrt(va * vb);
}

export type Ending = 'up' | 'down' | 'level';
const goes = (ending: number): Ending => (ending > 1.4 ? 'up' : ending < -1 ? 'down' : 'level');

export type TuneAdvice = 'close' | 'near' | 'flat' | 'endUp' | 'endDown';

/** The one thing to tell the learner. Without a model only the ending can be judged. */
export function adviceOn(own: Tune, model: Tune | null, expected: 'up' | 'down'): TuneAdvice {
  const wanted = model ? goes(endingOf(model)) : expected;
  const mine = goes(endingOf(own));
  if (rangeOf(own) < Math.min(3.5, (model ? rangeOf(model) : 5) * 0.45)) return 'flat';
  if (wanted === 'up' && mine !== 'up') return 'endUp';
  if (wanted === 'down' && mine === 'up') return 'endDown';
  if (!model) return 'near';
  return togetherness(model.tones, layOver(model, own)) >= 0.7 ? 'close' : 'near';
}

/** A tune as SVG paths, one for each stretch of voice. Short gaps, as in "p" or "t", are bridged. */
export function drawTune(
  tones: Array<number | null>,
  box: { width: number; height: number; low: number; high: number },
): string {
  const place = (tone: number, i: number) => {
    const x = (i / Math.max(1, tones.length - 1)) * box.width;
    const y = box.height * (1 - (tone - box.low) / (box.high - box.low));
    return `${x.toFixed(1)} ${Math.max(0, Math.min(box.height, y)).toFixed(1)}`;
  };
  let path = '';
  let last = -Infinity;
  tones.forEach((tone, i) => {
    if (tone === null) return;
    if (i - last === 1 && i % 2 === 1 && tones[i + 1] !== null) {
      last = i; // every other point is enough
      return;
    }
    path += `${i - last > 14 ? 'M' : 'L'}${place(tone, i)}`;
    last = i;
  });
  return path;
}

/** Decodes a clip to samples; `null` when the browser cannot read it. */
export async function samplesOf(
  clip: Blob,
): Promise<{ samples: Float32Array; rate: number } | null> {
  const context = new OfflineAudioContext(1, 1, 16_000);
  try {
    const sound = await context.decodeAudioData(await clip.arrayBuffer());
    return { samples: sound.getChannelData(0), rate: sound.sampleRate };
  } catch {
    return null;
  }
}

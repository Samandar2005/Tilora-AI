/**
 * Finds what somebody says in the sound of an open microphone: where it begins, what belongs to it,
 * and when it is over. Works on 16 kHz sound and keeps everything in memory.
 */

const RATE = 16_000;
const FRAME_MS = 20;
const FRAME = (RATE * FRAME_MS) / 1000;

/** Kept from before the voice: "th", "f" and "h" are much quieter than the vowel after them. */
const LEAD_IN_MS = 400;
/** Kept after the voice: a soft "s" or "t" at the end of a word. */
const TAIL_MS = 300;
/** Less voice than this is a click or a cough. */
const LEAST_VOICE_MS = 200;
const LONGEST_MS = 60_000;

/** Loudness from which a frame counts as voice in a quiet room, and at most in a loud one. */
const QUIET_ROOM = 0.02;
const LOUD_ROOM = 0.06;
const ABOVE_NOISE = 2.2;

/**
 * How long somebody may think in the middle of a sentence before it counts as finished. Beginners
 * look for words longer.
 */
export function pauseFor(cefrLevel: string): number {
  if (/^A/.test(cefrLevel)) return 1_500;
  return /^B1/.test(cefrLevel) ? 1_250 : 1_000;
}

export function loudness(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / Math.max(1, samples.length));
}

/**
 * Steady noise such as a fan or a street. Between words there is nothing but noise, so it is the
 * quietest tenth of a second of the last three seconds.
 */
class NoiseFloor {
  private tenth: number[] = [];
  private readonly tenths: number[] = [];

  add(level: number): void {
    this.tenth.push(level);
    if (this.tenth.length < 5) return;
    this.tenths.push(this.tenth.reduce((a, b) => a + b) / this.tenth.length);
    this.tenth = [];
    if (this.tenths.length > 30) this.tenths.shift();
  }

  get threshold(): number {
    const noise = this.tenths.length > 0 ? Math.min(...this.tenths) : 0;
    return Math.min(LOUD_ROOM, Math.max(QUIET_ROOM, noise * ABOVE_NOISE));
  }
}

export interface UtteranceEvents {
  /** Somebody is speaking. */
  onStart?: () => void;
  /** Sound that belongs to the utterance for certain, as soon as that is known. */
  onSound?: (samples: Float32Array) => void;
  /** A pause has begun: what was said so far is complete, even if more may follow. */
  onPause?: () => void;
  onEnd: (sound: Float32Array[]) => void;
}

export class UtteranceFinder {
  private readonly noise = new NoiseFloor();
  private rest = new Float32Array(0);
  /** Frames that may turn out to belong to the utterance. */
  private held: Float32Array[] = [];
  private sound: Float32Array[] = [];
  private speaking = false;
  private voicedMs = 0;
  private silentMs = 0;

  constructor(
    private readonly pauseMs: number,
    private readonly events: UtteranceEvents,
  ) {}

  get isSpeaking(): boolean {
    return this.speaking;
  }

  add(samples: Float32Array): void {
    const all = new Float32Array(this.rest.length + samples.length);
    all.set(this.rest);
    all.set(samples, this.rest.length);
    let at = 0;
    for (; at + FRAME <= all.length; at += FRAME) this.addFrame(all.slice(at, at + FRAME));
    this.rest = all.slice(at);
  }

  /** Ends the utterance now. `false` when nobody has spoken. */
  finish(): boolean {
    if (!this.speaking) return false;
    this.end();
    return true;
  }

  reset(): void {
    this.held = [];
    this.sound = [];
    this.rest = new Float32Array(0);
    this.speaking = false;
    this.voicedMs = 0;
    this.silentMs = 0;
  }

  private addFrame(frame: Float32Array): void {
    const level = loudness(frame);
    const isVoice = level >= this.noise.threshold;
    this.noise.add(level);
    this.held.push(frame);
    this.silentMs = isVoice ? 0 : this.silentMs + FRAME_MS;
    if (this.speaking) {
      if (isVoice || this.silentMs <= TAIL_MS) this.keep();
      if (this.silentMs === TAIL_MS) this.events.onPause?.();
      if (this.silentMs >= this.pauseMs || this.sound.length * FRAME_MS >= LONGEST_MS) this.end();
      return;
    }
    if (isVoice) this.voicedMs += FRAME_MS;
    else if (this.silentMs >= LEAD_IN_MS) this.voicedMs = 0;
    if (this.voicedMs === 0) {
      while (this.held.length * FRAME_MS > LEAD_IN_MS) this.held.shift();
    } else if (this.voicedMs >= LEAST_VOICE_MS) {
      this.speaking = true;
      this.events.onStart?.();
      this.keep();
    }
  }

  private keep(): void {
    for (const frame of this.held) {
      this.sound.push(frame);
      this.events.onSound?.(frame);
    }
    this.held = [];
  }

  private end(): void {
    const { sound } = this;
    this.reset();
    this.events.onEnd(sound);
  }
}

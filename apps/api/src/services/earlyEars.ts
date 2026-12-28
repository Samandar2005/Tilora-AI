import { isSilentWav } from '../audio/ramTranscoder.js';

/** On top of the pause the client has heard: most breaths are over by then. */
const SURE_AFTER_MS = 350;
/** Somebody who stops and goes on again and again is listened to at the end. */
const TRIES = 2;
const KEPT_MS = 60_000;

interface Ear {
  /** The pieces that were there when it began to listen. */
  pieces: number;
  tries: number;
  touchedAt: number;
  timer?: NodeJS.Timeout;
  heard?: Promise<string | null>;
}

/**
 * Begins to write down what was said as soon as somebody stops speaking, while the client still waits
 * whether they go on. When they do, nothing is lost: the whole is listened to again.
 */
export class EarlyEars {
  private readonly ears = new Map<string, Ear>();

  constructor(
    private readonly listen: (wav: Buffer) => Promise<string>,
    private readonly sureAfterMs = SURE_AFTER_MS,
    private readonly now: () => number = Date.now,
  ) {}

  /** Nobody speaks at the moment; `soFar` gives the clip, or `null` when a piece is missing. */
  paused(owner: string, clipId: string, pieces: number, soFar: () => Buffer | null): void {
    const key = `${owner}:${clipId}`;
    const before = this.ears.get(key);
    clearTimeout(before?.timer);
    const tries = (before?.tries ?? 0) + 1;
    const ear: Ear = { pieces, tries, touchedAt: this.now() };
    this.ears.set(key, ear);
    if (tries > TRIES) return;
    ear.timer = setTimeout(() => {
      const wav = soFar();
      if (!wav || isSilentWav(wav)) return;
      ear.heard = this.listen(wav)
        .then((text) => text.trim() || null)
        .catch(() => null)
        .finally(() => wav.fill(0));
    }, this.sureAfterMs);
  }

  /** Another piece: when it comes after the pause they speak on, and what was heard is not all of it. */
  wentOn(owner: string, clipId: string, piece: number): void {
    const ear = this.ears.get(`${owner}:${clipId}`);
    if (!ear || piece < ear.pieces) return;
    clearTimeout(ear.timer);
    ear.heard = undefined;
  }

  /** What was said in exactly this many pieces, or `null`: then the clip has to be listened to. */
  async take(owner: string, clipId: string, pieces: number): Promise<string | null> {
    const key = `${owner}:${clipId}`;
    const ear = this.ears.get(key);
    this.ears.delete(key);
    clearTimeout(ear?.timer);
    return ear?.pieces === pieces && ear.heard ? ear.heard : null;
  }

  sweep(): void {
    for (const [key, ear] of this.ears) {
      if (this.now() - ear.touchedAt > KEPT_MS) this.ears.delete(key);
    }
  }

  clear(): void {
    for (const ear of this.ears.values()) clearTimeout(ear.timer);
    this.ears.clear();
  }
}

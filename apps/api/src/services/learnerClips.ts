import { withoutPauses } from '../audio/speechRhythm.js';

/** Sound of the learner: 16-bit samples at 16 kHz. */
export const LEARNER_BYTES_PER_SEC = 32_000;
/** Kept from before the partner has finished: a quick learner begins during the last words. */
const LEAD_IN_BYTES = LEARNER_BYTES_PER_SEC;
const LONGEST_BYTES = 60 * LEARNER_BYTES_PER_SEC;
/** Less than this ("Yes, of course") shows little of how somebody speaks. */
const LEAST_VOICE_SEC = 2;

export interface LearnerClip {
  /** The answer with its pauses cut short. */
  pcm: Buffer;
  voicedSec: number;
}

/**
 * The learner's voice in a call, one answer at a time. An answer is in memory only until the
 * partner speaks again; then it is cut into a clip, or wiped.
 */
export class LearnerClips {
  private pieces: Buffer[] = [];
  private bytes = 0;
  private isMixed = false;

  /** What has been said since the partner spoke last. */
  get pending(): readonly Buffer[] {
    return this.pieces;
  }

  /** Takes a piece over: from here on it is wiped here. */
  add(pcm: Buffer, isPartnerSpeaking: boolean): void {
    if (this.bytes >= LONGEST_BYTES) {
      pcm.fill(0);
      return;
    }
    this.pieces.push(pcm);
    this.bytes += pcm.byteLength;
    while (isPartnerSpeaking && this.bytes > LEAD_IN_BYTES) {
      const old = this.pieces.shift()!;
      this.bytes -= old.byteLength;
      old.fill(0);
    }
  }

  /** The learner spoke over the partner, whose voice may be in the first words as well. */
  mix(): void {
    this.isMixed = true;
  }

  /** The partner answers. Returns the answer before that when it is worth listening to again. */
  cut(): LearnerClip | null {
    const all = Buffer.concat(this.pieces);
    const clip = withoutPauses(all, this.isMixed ? 1 : 0);
    this.wipe();
    all.fill(0);
    if (clip.voicedSec >= LEAST_VOICE_SEC) return clip;
    clip.pcm.fill(0);
    return null;
  }

  wipe(): void {
    for (const piece of this.pieces) piece.fill(0);
    this.pieces = [];
    this.bytes = 0;
    this.isMixed = false;
  }
}

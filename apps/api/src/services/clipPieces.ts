import { httpError } from '../routes/routeKit.js';

/** Raw sound as the clients send it: 16-bit mono PCM at 16 kHz, without a header. */
const SAMPLE_RATE = 16_000;
const BYTES_PER_SEC = SAMPLE_RATE * 2;

export const MAX_PIECE_BYTES = 128 * 1024;
const LONGEST_CLIP_BYTES = 180 * BYTES_PER_SEC;
/** A learner speaks into one microphone; the second is for an answer begun while one is on its way. */
const CLIPS_AT_ONCE = 2;
const KEPT_MS = 90_000;

interface OpenClip {
  owner: string;
  pieces: Map<number, Buffer>;
  bytes: number;
  touchedAt: number;
}

/** A WAV file around raw sound. */
export function wavOf(pieces: Buffer[]): Buffer {
  const length = pieces.reduce((sum, piece) => sum + piece.byteLength, 0);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + length, 4);
  header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(BYTES_PER_SEC, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(length, 40);
  return Buffer.concat([header, ...pieces]);
}

/**
 * Clips that arrive while they are still being spoken, so that nobody waits for the upload after
 * the last word. They are kept in memory only, for a short time, and wiped when they are taken.
 */
export class ClipPieces {
  private readonly clips = new Map<string, OpenClip>();
  private bytes = 0;

  constructor(
    private readonly maxBytes = 128 * 1024 * 1024,
    private readonly now: () => number = Date.now,
  ) {}

  add(owner: string, clipId: string, index: number, piece: Buffer): void {
    if (piece.byteLength === 0 || piece.byteLength % 2 !== 0) {
      throw httpError(400, 'Ovoz bo‘lagi buzilgan.', 'BAD_CLIP_PIECE');
    }
    const key = `${owner}:${clipId}`;
    let clip = this.clips.get(key);
    if (!clip) {
      const open = [...this.clips].filter(([, other]) => other.owner === owner);
      for (const [oldest] of open.slice(0, Math.max(0, open.length - CLIPS_AT_ONCE + 1))) {
        this.drop(oldest);
      }
      clip = { owner, pieces: new Map(), bytes: 0, touchedAt: this.now() };
      this.clips.set(key, clip);
    }
    const before = clip.pieces.get(index); // sent again after a lost answer
    const more = piece.byteLength - (before?.byteLength ?? 0);
    if (clip.bytes + more > LONGEST_CLIP_BYTES) {
      this.drop(key);
      throw httpError(413, 'Audio juda uzun. Qisqaroq gapirib ko‘ring.', 'CLIP_TOO_LONG');
    }
    if (this.bytes + more > this.maxBytes) {
      throw httpError(503, 'Server band, ovoz butunligicha yuboriladi.', 'CLIPS_FULL');
    }
    before?.fill(0);
    clip.pieces.set(index, piece);
    clip.bytes += more;
    clip.touchedAt = this.now();
    this.bytes += more;
  }

  /** The whole clip as a WAV file, or `null` when a piece of it is not here. */
  take(owner: string, clipId: string, count: number): Buffer | null {
    const key = `${owner}:${clipId}`;
    const clip = this.clips.get(key);
    if (!clip) return null;
    const pieces: Buffer[] = [];
    for (let i = 0; i < count; i += 1) {
      const piece = clip.pieces.get(i);
      if (piece) pieces.push(piece);
    }
    const whole = count > 0 && pieces.length === count ? wavOf(pieces) : null;
    this.drop(key);
    return whole;
  }

  /** Wipes clips nobody came back for. */
  sweep(): void {
    for (const [key, clip] of this.clips) {
      if (this.now() - clip.touchedAt > KEPT_MS) this.drop(key);
    }
  }

  clear(): void {
    for (const key of [...this.clips.keys()]) this.drop(key);
  }

  get size(): number {
    return this.clips.size;
  }

  private drop(key: string): void {
    const clip = this.clips.get(key);
    if (!clip) return;
    for (const piece of clip.pieces.values()) piece.fill(0);
    this.bytes -= clip.bytes;
    this.clips.delete(key);
  }
}

/** A clip that is at the server already; a request names it instead of carrying the sound. */
export interface SentClip {
  id: string;
  pieces: number;
}

/** A clip as it is handed to a request: its sound, and how far it was sent while it was spoken. */
export interface SpokenClip {
  blob: Blob;
  sent?: Promise<SentClip | null>;
}

type SendPiece = (
  id: string,
  index: number,
  sound: ArrayBuffer,
  /** Nobody speaks after it: the clip may be complete. */
  isPause: boolean,
) => Promise<void>;

/** One second of 16 kHz sound: small enough to be there before the next one is full. */
const PIECE = 16_000;

const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

/** 16-bit little-endian samples, as they stand in a WAV file. */
export function pcm16(samples: Float32Array): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(samples.length * 2));
  samples.forEach((value, i) => {
    const sample = Math.max(-1, Math.min(1, value));
    view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  });
  return view.buffer;
}

/**
 * Sends a clip while it is being spoken, so that the answer does not wait for the upload. When
 * anything goes wrong the whole clip is sent the usual way instead.
 */
export class ClipUpload {
  private readonly id = newId();
  private buffer: Float32Array[] = [];
  private buffered = 0;
  private readonly pieces: Array<Promise<boolean>> = [];

  constructor(private readonly send: SendPiece) {}

  add(samples: Float32Array): void {
    this.buffer.push(samples);
    this.buffered += samples.length;
    if (this.buffered >= PIECE) this.flush();
  }

  /** Sends what has not been sent yet: nobody is speaking at the moment. */
  flush(isPause = false): void {
    if (this.buffered === 0) return;
    const samples = new Float32Array(this.buffered);
    let at = 0;
    for (const part of this.buffer) {
      samples.set(part, at);
      at += part.length;
    }
    this.buffer = [];
    this.buffered = 0;
    const index = this.pieces.length;
    const sound = pcm16(samples);
    this.pieces.push(
      this.send(this.id, index, sound, isPause)
        .catch(() => this.send(this.id, index, sound, isPause)) // a mobile network loses one now and then
        .then(
          () => true,
          () => false,
        ),
    );
  }

  /** Resolves when everything has arrived, to `null` when it has not. */
  async finish(): Promise<SentClip | null> {
    this.flush();
    const arrived = await Promise.all(this.pieces);
    return arrived.length > 0 && arrived.every(Boolean)
      ? { id: this.id, pieces: arrived.length }
      : null;
  }
}

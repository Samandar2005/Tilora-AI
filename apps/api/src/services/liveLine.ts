import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';

const BEAT_SEC = 2;
/** About a minute of the voice. A client that confirms what has arrived never needs that much. */
const MOST_KEPT_BYTES = 3_000_000;

/**
 * The way to one learner during a call. A phone loses its connection for some seconds all the time,
 * so everything is numbered and kept until the client confirms it. A client that comes back gets
 * what it has missed, and nothing twice.
 */
export class LiveLine {
  /** What the client names when it comes back. */
  readonly id = randomUUID();
  private socket: WebSocket | null = null;
  /** Messages that may not have arrived. */
  private readonly unsure: Array<string | Buffer> = [];
  private unsureBytes = 0;
  /** How many messages before those have arrived, or were given up. */
  private settled = 0;
  /** Pieces of sound that came from the learner. */
  private pieces = 0;
  private quietSec = 0;
  private beatIn = BEAT_SEC;

  constructor(
    /** `false` for clients of an earlier version: for them a lost connection is the end. */
    readonly canComeBack: boolean,
  ) {}

  connect(socket: WebSocket): void {
    this.socket = socket;
    this.quietSec = 0;
  }

  /** Whether the call goes over this connection, and not over a newer one. */
  uses(socket: WebSocket): boolean {
    return this.socket === socket;
  }

  /** The learner is back. Returns how many bytes of the voice they get now. */
  reconnect(socket: WebSocket, got: number): number {
    const old = this.socket;
    this.connect(socket);
    old?.terminate();
    this.confirm(got);
    this.post({ type: 'back', got: this.pieces, from: this.settled });
    for (const item of this.unsure) this.transmit(item);
    return this.unsure.reduce((sum, item) => sum + (typeof item === 'string' ? 0 : item.length), 0);
  }

  /** Something has come from the learner. */
  arrived(isSound: boolean): void {
    this.quietSec = 0;
    if (isSound) this.pieces += 1;
  }

  /** The client has the first `got` messages of the call. */
  confirm(got: number): void {
    while (this.unsure.length > 0 && this.settled < got) this.settle();
  }

  tell(message: object): void {
    this.send(JSON.stringify(message));
  }

  play(pcm: Buffer): void {
    this.send(pcm);
  }

  /** Called once a second. Returns for how many seconds nothing has come from the learner. */
  tick(): number {
    if (!this.canComeBack) return 0;
    const quietSec = this.quietSec;
    this.quietSec += 1;
    this.beatIn -= 1;
    if (this.beatIn === 0) {
      this.beatIn = BEAT_SEC;
      this.post({ type: 'beat', got: this.pieces });
    }
    return quietSec;
  }

  close(): void {
    this.socket?.close(1000);
  }

  private send(item: string | Buffer): void {
    if (this.canComeBack) {
      this.unsure.push(item);
      this.unsureBytes += item.length;
      while (this.unsureBytes > MOST_KEPT_BYTES) this.settle();
    }
    this.transmit(item);
  }

  private settle(): void {
    this.unsureBytes -= this.unsure.shift()!.length;
    this.settled += 1;
  }

  /** Sends something that belongs to this connection only and is not counted. */
  private post(message: object): void {
    this.transmit(JSON.stringify(message));
  }

  private transmit(item: string | Buffer): void {
    const { socket } = this;
    if (socket?.readyState === socket?.OPEN) socket?.send(item);
  }
}

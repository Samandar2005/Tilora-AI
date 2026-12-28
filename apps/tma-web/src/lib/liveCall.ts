import type { AccentTarget, LiveCallEnd, MateSetting, UiLang } from '../types.ts';
import { liveAddress } from './apiClient.ts';
import { openMicrophone, type Microphone } from './audioRecorder.ts';

/** Whether what is left of the live time has no limit; the server has one number for that. */
export const isEndless = (sec: number): boolean => sec >= 999_999;

/** The voice comes at this rate, the microphone goes out at 16 kHz. */
const VOICE_RATE = 24_000;

export function toFloats(pcm: ArrayBuffer): Float32Array<ArrayBuffer> {
  const samples = new Int16Array(pcm, 0, Math.floor(pcm.byteLength / 2));
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) out[i] = samples[i] / 32_768;
  return out;
}

export function toPcm(samples: Float32Array): ArrayBuffer {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    out[i] = Math.round(Math.max(-1, Math.min(1, samples[i])) * 32_767);
  }
  return out.buffer;
}

/** Plays pieces of a voice one after another without gaps, and can fall silent at once. */
export class VoicePlayer {
  private readonly context = new AudioContext({ sampleRate: VOICE_RATE });
  private readonly volume = this.context.createGain();
  private readonly ear = this.context.createAnalyser();
  private readonly heard = new Float32Array(512);
  private readonly playing = new Set<AudioBufferSourceNode>();
  private nextAt = 0;

  constructor() {
    this.ear.fftSize = 512;
    this.volume.connect(this.ear);
    this.ear.connect(this.context.destination);
    void this.context.resume();
  }

  play(pcm: ArrayBuffer): void {
    const samples = toFloats(pcm);
    if (samples.length === 0) return;
    const clip = this.context.createBuffer(1, samples.length, VOICE_RATE);
    clip.copyToChannel(samples, 0);
    const source = this.context.createBufferSource();
    source.buffer = clip;
    source.connect(this.volume);
    const at = Math.max(this.context.currentTime + 0.05, this.nextAt);
    source.start(at);
    this.nextAt = at + clip.duration;
    this.playing.add(source);
    source.onended = () => this.playing.delete(source);
  }

  get isSpeaking(): boolean {
    return this.nextAt > this.context.currentTime;
  }

  /** Loudness of what is being played, 0..1. */
  get level(): number {
    this.ear.getFloatTimeDomainData(this.heard);
    let sum = 0;
    for (const sample of this.heard) sum += sample * sample;
    return Math.min(1, Math.sqrt(sum / this.heard.length) * 5);
  }

  /** Throws away what has not been played yet. */
  fallSilent(): void {
    for (const source of this.playing) {
      source.onended = null;
      source.stop();
    }
    this.playing.clear();
    this.nextAt = 0;
    this.speakUp();
  }

  /** The learner has begun to speak: quieter at once, long before the server is sure of it. */
  lower(): void {
    this.volume.gain.setTargetAtTime(0.18, this.context.currentTime, 0.03);
  }

  speakUp(): void {
    this.volume.gain.setTargetAtTime(1, this.context.currentTime, 0.05);
  }

  /** Whether it can be heard. An iPhone keeps sound off until the screen was touched. */
  async wake(): Promise<boolean> {
    const late = new Promise((resolve) => setTimeout(resolve, 700));
    await Promise.race([this.context.resume().catch(() => undefined), late]);
    return this.context.state === 'running';
  }

  close(): void {
    this.fallSilent();
    void this.context.close();
  }
}

export interface LiveCallEvents {
  /** `null` when there is no limit. */
  onReady: (secondsLeft: number | null) => void;
  onTime: (secondsLeft: number | null) => void;
  /** Pieces of what is said, to be put together by the screen; `isNew` begins another line. */
  onSpoken: (who: 'user' | 'ai', text: string, isNew: boolean) => void;
  /** Whose voice is heard, and how loud: twenty times a second. */
  onLevel: (level: number, partnerSpeaks: boolean) => void;
  /** The connection is lost, or back. Meanwhile the time stands still. */
  onLine: (isUp: boolean) => void;
  onEnd: (end: LiveCallEnd) => void;
}

export interface MateCall extends MateSetting {
  /** A talk to go on with; empty for a new one. */
  threadId: string;
  uiLang: UiLang;
  isPrivate: boolean;
  isOpen: boolean;
}

interface CallStart {
  token: string;
  context?: string;
  scenarioSlug?: string;
  partner?: string;
  /** The Uzbek companion instead, and what the talk is to be. */
  mate?: MateCall;
  targetAccent: AccentTarget;
}

const LOST: LiveCallEnd = {
  reason: 'lost',
  seconds: 0,
  threadId: null,
  turnsCount: 0,
  goalsDone: [],
  isRating: false,
  quota: null,
};

/** 64 ms of sound: short enough to be answered at once. */
const PIECE_SIZE = 1024;
/** Louder than this, somebody speaks into the microphone and not the loudspeaker next to it. */
const SPEAKS_OVER = 0.3;
const SPEAKS_OVER_MS = 120;
const LOWERED_MS = 700;

/** The server says something every two seconds. After so long without a word the line is dead. */
const DEAD_AFTER_MS = 6_000;
/** The server keeps a call for half a minute. */
const GIVE_UP_AFTER_MS = 30_000;
const TRY_FOR_MS = 5_000;
const TRY_AGAIN_MS = 1_000;
/** So much of what the learner says waits for the connection. */
const WAITING_MS = 15_000;
const SLOW_LINE_BYTES = 48_000;
/** When the time is up, the goodbye may still be on its way to the ear. */
const LAST_WORDS_MS = 8_000;

const lengthOf = (piece: ArrayBuffer) => piece.byteLength / 32; // ms of 16-bit sound at 16 kHz

/**
 * A phone call with the AI: the microphone and the voice at the same time, and both may interrupt.
 * A lost connection is opened again; what was said on either side meanwhile is sent then.
 */
export class LiveCall {
  private socket: WebSocket | null = null;
  private readonly player = new VoicePlayer();
  private readonly pulse: ReturnType<typeof setInterval>;
  private micLevel = 0;
  private loudSince: number | null = null;
  private loweredAt: number | null = null;
  private isMuted = false;
  private isReady = false;
  /** The partner has begun to speak, and none of the words have come yet. */
  private isNewAnswer = false;
  private isHangingUp = false;
  private isOver = false;
  private isReleased = false;
  /** How the call ended, while the last words are still being played. */
  private end: LiveCallEnd | null = null;
  private endBy = 0;

  /** What the server calls it. Without one it cannot be taken up again. */
  private callId: string | null = null;
  /** Messages of the call that have arrived. */
  private got = 0;
  private lastNewsAt = performance.now();
  /** Sound that may not have arrived, and how many pieces before it have. */
  private unsure: ArrayBuffer[] = [];
  private unsureMs = 0;
  private settled = 0;
  private lostAt: number | null = null;
  private tryAt = 0;

  private constructor(
    private readonly mic: Microphone,
    private readonly start: CallStart,
    private readonly events: LiveCallEvents,
  ) {
    this.connect();
    mic.onLevel = (level) => {
      this.micLevel = this.isMuted ? 0 : level;
      this.listenForInterruption();
    };
    mic.onSamples = (samples) => this.speak(samples);
    this.pulse = setInterval(() => this.look(), 50);
    window.addEventListener('online', this.tryNow);
  }

  /** Must be called from a tap: browsers open no microphone and play no sound without one. */
  static async start(start: CallStart, events: LiveCallEvents): Promise<LiveCall> {
    return new LiveCall(await openMicrophone(null, PIECE_SIZE), start, events);
  }

  // ---------- the connection ----------

  private connect(): void {
    this.leaveSocket();
    const socket = new WebSocket(liveAddress());
    this.socket = socket;
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => {
      const { token } = this.start;
      this.tell(
        this.callId
          ? { type: 'back', token, call: this.callId, got: this.got }
          : { type: 'start', ...this.start, canComeBack: true },
      );
    };
    socket.onclose = () => this.lose();
    socket.onmessage = ({ data }: MessageEvent<ArrayBuffer | string>) => {
      this.lastNewsAt = performance.now();
      if (typeof data === 'string') this.understand(JSON.parse(data));
      else {
        this.got += 1;
        this.player.play(data);
      }
    };
  }

  /** What an earlier connection still says means nothing any more. */
  private leaveSocket(): void {
    const { socket } = this;
    if (!socket) return;
    socket.onopen = null;
    socket.onclose = null;
    socket.onmessage = null;
    socket.close();
    this.socket = null;
  }

  private get isUp(): boolean {
    return this.lostAt === null && this.socket?.readyState === WebSocket.OPEN;
  }

  private tell(message: object): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  /** The connection is gone, or as good as gone. */
  private lose(): void {
    if (this.isOver || this.end) return;
    if (!this.callId) {
      this.finish(LOST);
      return;
    }
    const now = performance.now();
    if (this.lostAt === null) {
      this.lostAt = now;
      this.tryAt = now;
      this.events.onLine(false);
    } else this.tryAt = now + TRY_AGAIN_MS;
  }

  /** The phone has found a network. */
  private readonly tryNow = (): void => {
    this.tryAt = 0;
  };

  /** The learner's sound, piece by piece. */
  private speak(samples: Float32Array): void {
    if (!this.isReady || this.isHangingUp || this.end) return;
    const { isUp, socket } = this;
    // A slow connection must not build up minutes of old sound
    if (isUp && socket && socket.bufferedAmount >= SLOW_LINE_BYTES) return;
    // Muted means silence and not nothing: only then the partner knows that a sentence is over
    const piece = toPcm(this.isMuted ? new Float32Array(samples.length) : samples);
    if (this.callId) {
      if (this.unsureMs >= WAITING_MS) return;
      this.unsure.push(piece);
      this.unsureMs += lengthOf(piece);
    }
    if (isUp) socket?.send(piece);
  }

  /** The server has the first `got` pieces. */
  private settle(got: number): void {
    while (this.unsure.length > 0 && this.settled < got) {
      this.unsureMs -= lengthOf(this.unsure.shift()!);
      this.settled += 1;
    }
  }

  /** Looks around twenty times a second: who speaks, and whether the line is alive. */
  private look(): void {
    const now = performance.now();
    const { isSpeaking } = this.player;
    this.events.onLevel(isSpeaking ? this.player.level : this.micLevel, isSpeaking);
    if (this.loweredAt !== null && now - this.loweredAt > LOWERED_MS) {
      this.loweredAt = null; // it was only a cough
      this.player.speakUp();
    }
    if (this.end) {
      if (!isSpeaking || now > this.endBy) this.finish(this.end);
    } else if (this.lostAt === null) {
      if (this.callId && now - this.lastNewsAt > DEAD_AFTER_MS) this.lose();
    } else if (now - this.lostAt > GIVE_UP_AFTER_MS) {
      this.finish(LOST);
    } else if (now >= this.tryAt) {
      this.tryAt = now + TRY_FOR_MS;
      this.connect();
    }
  }

  private listenForInterruption(): void {
    if (!this.player.isSpeaking || this.micLevel < SPEAKS_OVER) {
      this.loudSince = null;
      return;
    }
    const now = performance.now();
    this.loudSince ??= now;
    if (now - this.loudSince < SPEAKS_OVER_MS || this.loweredAt !== null) return;
    this.loweredAt = now;
    this.player.lower();
  }

  private understand(message: { type: string } & Record<string, unknown>): void {
    // These three belong to the connection; everything else belongs to the call and is counted
    switch (message.type) {
      case 'beat':
        this.settle(Number(message.got));
        this.tell({ type: 'beat', got: this.got });
        return;
      case 'back':
        this.got = Number(message.from);
        this.settle(Number(message.got));
        this.lostAt = null;
        for (const piece of this.unsure) this.socket?.send(piece);
        if (this.isHangingUp) this.tell({ type: 'stop' });
        this.events.onLine(true);
        return;
      case 'error':
        this.finish(LOST);
        return;
    }
    this.got += 1;
    switch (message.type) {
      case 'ready':
        this.isReady = true;
        this.callId = message.call ? String(message.call) : null;
        this.events.onReady(message.secondsLeft as number | null);
        break;
      case 'time':
        this.events.onTime(message.secondsLeft as number | null);
        break;
      case 'heard':
        this.events.onSpoken('user', String(message.text), false);
        break;
      case 'answer':
        this.isNewAnswer = true;
        break;
      case 'said':
        this.events.onSpoken('ai', String(message.text), this.isNewAnswer);
        this.isNewAnswer = false;
        break;
      case 'interrupted':
        this.loweredAt = null;
        this.player.fallSilent();
        break;
      case 'line':
        this.events.onLine(Boolean(message.isUp));
        break;
      case 'end': {
        const end = message as unknown as LiveCallEnd;
        const isTimeUp = end.reason === 'limit' || end.reason === 'long';
        if (!isTimeUp || !this.player.isSpeaking) {
          this.finish(end);
          break;
        }
        this.end = end;
        this.endBy = performance.now() + LAST_WORDS_MS;
        break;
      }
    }
  }

  mute(isMuted: boolean): void {
    this.isMuted = isMuted;
  }

  /** Asks the server to end the talk; `onEnd` follows when it is saved. */
  hangUp(): void {
    this.player.fallSilent();
    this.isHangingUp = true;
    if (this.isUp) this.tell({ type: 'stop' });
    else this.finish(LOST);
  }

  /** Leaves without waiting for anything. The server saves the talk all the same. */
  drop(): void {
    this.tell({ type: 'stop' });
    this.isOver = true;
    this.release();
  }

  private finish(end: LiveCallEnd): void {
    if (this.isOver) return;
    this.isOver = true;
    this.release();
    this.events.onEnd(end);
  }

  private release(): void {
    if (this.isReleased) return;
    this.isReleased = true;
    clearInterval(this.pulse);
    window.removeEventListener('online', this.tryNow);
    this.mic.onLevel = null;
    this.mic.onSamples = null;
    void this.mic.close();
    this.player.close();
    this.leaveSocket();
  }
}

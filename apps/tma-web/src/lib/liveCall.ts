import type { AccentTarget, LiveCallEnd } from '../types.ts';
import { liveAddress } from './apiClient.ts';
import { openMicrophone, type Microphone } from './audioRecorder.ts';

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

  close(): void {
    this.fallSilent();
    void this.context.close();
  }
}

export interface LiveCallEvents {
  onReady: (secondsLeft: number) => void;
  onTime: (secondsLeft: number) => void;
  /** Pieces of what is said, to be put together by the screen. */
  onSpoken: (who: 'user' | 'ai', text: string) => void;
  /** Whose voice is heard, and how loud: twenty times a second. */
  onLevel: (level: number, partnerSpeaks: boolean) => void;
  onEnd: (end: LiveCallEnd) => void;
}

const LOST: LiveCallEnd = {
  reason: 'lost',
  seconds: 0,
  threadId: null,
  turnsCount: 0,
  goalsDone: [],
  quota: null,
};
/** Louder than this, somebody speaks into the microphone and not the loudspeaker next to it. */
const SPEAKS_OVER = 0.3;
const LOWERED_MS = 700;

/** A phone call with the AI: the microphone and the voice at the same time, and both may interrupt. */
export class LiveCall {
  private readonly socket: WebSocket;
  private readonly player = new VoicePlayer();
  private readonly pulse: ReturnType<typeof setInterval>;
  private micLevel = 0;
  private loudFor = 0;
  private loweredAt: number | null = null;
  private isMuted = false;
  private isOver = false;
  private isReleased = false;

  private constructor(
    private readonly mic: Microphone,
    start: {
      token: string;
      context?: string;
      scenarioSlug?: string;
      partner?: string;
      targetAccent: AccentTarget;
    },
    private readonly events: LiveCallEvents,
  ) {
    this.socket = new WebSocket(liveAddress());
    this.socket.binaryType = 'arraybuffer';
    this.socket.onopen = () => this.socket.send(JSON.stringify({ type: 'start', ...start }));
    this.socket.onclose = () => this.finish(LOST);
    this.socket.onmessage = ({ data }: MessageEvent<ArrayBuffer | string>) => {
      if (typeof data === 'string') this.understand(JSON.parse(data));
      else this.player.play(data);
    };
    mic.onLevel = (level) => {
      this.micLevel = this.isMuted ? 0 : level;
      this.listenForInterruption();
    };
    mic.onSamples = (samples) => {
      // A slow connection must not build up minutes of old sound
      if (this.isMuted || this.socket.readyState !== WebSocket.OPEN) return;
      if (this.socket.bufferedAmount < 48_000) this.socket.send(toPcm(samples));
    };
    this.pulse = setInterval(() => {
      const { isSpeaking } = this.player;
      events.onLevel(isSpeaking ? this.player.level : this.micLevel, isSpeaking);
      if (this.loweredAt !== null && performance.now() - this.loweredAt > LOWERED_MS) {
        this.loweredAt = null; // it was only a cough
        this.player.speakUp();
      }
    }, 50);
  }

  /** Must be called from a tap: browsers open no microphone and play no sound without one. */
  static async start(
    start: {
      token: string;
      context?: string;
      scenarioSlug?: string;
      partner?: string;
      targetAccent: AccentTarget;
    },
    events: LiveCallEvents,
  ): Promise<LiveCall> {
    return new LiveCall(await openMicrophone(), start, events);
  }

  private listenForInterruption(): void {
    if (!this.player.isSpeaking || this.micLevel < SPEAKS_OVER) {
      this.loudFor = 0;
      return;
    }
    this.loudFor += 1;
    if (this.loudFor < 2 || this.loweredAt !== null) return;
    this.loweredAt = performance.now();
    this.player.lower();
  }

  private understand(message: { type: string } & Record<string, unknown>): void {
    switch (message.type) {
      case 'ready':
        this.events.onReady(Number(message.secondsLeft));
        break;
      case 'time':
        this.events.onTime(Number(message.secondsLeft));
        break;
      case 'heard':
        this.events.onSpoken('user', String(message.text));
        break;
      case 'said':
        this.events.onSpoken('ai', String(message.text));
        break;
      case 'interrupted':
        this.loweredAt = null;
        this.player.fallSilent();
        break;
      case 'end':
        this.finish(message as unknown as LiveCallEnd);
        break;
      case 'error':
        this.finish(LOST);
        break;
    }
  }

  mute(isMuted: boolean): void {
    this.isMuted = isMuted;
  }

  /** Asks the server to end the talk; `onEnd` follows when it is saved. */
  hangUp(): void {
    this.player.fallSilent();
    this.mute(true);
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send('{"type":"stop"}');
    else this.finish(LOST);
  }

  /** Leaves without waiting for anything. The server saves the talk all the same. */
  drop(): void {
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
    this.mic.onLevel = null;
    this.mic.onSamples = null;
    void this.mic.close();
    this.player.close();
    this.socket.close();
  }
}

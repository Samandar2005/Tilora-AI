import type { ClipUpload, SpokenClip } from './clipUpload.ts';
import { loudness, UtteranceFinder } from './utterance.ts';

/**
 * Encodes Float32 PCM chunks into a standard 16-bit mono WAV Blob directly in RAM.
 */
export function encodePcmWavBytes(floatChunks: Float32Array[], sampleRate = 16_000): Uint8Array {
  const totalSamples = floatChunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const buffer = new ArrayBuffer(44 + totalSamples * 2);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + totalSamples * 2, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM header length
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, totalSamples * 2, true);

  let offset = 44;
  for (const chunk of floatChunks) {
    for (let i = 0; i < chunk.length; i += 1) {
      const sample = Math.max(-1, Math.min(1, chunk[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Uint8Array(buffer);
}

export interface ActiveMicSession {
  stop: () => Promise<SpokenClip & { durationSec: number }>;
}

const SPEECH_RATE = 16_000;

/**
 * The microphone at the rate speech is sent in. Browsers that cannot open it like that (Firefox
 * refuses to connect a microphone of another rate) get their own rate, see `toSpeechRate`.
 */
function connectMicrophone(stream: MediaStream): {
  audioCtx: AudioContext;
  source: MediaStreamAudioSourceNode;
} {
  try {
    const audioCtx = new AudioContext({ sampleRate: SPEECH_RATE });
    try {
      return { audioCtx, source: audioCtx.createMediaStreamSource(stream) };
    } catch (err) {
      void audioCtx.close();
      throw err;
    }
  } catch {
    const audioCtx = new AudioContext();
    return { audioCtx, source: audioCtx.createMediaStreamSource(stream) };
  }
}

/** Averages samples down to 16 kHz: a minute at 48 kHz would be three times as long to send. */
export function toSpeechRate(samples: Float32Array, rate: number): Float32Array {
  if (rate <= SPEECH_RATE) return new Float32Array(samples);
  const step = rate / SPEECH_RATE;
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

/** An open microphone. It is asked for once and can then record any number of clips. */
export interface Microphone {
  /** Samples per second of the clips. */
  readonly rate: number;
  /** Loudness from 0 to 1, about eight times a second, also between clips. */
  onLevel: ((level: number) => void) | null;
  /** Every piece of sound as it comes, at 16 kHz, whether a clip is being recorded or not. */
  onSamples: ((samples: Float32Array) => void) | null;
  start: () => void;
  /** The clip since `start`, or `null` when nothing was recorded. */
  stop: () => Blob | null;
  close: () => Promise<void>;
}

export async function openMicrophone(
  onLevel: ((level: number) => void) | null = null,
  /** Samples at a time. Fewer of them reach the other end of a call sooner. */
  pieceSize = 2048,
): Promise<Microphone> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });
  const { audioCtx, source } = connectMicrophone(stream);
  const rate = Math.min(SPEECH_RATE, audioCtx.sampleRate);
  const processor = audioCtx.createScriptProcessor(pieceSize, 1, 1);
  let chunks: Float32Array[] | null = null;
  let closed = false;

  const mic: Microphone = {
    rate,
    onLevel,
    onSamples: null,
    start: () => {
      chunks = [];
    },
    stop: () => {
      const recorded = chunks;
      chunks = null;
      if (!recorded || recorded.length === 0) return null;
      const wav = encodePcmWavBytes(recorded, rate);
      return new Blob([wav.buffer as ArrayBuffer], { type: 'audio/wav' });
    },
    close: async () => {
      if (closed) return;
      closed = true;
      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      await audioCtx.close();
    },
  };
  processor.onaudioprocess = (event) => {
    const channel = event.inputBuffer.getChannelData(0);
    if (chunks || mic.onSamples) {
      const samples = toSpeechRate(channel, audioCtx.sampleRate);
      chunks?.push(samples);
      mic.onSamples?.(samples);
    }
    mic.onLevel?.(Math.min(1, loudness(channel) * 5));
  };
  source.connect(processor);
  processor.connect(audioCtx.destination);
  return mic;
}

/** Records one clip and closes the microphone after it. With an `upload` it is sent meanwhile. */
export async function startMicRecording(
  onLevel?: (level: number) => void,
  upload?: ClipUpload,
): Promise<ActiveMicSession> {
  const mic = await openMicrophone(onLevel);
  const startedAt = performance.now();
  const sending = mic.rate === SPEECH_RATE ? upload : undefined;
  if (sending) mic.onSamples = (samples) => sending.add(samples);
  mic.start();
  return {
    stop: async () => {
      const blob = mic.stop() ?? new Blob([], { type: 'audio/wav' });
      mic.onSamples = null;
      const sent = sending?.finish();
      await mic.close();
      const durationSec = Math.max(1, Math.round((performance.now() - startedAt) / 1000));
      return { blob, sent, durationSec };
    },
  };
}

export interface HandsFreeVadController {
  pause: () => void;
  resume: () => void;
  /** Sends what was said so far without waiting for a pause. */
  flushNow: () => boolean;
  stop: () => Promise<void>;
}

/**
 * Listens to a conversation: finds out by itself when the learner starts and has finished speaking.
 * What they say is already on its way while they say it, when `newUpload` is given.
 */
export async function startHandsFreeVadCapture(params: {
  onLevel?: (level: number) => void;
  onSpeechStateChange?: (speaking: boolean) => void;
  onUtteranceReady: (clip: SpokenClip, durationSec: number) => void;
  /** How long a pause may be before the utterance counts as finished. */
  pauseMs: number;
  newUpload?: () => ClipUpload;
}): Promise<HandsFreeVadController> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  const { audioCtx, source } = connectMicrophone(stream);
  const rate = Math.min(SPEECH_RATE, audioCtx.sampleRate);
  const processor = audioCtx.createScriptProcessor(
    audioCtx.sampleRate > 32_000 ? 2048 : 1024,
    1,
    1,
  );

  let paused = false;
  let upload: ClipUpload | undefined;
  const finder = new UtteranceFinder(params.pauseMs, {
    onStart: () => {
      if (rate === SPEECH_RATE) upload = params.newUpload?.();
      params.onSpeechStateChange?.(true);
    },
    onSound: (samples) => upload?.add(samples),
    onPause: () => upload?.flush(true),
    onEnd: (sound) => {
      const sent = upload?.finish();
      upload = undefined;
      params.onSpeechStateChange?.(false);
      const samples = sound.reduce((sum, part) => sum + part.length, 0);
      const wav = encodePcmWavBytes(sound, rate);
      const blob = new Blob([wav.buffer as ArrayBuffer], { type: 'audio/wav' });
      params.onUtteranceReady({ blob, sent }, Math.max(1, Math.round(samples / rate)));
    },
  });
  const forget = () => {
    finder.reset();
    upload = undefined;
  };

  processor.onaudioprocess = (event) => {
    if (paused) return;
    const channel = event.inputBuffer.getChannelData(0);
    params.onLevel?.(Math.min(1, loudness(channel) * 5));
    finder.add(toSpeechRate(channel, audioCtx.sampleRate));
  };
  source.connect(processor);
  processor.connect(audioCtx.destination);

  return {
    pause: () => {
      paused = true;
      forget();
      params.onSpeechStateChange?.(false);
    },
    resume: () => {
      forget();
      paused = false;
    },
    flushNow: () => finder.finish(),
    stop: async () => {
      paused = true;
      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      await audioCtx.close();
    },
  };
}

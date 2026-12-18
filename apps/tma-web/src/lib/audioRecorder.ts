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
  stop: () => Promise<{ blob: Blob; durationSec: number }>;
}

function createCompatibleAudioContext(): AudioContext {
  try {
    return new AudioContext({ sampleRate: 16_000 });
  } catch {
    return new AudioContext();
  }
}

function computeRms(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    sum += samples[i] * samples[i];
  }
  return Math.sqrt(sum / Math.max(1, samples.length));
}

/**
 * Starts capturing 16kHz mono PCM audio from the user's microphone inside Telegram WebView / Browser.
 */
export async function startMicRecording(
  onLevel?: (level: number) => void,
): Promise<ActiveMicSession> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });

  const audioCtx = createCompatibleAudioContext();
  const source = audioCtx.createMediaStreamSource(stream);
  const processor = audioCtx.createScriptProcessor(2048, 1, 1);
  const chunks: Float32Array[] = [];
  const startedAt = performance.now();

  processor.onaudioprocess = (event) => {
    const channel = event.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(channel));
    if (onLevel) {
      onLevel(Math.min(1, computeRms(channel) * 5));
    }
  };

  source.connect(processor);
  processor.connect(audioCtx.destination);

  return {
    stop: async () => {
      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      const wavBytes = encodePcmWavBytes(chunks, audioCtx.sampleRate);
      await audioCtx.close();
      const durationSec = Math.max(1, Math.round((performance.now() - startedAt) / 1000));
      return {
        blob: new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' }),
        durationSec,
      };
    },
  };
}

export interface HandsFreeVadController {
  pause: () => void;
  resume: () => void;
  flushNow: () => boolean;
  stop: () => Promise<void>;
}

/**
 * Hands-Free Continuous VAD Recorder for Variant B Real-Time Voice Coach.
 * Automatically detects speech start & trailing silence (~1.1s), emitting clean WAV utterances.
 */
export async function startHandsFreeVadCapture(params: {
  onLevel?: (level: number) => void;
  onSpeechStateChange?: (speaking: boolean) => void;
  onUtteranceReady: (wavBlob: Blob, durationSec: number) => void;
  rmsThreshold?: number;
  silenceTimeoutMs?: number;
  minSpeechMs?: number;
}): Promise<HandsFreeVadController> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const audioCtx = createCompatibleAudioContext();
  const source = audioCtx.createMediaStreamSource(stream);
  const processor = audioCtx.createScriptProcessor(2048, 1, 1);

  const threshold = params.rmsThreshold ?? 0.022;
  const silenceLimit = params.silenceTimeoutMs ?? 700;
  const minSpeech = params.minSpeechMs ?? 350;

  let paused = false;
  let speaking = false;
  let speechStartMs = 0;
  let lastVoiceMs = 0;
  let chunks: Float32Array[] = [];

  const emitBuffer = () => {
    if (chunks.length === 0) return;
    const durMs = performance.now() - speechStartMs;
    const captured = chunks;
    chunks = [];
    speaking = false;
    params.onSpeechStateChange?.(false);

    if (durMs >= minSpeech) {
      const wav = encodePcmWavBytes(captured, audioCtx.sampleRate);
      params.onUtteranceReady(
        new Blob([wav.buffer as ArrayBuffer], { type: 'audio/wav' }),
        Math.max(1, Math.round(durMs / 1000)),
      );
    }
  };

  processor.onaudioprocess = (event) => {
    if (paused) return;
    const channel = event.inputBuffer.getChannelData(0);
    const rms = computeRms(channel);
    params.onLevel?.(Math.min(1, rms * 5));

    const now = performance.now();
    if (rms >= threshold) {
      if (!speaking) {
        speaking = true;
        speechStartMs = now;
        params.onSpeechStateChange?.(true);
      }
      lastVoiceMs = now;
      chunks.push(new Float32Array(channel));
    } else if (speaking) {
      chunks.push(new Float32Array(channel));
      if (now - lastVoiceMs >= silenceLimit) {
        emitBuffer();
      }
    }
  };

  source.connect(processor);
  processor.connect(audioCtx.destination);

  return {
    pause: () => {
      paused = true;
      speaking = false;
      chunks = [];
      params.onSpeechStateChange?.(false);
    },
    resume: () => {
      chunks = [];
      speaking = false;
      paused = false;
    },
    flushNow: () => {
      if (chunks.length > 0) {
        speechStartMs = Math.min(speechStartMs || performance.now(), performance.now() - minSpeech);
        emitBuffer();
        return true;
      }
      return false;
    },
    stop: async () => {
      paused = true;
      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      await audioCtx.close();
    },
  };
}

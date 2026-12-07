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

  const audioCtx = new AudioContext({ sampleRate: 16_000 });
  const source = audioCtx.createMediaStreamSource(stream);
  const processor = audioCtx.createScriptProcessor(2048, 1, 1);
  const chunks: Float32Array[] = [];
  const startedAt = performance.now();

  processor.onaudioprocess = (event) => {
    const channel = event.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(channel));
    if (onLevel) {
      let peak = 0;
      for (let i = 0; i < channel.length; i += 4) {
        const abs = Math.abs(channel[i]);
        if (abs > peak) peak = abs;
      }
      onLevel(Math.min(1, peak * 3.5));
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

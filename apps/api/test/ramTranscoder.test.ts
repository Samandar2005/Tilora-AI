import { describe, expect, it } from 'vitest';
import {
  detectAudioContainer,
  parseWavHeader,
  transcodeToWavInRam,
} from '../src/audio/ramTranscoder.js';

function createPcmWavBuffer(sampleRate = 16_000, channels = 1, durationSamples = 1600): Buffer {
  const dataSize = durationSamples * channels * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * 2, 28);
  buf.writeUInt16LE(channels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

describe('RAM-Only Audio Transcoder', () => {
  it('detects WAV, WebM, OGG, MP4, and MP3 formats via magic bytes', () => {
    expect(detectAudioContainer(createPcmWavBuffer())).toBe('wav');
    expect(detectAudioContainer(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f]))).toBe('webm');
    expect(detectAudioContainer(Buffer.from('OggS\x00\x02'))).toBe('ogg');
    expect(detectAudioContainer(Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]))).toBe(
      'mp4',
    );
    expect(detectAudioContainer(Buffer.from('ID3\x04\x00'))).toBe('mp3');
  });

  it('bypasses ffmpeg cleanly for already-valid 16kHz mono PCM WAV', async () => {
    const wav = createPcmWavBuffer(16_000, 1, 16_000); // 1.0 sec
    const meta = parseWavHeader(wav);
    expect(meta).not.toBeNull();
    expect(meta?.isAzureReady).toBe(true);
    expect(meta?.durationSec).toBeCloseTo(1.0, 2);

    let pipeCalled = false;
    const res = await transcodeToWavInRam(wav, 'audio/wav', {
      runFfmpegPipe: async () => {
        pipeCalled = true;
        return wav;
      },
    });

    expect(pipeCalled).toBe(false);
    expect(res.transcoded).toBe(false);
    expect(res.wavBuffer).toBe(wav);
  });

  it('transcodes WebM/Opus in RAM and wipes source buffer when requested', async () => {
    const fakeWebm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x42, 0x86, 0x81, 0x01]);
    const expectedWav = createPcmWavBuffer(16_000, 1, 8000);

    const res = await transcodeToWavInRam(fakeWebm, 'audio/webm;codecs=opus', {
      wipeInputOnSuccess: true,
      runFfmpegPipe: async (input) => {
        expect(input[0]).toBe(0x1a);
        return expectedWav;
      },
    });

    expect(res.transcoded).toBe(true);
    expect(res.sourceContainer).toBe('webm');
    expect(res.durationSec).toBeCloseTo(0.5, 2);
    expect(fakeWebm.every((byte) => byte === 0)).toBe(true);
  });
});

import { spawn } from 'node:child_process';

export type DetectedAudioContainer = 'wav' | 'webm' | 'ogg' | 'mp4' | 'mp3' | 'unknown';

export interface WavMetadata {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataBytes: number;
  durationSec: number;
  isAzureReady: boolean;
}

export interface RamTranscodeResult {
  wavBuffer: Buffer;
  transcoded: boolean;
  sourceContainer: DetectedAudioContainer;
  durationSec: number;
  latencyMs: number;
}

/**
 * Detects audio container format from binary magic headers rather than trusting
 * client-supplied Content-Type headers.
 */
export function detectAudioContainer(
  buf: Buffer,
  declaredMime?: string,
): DetectedAudioContainer {
  if (buf.byteLength >= 12) {
    const riff = buf.subarray(0, 4).toString('ascii');
    const wave = buf.subarray(8, 12).toString('ascii');
    if (riff === 'RIFF' && wave === 'WAVE') return 'wav';
  }
  if (buf.byteLength >= 4) {
    // EBML header used by WebM/Matroska
    if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
      return 'webm';
    }
    if (buf.subarray(0, 4).toString('ascii') === 'OggS') return 'ogg';
    if (buf.subarray(0, 3).toString('ascii') === 'ID3') return 'mp3';
    if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return 'mp3';
  }
  if (buf.byteLength >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'mp4';
  }

  const lower = (declaredMime ?? '').toLowerCase();
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'mp4';
  if (lower.includes('mp3') || lower.includes('mpeg')) return 'mp3';
  return 'unknown';
}

/**
 * Parses standard RIFF/PCM WAV headers in RAM to inspect sample rate, channels,
 * bit depth, and audio duration without external tools.
 */
export function parseWavHeader(buf: Buffer): WavMetadata | null {
  if (buf.byteLength < 44) return null;
  if (
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WAVE'
  ) {
    return null;
  }

  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let audioFormat = 0;
  let dataBytes = 0;

  while (offset + 8 <= buf.byteLength) {
    const chunkId = buf.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buf.readUInt32LE(offset + 4);
    const bodyOffset = offset + 8;

    if (chunkId === 'fmt ' && bodyOffset + 16 <= buf.byteLength) {
      audioFormat = buf.readUInt16LE(bodyOffset);
      channels = buf.readUInt16LE(bodyOffset + 2);
      sampleRate = buf.readUInt32LE(bodyOffset + 4);
      bitsPerSample = buf.readUInt16LE(bodyOffset + 14);
    } else if (chunkId === 'data') {
      dataBytes = Math.min(chunkSize, Math.max(0, buf.byteLength - bodyOffset));
    }

    // Chunks are word-aligned (padded to even byte boundary)
    offset = bodyOffset + chunkSize + (chunkSize % 2);
  }

  if (sampleRate <= 0 || channels <= 0 || bitsPerSample <= 0) {
    return null;
  }

  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const durationSec = byteRate > 0 ? dataBytes / byteRate : 0;
  const isAzureReady =
    audioFormat === 1 && sampleRate === 16_000 && channels === 1 && bitsPerSample === 16;

  return {
    sampleRate,
    channels,
    bitsPerSample,
    dataBytes,
    durationSec,
    isAzureReady,
  };
}

export interface RamTranscodeOptions {
  ffmpegBinary?: string;
  timeoutMs?: number;
  /** Zero out input buffer in RAM after transcoding completes */
  wipeInputOnSuccess?: boolean;
  /** Optional runner injection for unit tests */
  runFfmpegPipe?: (input: Buffer, timeoutMs: number) => Promise<Buffer>;
}

async function execFfmpegPipe(
  input: Buffer,
  ffmpegBinary: string,
  timeoutMs: number,
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const proc = spawn(
      ffmpegBinary,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        'pipe:0',
        '-ar',
        '16000',
        '-ac',
        '1',
        '-c:a',
        'pcm_s16le',
        '-f',
        'wav',
        'pipe:1',
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );

    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        proc.kill('SIGKILL');
        reject(new Error(`ffmpeg RAM pipe timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);

    proc.stdout.on('data', (chunk: Buffer) => outChunks.push(chunk));
    proc.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));

    proc.on('error', (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    proc.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      if (code === 0 && outChunks.length > 0) {
        resolve(Buffer.concat(outChunks));
      } else {
        const stderr = Buffer.concat(errChunks).toString('utf8').trim();
        reject(new Error(`ffmpeg exited with code ${code}: ${stderr || 'no output'}`));
      }
    });

    proc.stdin.on('error', () => {
      // Handled by process close/error events
    });
    proc.stdin.end(input);
  });
}

/**
 * Converts WebM/Opus, OGG/Opus, MP4/AAC, or non-16kHz WAV audio into
 * Azure-ready 16kHz 16-bit mono PCM WAV strictly inside RAM pipes (`0 MB` disk).
 */
export async function transcodeToWavInRam(
  inputBuffer: Buffer,
  declaredMime = 'audio/webm',
  options: RamTranscodeOptions = {},
): Promise<RamTranscodeResult> {
  const start = performance.now();
  const container = detectAudioContainer(inputBuffer, declaredMime);

  if (container === 'wav') {
    const meta = parseWavHeader(inputBuffer);
    if (meta?.isAzureReady) {
      return {
        wavBuffer: inputBuffer,
        transcoded: false,
        sourceContainer: 'wav',
        durationSec: meta.durationSec,
        latencyMs: Math.round(performance.now() - start),
      };
    }
  }

  const timeoutMs = options.timeoutMs ?? 5000;
  const wavBuffer = options.runFfmpegPipe
    ? await options.runFfmpegPipe(inputBuffer, timeoutMs)
    : await execFfmpegPipe(inputBuffer, options.ffmpegBinary ?? 'ffmpeg', timeoutMs);

  if (options.wipeInputOnSuccess) {
    inputBuffer.fill(0);
  }

  const meta = parseWavHeader(wavBuffer);
  return {
    wavBuffer,
    transcoded: true,
    sourceContainer: container,
    durationSec: meta?.durationSec ?? 0,
    latencyMs: Math.round(performance.now() - start),
  };
}

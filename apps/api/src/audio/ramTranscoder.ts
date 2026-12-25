import { spawn } from 'node:child_process';

export type DetectedAudioContainer = 'wav' | 'webm' | 'ogg' | 'mp4' | 'mp3' | 'unknown';

export interface WavMetadata {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataBytes: number;
  durationSec: number;
  isPcm: boolean;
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
export function detectAudioContainer(buf: Buffer, declaredMime?: string): DetectedAudioContainer {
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
  const isPcm = audioFormat === 1 || audioFormat === 3 || audioFormat === 0xfffe;
  const isAzureReady =
    audioFormat === 1 && sampleRate === 16_000 && channels === 1 && bitsPerSample === 16;

  return {
    sampleRate,
    channels,
    bitsPerSample,
    dataBytes,
    durationSec,
    isPcm,
    isAzureReady,
  };
}

const SILENCE_WINDOW_SAMPLES = 1_600; // 0.1 s at 16 kHz
/** About a quarter of the level at which the apps' hands-free microphone notices speech. */
const SILENCE_RMS = 0.005 * 32_768;

/**
 * Whether a 16-bit WAV clip never gets louder than a quiet room, e.g. from a muted microphone.
 * Other formats are never called silent: they would have to be decoded first.
 */
export function isSilentWav(buf: Buffer): boolean {
  const meta = parseWavHeader(buf);
  if (!meta?.isPcm || meta.bitsPerSample !== 16 || meta.dataBytes < 2) return false;
  const end = buf.byteLength - (buf.byteLength % 2);
  for (let from = buf.byteLength - meta.dataBytes; from + 2 <= end;) {
    const to = Math.min(end, from + SILENCE_WINDOW_SAMPLES * 2);
    let energy = 0;
    const samples = Math.floor((to - from) / 2);
    for (let i = 0; i < samples; i += 1) energy += buf.readInt16LE(from + i * 2) ** 2;
    if (Math.sqrt(energy / samples) >= SILENCE_RMS) return false;
    from = to;
  }
  return true;
}

export interface RamTranscodeOptions {
  ffmpegBinary?: string;
  timeoutMs?: number;
  /** Zero out input buffer in RAM after transcoding completes */
  wipeInputOnSuccess?: boolean;
  /** Optional runner injection for unit tests */
  runFfmpegPipe?: (input: Buffer, timeoutMs: number) => Promise<Buffer>;
}

const TO_WAV = ['-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', '-f', 'wav'];
const TO_OGG = ['-ar', '48000', '-ac', '1', '-c:a', 'libopus', '-b:a', '32k', '-f', 'ogg'];

async function execFfmpegPipe(
  input: Buffer,
  ffmpegBinary: string,
  timeoutMs: number,
  format: string[] = TO_WAV,
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const proc = spawn(
      ffmpegBinary,
      ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', ...format, 'pipe:1'],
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

/** Any clip as OGG/Opus, the only format Telegram shows as a voice message. In RAM as well. */
export const transcodeToOggInRam = (input: Buffer, timeoutMs = 8000): Promise<Buffer> =>
  execFfmpegPipe(input, 'ffmpeg', timeoutMs, TO_OGG);

/** Longest audio accepted in one request. */
export const MAX_AUDIO_TURN_SEC = 180;

const MAX_PCM_BYTES_PER_SEC = 48_000 * 2 * 4; // 48 kHz stereo float
const COMPRESSED_BYTES_PER_SEC = 16_000; // 128 kbps, used only when ffmpeg cannot decode the clip

/**
 * Decodes a compressed clip and counts its seconds without keeping the PCM in memory.
 * Stops as soon as the clip is known to be longer than `MAX_AUDIO_TURN_SEC`.
 */
async function decodeSecondsWithFfmpeg(input: Buffer, timeoutMs = 5000): Promise<number> {
  const bytesPerSec = 8000 * 2;
  return new Promise<number>((resolve, reject) => {
    const proc = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        'pipe:0',
        '-ac',
        '1',
        '-ar',
        '8000',
        '-f',
        's16le',
        'pipe:1',
      ],
      { stdio: ['pipe', 'pipe', 'ignore'] },
    );
    let bytes = 0;
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error('ffmpeg duration check timed out'));
    }, timeoutMs);

    proc.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.byteLength;
      if (bytes > (MAX_AUDIO_TURN_SEC + 1) * bytesPerSec) {
        proc.kill('SIGKILL');
        resolve(bytes / bytesPerSec);
      }
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && bytes > 0) resolve(bytes / bytesPerSec);
      else reject(new Error(`ffmpeg could not decode the clip (exit ${code})`));
    });
    proc.stdin.on('error', () => {
      // Reported through the process 'error' and 'close' events
    });
    proc.stdin.end(input);
  });
}

/**
 * Length of an uploaded clip in whole seconds, measured from the audio itself. The client's own
 * `claimedSec` can only raise the result, and only when the audio cannot be measured.
 */
export async function measureAudioSeconds(
  audio: Buffer,
  declaredMime: string,
  claimedSec = 0,
  decodeSeconds: (input: Buffer) => Promise<number> = decodeSecondsWithFfmpeg,
): Promise<number> {
  const container = detectAudioContainer(audio, declaredMime);
  if (container === 'wav') {
    const meta = parseWavHeader(audio);
    if (meta?.isPcm) {
      // Use the real payload size: the header's own data length is client-controlled.
      const byteRate = Math.min(
        MAX_PCM_BYTES_PER_SEC,
        meta.sampleRate * meta.channels * (meta.bitsPerSample / 8),
      );
      return Math.max(1, Math.ceil((audio.byteLength - 44) / byteRate));
    }
  }

  const measured = await decodeSeconds(audio).catch(() => null);
  const seconds = measured ?? Math.max(claimedSec, audio.byteLength / COMPRESSED_BYTES_PER_SEC);
  return Math.max(1, Math.ceil(seconds));
}

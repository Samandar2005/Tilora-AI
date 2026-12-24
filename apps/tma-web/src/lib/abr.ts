import type { SilkSignal } from './silk.ts';

/**
 * "Abr" is the ikat silk pattern woven in Uzbekistan: warp threads dyed in blurred, mirrored
 * diamonds. Here every thread is one slice of the learner's voice, so speech draws the cloth.
 */
export type WaveMode = 'idle' | 'live' | 'busy' | 'play';

export const ABR = {
  ground: '#1E32B4',
  thread: 'rgba(255, 255, 255, 0.07)',
  edge: 'rgba(143, 160, 255, 0.5)',
  bands: ['#FFFFFF', '#FFB51F', '#E0224E', '#121B66'],
} as const;

const BAND_WIDTH = [1.08, 0.74, 0.46, 0.2];
const PERIOD = 24;

/** Stable pseudo-random value in [-1, 1]: the uneven dye edge of a real thread. */
function feather(i: number, k: number): number {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
}

/** How far the pattern opens on the thread `d` steps away from the centre, 0..1. */
export function threadOpening(
  mode: WaveMode,
  d: number,
  timeMs: number,
  levels: ArrayLike<number>,
): number {
  if (mode === 'live') {
    const recent = levels[Math.min(levels.length - 1, Math.floor(d * 0.6))] ?? 0;
    return 0.16 + 0.84 * Math.min(1, recent * 1.25);
  }
  if (mode === 'busy') return 0.38 + 0.24 * Math.sin(timeMs / 190 - d * 0.34);
  if (mode === 'play') {
    return (
      0.3 + 0.55 * Math.abs(Math.sin(timeMs / 130 + d * 0.5) * Math.sin(timeMs / 330 + d * 0.13))
    );
  }
  return 0.66 + 0.06 * Math.sin(timeMs / 1500 + d * 0.11);
}

export function drawAbr(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: { mode: WaveMode; timeMs: number; levels: ArrayLike<number>; pitch?: number },
): void {
  const pitch = options.pitch ?? 5;
  const threadWidth = pitch * 0.64;
  const count = Math.ceil(width / pitch) + 1;
  const middle = height / 2;
  const scale = pitch / 5;

  ctx.fillStyle = ABR.ground;
  ctx.fillRect(0, 0, width, height);

  for (let i = 0; i < count; i += 1) {
    const x = width / 2 + (i - count / 2) * pitch;
    const d = Math.abs(i - count / 2);
    const phase = (d % PERIOD) / PERIOD;
    const diamond = 1 - Math.abs(phase * 2 - 1);
    const facing = 1 - diamond; // half-diamonds that grow in from both edges between the big ones
    const reach = middle * 0.92 * threadOpening(options.mode, d, options.timeMs, options.levels);

    ctx.fillStyle = ABR.thread;
    ctx.fillRect(x, 0, threadWidth, height);

    const edge = Math.max(0, facing * height * 0.2 + feather(i, 9) * 4 * scale);
    ctx.fillStyle = ABR.edge;
    ctx.fillRect(x, 0, threadWidth, edge);
    ctx.fillRect(x, height - edge, threadWidth, edge);

    for (let k = 0; k < ABR.bands.length; k += 1) {
      const half = facing * BAND_WIDTH[k] * reach + feather(i, k) * 3.2 * scale - k * 2.4 * scale;
      if (half <= 0) continue;
      ctx.fillStyle = ABR.bands[k];
      ctx.fillRect(x, middle - half, threadWidth, half * 2);
    }
  }
}

const HISTORY = 160;

/** The flat version of the silk, for devices without WebGL. Returns a function that removes it. */
export function hangFlat(host: HTMLElement, signal: SilkSignal, still: boolean): () => void {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => undefined;
  host.append(canvas);

  const levels = new Float32Array(HISTORY);
  let frame = 0;
  let smooth = 0;
  let previous = 0;

  const paint = (timeMs: number) => {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const { clientWidth: w, clientHeight: h } = host;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawAbr(ctx, w, h, { mode: still ? 'idle' : signal.mode, timeMs, levels });
  };
  const tick = (timeMs: number) => {
    frame = requestAnimationFrame(tick);
    if (timeMs - previous < 30) return; // these are the slower devices: half the frames will do
    previous = timeMs;
    smooth += (signal.level - smooth) * 0.55;
    levels.copyWithin(2, 0);
    levels.fill(smooth, 0, 2);
    paint(timeMs);
  };

  const observer = new ResizeObserver(() => paint(0));
  observer.observe(host);
  if (!still) frame = requestAnimationFrame(tick);
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    canvas.remove();
  };
}

import { useEffect, useRef } from 'react';
import { drawAbr, type WaveMode } from '../lib/abr.ts';

const HISTORY = 160;

/** Ikat cloth that moves with the voice. Fills its parent; still when motion is reduced. */
export function AbrWave({ mode = 'idle', level = 0 }: { mode?: WaveMode; level?: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const levelRef = useRef(0);
  const modeRef = useRef<WaveMode>(mode);
  levelRef.current = level;
  modeRef.current = mode;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const levels = new Float32Array(HISTORY);
    let frame = 0;
    let smooth = 0;

    const paint = (timeMs: number) => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const { clientWidth: w, clientHeight: h } = canvas;
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawAbr(ctx, w, h, { mode: still ? 'idle' : modeRef.current, timeMs: still ? 0 : timeMs, levels });
    };
    const tick = (timeMs: number) => {
      smooth += (levelRef.current - smooth) * 0.35;
      levels.copyWithin(1, 0);
      levels[0] = smooth;
      paint(timeMs);
      frame = requestAnimationFrame(tick);
    };

    const observer = new ResizeObserver(() => paint(0));
    observer.observe(canvas);
    if (!still) frame = requestAnimationFrame(tick);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={canvasRef} className="abr" aria-hidden="true" />;
}

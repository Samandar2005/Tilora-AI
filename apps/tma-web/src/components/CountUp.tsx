import { useEffect, useRef } from 'react';
import { reducesMotion } from '../lib/motion.ts';

/** A text with a number in it that counts up when it appears. Screen readers get the final one. */
export function CountUp({ to, text }: { to: number; text: (value: number) => string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reducesMotion()) return;
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 900);
      el.textContent = text(Math.round(to * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      el.textContent = text(to);
    };
  }, [to]);
  return (
    <>
      <span ref={ref} className="num" aria-hidden="true">
        {text(to)}
      </span>
      <span className="visually-hidden">{text(to)}</span>
    </>
  );
}

import { useEffect, useRef, useState } from 'react';
import { reducesMotion } from '../lib/motion.ts';
import type { WaveMode } from '../lib/abr.ts';
import type { SilkPose, SilkSignal } from '../lib/silk.ts';

/** Nothing is said here: the cloth only drifts. */
const RESTING: SilkSignal = { mode: 'idle', level: 0 };

/** A signal for the state of a screen. The microphone writes `level` into it without a render. */
export function useSilkSignal(mode: WaveMode): SilkSignal {
  const signal = useRef<SilkSignal>({ mode, level: 0 }).current;
  signal.mode = mode;
  if (mode !== 'live') signal.level = 0;
  return signal;
}

/** The bolt is unrolled once per visit; after that the cloth is simply there. */
let unrolled = false;

/** Phones that asked to save data, or are too small for it, get the flat pattern right away. */
function prefersFlat(): boolean {
  const { connection, deviceMemory } = navigator as Navigator & {
    connection?: { saveData?: boolean };
    deviceMemory?: number;
  };
  return Boolean(connection?.saveData) || (deviceMemory ?? 8) <= 1;
}

/**
 * Ikat silk that fills its parent and moves with `signal`. The code that draws it is loaded after
 * the page is usable; until then, and without WebGL, the parent's own colour or the flat pattern
 * is shown.
 */
export function Silk({
  pose,
  signal = RESTING,
  unroll = false,
}: {
  pose: SilkPose;
  signal?: SilkSignal;
  /** Unrolls the bolt again, to celebrate something. */
  unroll?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [losses, setLosses] = useState(0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let takeDown: (() => void) | null = null;
    let left = false;
    const still = reducesMotion();

    void (async () => {
      if (!prefersFlat() && losses < 3) {
        const { hangSilk, prepareSilk } = await import('../lib/silk.ts');
        await prepareSilk();
        if (left) return;
        takeDown = hangSilk(host, pose, signal, {
          still,
          unroll: unroll || !unrolled,
          onLost: () => setLosses((n) => n + 1),
        });
        if (takeDown) {
          unrolled = true;
          host.classList.add('hung');
          return;
        }
      }
      const { hangFlat } = await import('../lib/abr.ts');
      if (left) return;
      host.classList.add('flat');
      takeDown = hangFlat(host, signal, still);
    })().catch(() => undefined); // offline: the page works without its cloth

    return () => {
      left = true;
      takeDown?.();
      host.classList.remove('hung', 'flat');
    };
  }, [pose, signal, unroll, losses]);

  return <div ref={hostRef} className={`silk silk-${pose}`} aria-hidden="true" />;
}

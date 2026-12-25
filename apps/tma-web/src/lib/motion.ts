import { flushSync } from 'react-dom';

export const reducesMotion = (): boolean =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Phones that asked to save data, or are too small for it, get no 3D at all. */
export function prefersFlat(): boolean {
  const { connection, deviceMemory } = navigator as Navigator & {
    connection?: { saveData?: boolean };
    deviceMemory?: number;
  };
  return Boolean(connection?.saveData) || (deviceMemory ?? 8) <= 1;
}

/**
 * Changes the screen as one movement where the browser can (the silk of the old screen glides to
 * its place on the new one, see `view-transition-name` in the styles), and at once elsewhere.
 */
export function moveTo(change: () => void): void {
  if (typeof document.startViewTransition !== 'function' || document.hidden || reducesMotion()) {
    change();
    return;
  }
  const { ready } = document.startViewTransition(() => flushSync(change));
  ready.catch(() => undefined); // skipped by a newer change; the screen itself has changed
}

const FLIGHTS = {
  left: 'translate3d(-130%, 30px, 60px) rotateX(0deg) rotateZ(-14deg)',
  up: 'translate3d(0, -135%, 60px) rotateX(28deg) rotateZ(0deg)',
  right: 'translate3d(130%, 30px, 60px) rotateX(0deg) rotateZ(14deg)',
} as const;
export type Flight = keyof typeof FLIGHTS;

/** Where a card is while a finger holds it: it leans the way it is pulled. */
export const heldAt = (x: number, y: number): string =>
  `translate3d(${x}px, ${y}px, 40px) rotateX(${Math.max(-14, Math.min(14, -y / 14))}deg) rotateZ(${x / 18}deg)`;

/** Which way a released card flies, or `null` when it was moved too little and falls back. */
export function flightOf(x: number, y: number): Flight | null {
  if (y < -110 && Math.abs(y) > Math.abs(x)) return 'up';
  if (Math.abs(x) < 90) return null;
  return x < 0 ? 'left' : 'right';
}

/**
 * Throws a turned card off its deck, from where the finger let it go. Resolves when it is gone;
 * `back` returns it. It is not faded: opacity would flatten the card, and its front would show
 * through the back.
 */
export function throwCard(
  card: HTMLElement | null,
  to: Flight,
  from = heldAt(0, 0),
): { gone: Promise<unknown>; back: () => void } {
  if (!card || typeof card.animate !== 'function' || reducesMotion()) {
    return { gone: Promise.resolve(), back: () => undefined };
  }
  const flight = card.animate(
    [{ transform: `${from} rotateY(180deg)` }, { transform: `${FLIGHTS[to]} rotateY(180deg)` }],
    { duration: 340, easing: 'cubic-bezier(0.4, 0, 0.8, 0.6)', fill: 'forwards' },
  );
  return { gone: flight.finished.catch(() => undefined), back: () => flight.cancel() };
}

const THREADS = ['#ffb01c', '#e2234f', '#2c42dc', '#a9b8ff', '#fff8ea'];

/** Loose threads of the silk burst from the middle of `from` and fall. For moments worth it. */
export function celebrate(from: Element | null): void {
  if (!from || reducesMotion() || typeof from.animate !== 'function') return;
  const box = from.getBoundingClientRect();
  const sky = document.createElement('div');
  sky.className = 'threads';
  sky.setAttribute('aria-hidden', 'true');
  document.body.append(sky);
  const flights = Array.from({ length: 34 }, (_, i) => {
    const thread = document.createElement('i');
    thread.style.background = THREADS[i % THREADS.length];
    thread.style.left = `${box.left + box.width / 2}px`;
    thread.style.top = `${Math.min(window.innerHeight * 0.7, box.top + box.height / 2)}px`;
    sky.append(thread);
    const angle = (i / 34) * Math.PI * 2 + Math.random() * 0.5;
    const far = 90 + Math.random() * 190;
    const [x, y] = [Math.cos(angle) * far, Math.sin(angle) * far * 0.8 - 110];
    const spin = (Math.random() - 0.5) * 900;
    const turn = (part: number) => `rotate(${spin * part}deg) rotateX(${spin * part * 0.8}deg)`;
    return thread.animate(
      [
        { transform: 'translate(0, 0) scale(0.2)', opacity: 1 },
        {
          transform: `translate(${x}px, ${y}px) ${turn(0.6)}`,
          opacity: 1,
          offset: 0.4,
          easing: 'ease-in',
        },
        { transform: `translate(${x * 1.25}px, ${y + 420}px) ${turn(1.2)}`, opacity: 0 },
      ],
      {
        duration: 1500 + Math.random() * 700,
        easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)',
        fill: 'forwards',
      },
    ).finished;
  });
  void Promise.allSettled(flights).then(() => sky.remove());
}

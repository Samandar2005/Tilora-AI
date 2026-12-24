import { flushSync } from 'react-dom';

export const reducesMotion = (): boolean =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
const AT_REST = 'translate3d(0, 0, 0) rotateX(0deg) rotateZ(0deg)';

/**
 * Throws a turned card off its deck. Resolves when it is gone; `back` returns it.
 * It is not faded: opacity would flatten the card, and its front would show through the back.
 */
export function throwCard(
  card: HTMLElement | null,
  to: keyof typeof FLIGHTS,
): { gone: Promise<unknown>; back: () => void } {
  if (!card || typeof card.animate !== 'function' || reducesMotion()) {
    return { gone: Promise.resolve(), back: () => undefined };
  }
  const flight = card.animate(
    [{ transform: `${AT_REST} rotateY(180deg)` }, { transform: `${FLIGHTS[to]} rotateY(180deg)` }],
    { duration: 380, easing: 'cubic-bezier(0.5, 0, 0.75, 0.5)', fill: 'forwards' },
  );
  return { gone: flight.finished.catch(() => undefined), back: () => flight.cancel() };
}

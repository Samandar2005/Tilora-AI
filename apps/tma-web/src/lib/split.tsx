import type { ComponentType } from 'react';

/**
 * A screen that is downloaded on its own. Unlike `React.lazy`, a screen that has been preloaded
 * renders at once, without a flash of the fallback, so it can take part in a view transition.
 */
export function split<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let Ready: ComponentType<Props> | null = null;
  let loading: Promise<void> | null = null;

  const preload = (): Promise<void> => {
    loading ??= load().then(
      (component) => {
        Ready = component;
      },
      (err: unknown) => {
        loading = null; // offline just now: the next attempt asks again
        throw err;
      },
    );
    return loading;
  };

  function Split(props: Props) {
    if (!Ready) throw preload(); // Suspense waits for it
    return <Ready {...props} />;
  }
  return Object.assign(Split, { preload });
}

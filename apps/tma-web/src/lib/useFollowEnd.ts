import { useEffect, useRef, type RefObject } from 'react';

/**
 * Keeps the newest message of a chat in view: jumps to the end when `turnKey` changes and stays
 * there when the dock below grows, unless the learner has scrolled up to read older messages.
 */
export function useFollowEnd(turnKey: string | number, active: boolean): RefObject<HTMLDivElement | null> {
  const feedRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const feed = feedRef.current;
    if (!feed || !active) return;
    let following = true;
    const toEnd = () => {
      if (following) feed.scrollTop = feed.scrollHeight;
    };
    const onScroll = () => {
      following = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 40;
    };
    // A resize also fires `scroll`, so only the learner's own gestures may stop the following
    const gestures = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;
    let gestureAt = 0;
    const onGesture = () => {
      gestureAt = Date.now();
    };
    const onUserScroll = () => {
      if (Date.now() - gestureAt < 1500) onScroll();
    };
    toEnd();
    const observer = new ResizeObserver(toEnd);
    observer.observe(feed);
    if (feed.firstElementChild) observer.observe(feed.firstElementChild);
    feed.addEventListener('scroll', onUserScroll);
    for (const type of gestures) feed.addEventListener(type, onGesture, { passive: true });
    return () => {
      observer.disconnect();
      feed.removeEventListener('scroll', onUserScroll);
      for (const type of gestures) feed.removeEventListener(type, onGesture);
    };
  }, [turnKey, active]);

  return feedRef;
}

import { useState } from 'react';
import type { AccentTarget } from '../types.ts';
import { playServerTtsOrBrowserFallback, stopActiveAudioPlayback } from './speechFallback.ts';

export type SaySpeed = 1 | 0.75;

const keyOf = (text: string, speed: SaySpeed) => `${speed}:${text.trim()}`;

/** Reads English aloud in the chosen accent. Asking for the clip that is playing stops it. */
export function useSay(token: string, targetAccent: AccentTarget) {
  const [playing, setPlaying] = useState<string | null>(null);

  const say = async (text: string, speed: SaySpeed = 1) => {
    if (!text.trim()) return;
    const key = keyOf(text, speed);
    if (playing === key) {
      stopActiveAudioPlayback();
      return;
    }
    setPlaying(key);
    try {
      await playServerTtsOrBrowserFallback({ token, text, targetAccent, speed });
    } finally {
      setPlaying((current) => (current === key ? null : current));
    }
  };

  return { say, isSaying: (text: string, speed: SaySpeed = 1) => playing === keyOf(text, speed) };
}

export type Say = ReturnType<typeof useSay>;

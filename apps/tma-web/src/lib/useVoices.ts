import { useEffect, useState } from 'react';
import type { AccentTarget, Speaker, UiLang, VoiceChoice } from '../types.ts';
import { fetchVoices } from './apiClient.ts';

/** The voices there are in an accent; none until they are known. */
export function useVoices(token: string, targetAccent: AccentTarget): VoiceChoice[] {
  const [voices, setVoices] = useState<VoiceChoice[]>([]);
  useEffect(() => {
    let isWanted = true;
    fetchVoices(token, targetAccent).then(
      (list) => isWanted && setVoices(list),
      () => undefined, // whoever has a voice keeps it; there is only nothing to choose from
    );
    return () => {
      isWanted = false;
    };
  }, [token, targetAccent]);
  return voices;
}

export const isWoman = (speaker: Speaker): boolean => speaker.startsWith('woman');

/** How the voice of a speaker sounds, in the learner's language. */
export const aboutVoice = (voices: VoiceChoice[], speaker: Speaker, uiLang: UiLang): string =>
  voices.find((voice) => voice.speakers.includes(speaker))?.about[uiLang] ?? '';

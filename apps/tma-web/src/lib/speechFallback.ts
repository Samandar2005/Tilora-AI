import type { AccentTarget } from '../types.ts';
import { synthesizeSpeechBlob } from './apiClient.ts';

/**
 * Plays a Blob as audio and cleans up its object URL automatically.
 */
export function playAudioBlob(blob: Blob): Promise<void> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    const done = () => {
      URL.revokeObjectURL(url);
      resolve();
    };
    audio.onended = done;
    audio.onerror = done;
    void audio.play().catch(done);
  });
}

/**
 * Fallback to the browser/WebView SpeechSynthesis API when server TTS quota hits 429.
 */
export function speakBrowserText(text: string, lang: string): Promise<void> {
  return new Promise((resolve) => {
    if (
      !text.trim() ||
      typeof window === 'undefined' ||
      typeof window.speechSynthesis === 'undefined' ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      resolve();
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      utterance.rate = 0.96;
      const prefix = lang.split('-')[0].toLowerCase();
      const voices = window.speechSynthesis.getVoices();
      const preferredFemale =
        voices.find(
          (v) =>
            v.lang.toLowerCase().startsWith(prefix) &&
            /aria|jenny|sonia|libby|samantha|google uk english female|google us english|zira|female|natasha/i.test(
              v.name,
            ),
        ) ?? voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase());
      if (preferredFemale) {
        utterance.voice = preferredFemale;
      }
      utterance.onend = () => resolve();
      utterance.onerror = () => resolve();
      window.speechSynthesis.speak(utterance);
    } catch {
      resolve();
    }
  });
}

/**
 * Tries backend TTS first, seamlessly falling back to browser SpeechSynthesis on 429/network error.
 */
export async function playServerTtsOrBrowserFallback(params: {
  token: string;
  text: string;
  targetAccent: AccentTarget;
}): Promise<void> {
  if (!params.text.trim()) return;
  try {
    const blob = await synthesizeSpeechBlob(params);
    await playAudioBlob(blob);
  } catch {
    await speakBrowserText(
      params.text,
      params.targetAccent === 'UK' ? 'en-GB' : 'en-US',
    );
  }
}

import type { AccentTarget } from '../types.ts';
import { synthesizeSpeechWithMeta } from './apiClient.ts';

let activeAudioEl: HTMLAudioElement | null = null;
let finishActiveAudio: (() => void) | null = null;

/**
 * Stops any in-flight comparison or TTS audio playback so clips never overlap.
 */
export function stopActiveAudioPlayback(): void {
  if (finishActiveAudio) {
    finishActiveAudio();
    finishActiveAudio = null;
  }
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
    } catch {
      // Ignore pause errors
    }
    activeAudioEl = null;
  }
  if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cancel errors
    }
  }
}

/**
 * Plays an in-memory object URL (without revoking it) with optional playbackRate & pitch preservation.
 */
export function playAudioUrl(
  url: string,
  opts?: { playbackRate?: number },
): Promise<void> {
  stopActiveAudioPlayback();

  return new Promise((resolve) => {
    const audio = new Audio(url);
    const rate =
      typeof opts?.playbackRate === 'number' && Number.isFinite(opts.playbackRate)
        ? Math.max(0.5, Math.min(2.0, opts.playbackRate))
        : 1.0;
    audio.playbackRate = rate;
    if ('preservesPitch' in audio) {
      audio.preservesPitch = true;
    }

    let settled = false;
    const cleanup = () => {
      if (settled) return;
      settled = true;
      audio.onended = null;
      audio.onerror = null;
      if (activeAudioEl === audio) {
        activeAudioEl = null;
      }
      if (finishActiveAudio === cleanup) {
        finishActiveAudio = null;
      }
      resolve();
    };

    activeAudioEl = audio;
    finishActiveAudio = cleanup;
    audio.onended = cleanup;
    audio.onerror = cleanup;
    void audio.play().catch(cleanup);
  });
}

/**
 * Plays a Blob as audio in RAM and revokes its temporary object URL right after playback.
 */
export async function playAudioBlob(
  blob: Blob,
  opts?: { playbackRate?: number },
): Promise<void> {
  const url = URL.createObjectURL(blob);
  try {
    await playAudioUrl(url, opts);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Decodes base64 audio entirely in RAM and plays it with optional speed control.
 */
export async function playBase64Audio(
  base64: string,
  mimeType: string,
  opts?: { playbackRate?: number },
): Promise<void> {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
  await playAudioBlob(blob, opts);
}

/**
 * Fallback to the browser/WebView SpeechSynthesis API when server TTS quota hits 429.
 */
export function speakBrowserText(text: string, lang: string, rate = 0.96): Promise<void> {
  stopActiveAudioPlayback();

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
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      utterance.rate = Math.max(0.6, Math.min(1.6, rate));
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
 * Tries backend TTS first (with optional speed 0.6..1.6x), falling back cleanly to browser SpeechSynthesis.
 */
export async function playServerTtsOrBrowserFallback(params: {
  token: string;
  text: string;
  targetAccent: AccentTarget;
  speed?: number;
}): Promise<void> {
  if (!params.text.trim()) return;
  const speed =
    typeof params.speed === 'number' && Number.isFinite(params.speed)
      ? Math.max(0.6, Math.min(1.6, params.speed))
      : 1.0;

  try {
    const { blob, speedApplied } = await synthesizeSpeechWithMeta({
      ...params,
      speed,
    });
    await playAudioBlob(blob, { playbackRate: speedApplied ? 1.0 : speed });
  } catch {
    await speakBrowserText(
      params.text,
      params.targetAccent === 'UK' ? 'en-GB' : 'en-US',
      speed === 1.0 ? 0.96 : speed,
    );
  }
}

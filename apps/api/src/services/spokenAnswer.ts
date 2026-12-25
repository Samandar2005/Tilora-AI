import { isSilentWav, transcodeToWavInRam } from '../audio/ramTranscoder.js';
import {
  countWords,
  firstSeconds,
  measureRhythm,
  type SpeechRhythm,
} from '../audio/speechRhythm.js';
import { PronunciationUnavailableError } from '../integrations/accentAnalyzer.js';
import { NoSpeechError } from '../integrations/sttRouter.js';
import type { RouteKit } from '../routes/routeKit.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import type { UserRecord } from '../store/tiloraStore.js';

/** Azure scores clips of up to 30 s; the cut falls into a pause before that. */
const LISTENED_SEC = 28;

export interface SpokenAnswer {
  /** Empty when nothing was said. */
  transcript: string;
  rhythm: SpeechRhythm | null;
  /** `null` when it was not asked for, or nothing could listen. */
  clarityPct: number | null;
}

/**
 * Turns the clip of an answer into text and measurements. The clip itself is wiped by the caller.
 */
export async function readSpokenAnswer(
  kit: Pick<RouteKit, 'transcribe' | 'rateVoice' | 'recordSounds'>,
  params: {
    user: UserRecord;
    question: string;
    /** Whether the pronunciation is to be rated as well. */
    rateVoice: boolean;
    audio: Buffer;
    mimeType: string;
  },
): Promise<SpokenAnswer> {
  const { user, audio, mimeType } = params;
  const silent: SpokenAnswer = { transcript: '', rhythm: null, clarityPct: null };
  if (isSilentWav(audio)) return silent;
  const sessionUuid = createAnonymousSessionUuid();
  const { transcript } = await kit.transcribe({ audioBuffer: audio, mimeType, sessionUuid });
  if (!transcript.trim()) return silent;

  const wav = await transcodeToWavInRam(audio, mimeType).catch(() => null);
  if (!wav) return { ...silent, transcript };
  let sample: Buffer | null = null;
  const answer = { ...silent, transcript, rhythm: measureRhythm(wav.wavBuffer, transcript) };
  try {
    if (!params.rateVoice || countWords(transcript) < 5) return answer;
    sample = firstSeconds(wav.wavBuffer, LISTENED_SEC);
    const isWhole = sample.byteLength === wav.wavBuffer.byteLength;
    const said = isWhole
      ? transcript
      : (await kit.transcribe({ audioBuffer: sample, mimeType: 'audio/wav', sessionUuid }))
          .transcript;
    const voice = await kit.rateVoice({
      wav: sample,
      said,
      question: params.question,
      targetAccent: user.targetAccent,
      uiLang: user.uiLang,
      sessionUuid,
    });
    await kit.recordSounds(user.id, voice.sounds);
    return { ...answer, clarityPct: voice.score };
  } catch (err) {
    // The words are safe; without a listener the answer is marked without pronunciation
    if (!(err instanceof PronunciationUnavailableError) && !(err instanceof NoSpeechError)) {
      console.warn('[Answer] Talaffuz o‘lchanmadi:', err instanceof Error ? err.message : err);
    }
    return answer;
  } finally {
    sample?.fill(0);
    if (wav.wavBuffer !== audio) wav.wavBuffer.fill(0);
  }
}

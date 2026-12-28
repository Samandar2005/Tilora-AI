import { countWords, firstSeconds } from '../audio/speechRhythm.js';
import type { AccentTarget } from '../domain/phonetics.js';
import type { RuleScore } from '../domain/sounds.js';
import {
  PronunciationUnavailableError,
  type WordAssessment,
} from '../integrations/accentAnalyzer.js';
import { NoSpeechError } from '../integrations/sttRouter.js';
import type { RouteKit } from '../routes/routeKit.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import type { UserRecord } from '../store/tiloraStore.js';
import { wavOf } from '../audio/wavOf.js';
import { rateTurns } from './talkThread.js';

/** Azure scores clips of up to 30 s; the cut falls into a pause before that. */
const LISTENED_SEC = 28;
const LEAST_WORDS = 4;
/** Two services have heard the same words, or the scores may belong to somebody else's. */
const LEAST_AGREEMENT = 0.7;
const MOST_FIXES = 3;

export interface SpokenTurn {
  turnId: string;
  /** What the live voice understood. */
  heard: string;
  /** 16 kHz samples; wiped as soon as they have been listened to. */
  pcm: Buffer;
}

interface TurnRating {
  turnId: string;
  clarityPct: number;
  words: WordAssessment[];
  sounds: RuleScore[];
}

const bare = (word: string) =>
  word
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}']/gu, '');

async function rateTurn(
  kit: Pick<RouteKit, 'transcribe' | 'analyzeAccent'>,
  user: UserRecord,
  targetAccent: AccentTarget,
  turn: SpokenTurn,
): Promise<TurnRating | null> {
  const whole = wavOf([turn.pcm]);
  const wav = firstSeconds(whole, LISTENED_SEC);
  try {
    const sessionUuid = createAnonymousSessionUuid();
    const isWhole = wav.byteLength === whole.byteLength;
    const said = await kit
      .transcribe({ audioBuffer: wav, mimeType: 'audio/wav', sessionUuid })
      .then(
        ({ transcript }) => transcript.trim(),
        (err: unknown) => {
          if (isWhole && !(err instanceof NoSpeechError)) return turn.heard;
          throw err;
        },
      );
    if (countWords(said) < LEAST_WORDS) return null;
    const result = await kit.analyzeAccent({
      audioBuffer: wav,
      mimeType: 'audio/wav',
      expectedTextOrPrompt: said,
      isTranscript: true,
      targetAccent,
      uiLang: user.uiLang,
      sessionUuid,
    });
    const heard = new Set(turn.heard.split(/\s+/).map(bare));
    const words = result.words.filter((item) => heard.has(bare(item.word)));
    if (words.length < LEAST_WORDS || words.length < result.words.length * LEAST_AGREEMENT) {
      return null;
    }
    return {
      turnId: turn.turnId,
      clarityPct: Math.round(result.intelligibility_pct),
      words,
      sounds: result.sounds,
    };
  } finally {
    whole.fill(0);
    wav.fill(0);
  }
}

/** The words that did not come out well, in the form the corrections of a normal turn have. */
const fixesOf = (words: WordAssessment[]) =>
  words
    .filter((item) => item.score < 80 && item.tip_localized)
    .sort((a, b) => a.score - b.score)
    .slice(0, MOST_FIXES)
    .map(({ word, sound, tip_localized }) => ({
      word,
      wrong_part: sound ? `/${sound.expected}/ → /${sound.heard}/` : '',
      how_to_fix_uz: tip_localized,
    }));

/**
 * Listens to the learner's longest answers of a finished call and writes into the conversation how
 * they sounded. Returns how clear they were on average, or `null` when nothing could be rated.
 */
export async function rateSpokenTurns(
  kit: Pick<RouteKit, 'store' | 'transcribe' | 'analyzeAccent' | 'recordSounds'>,
  params: { user: UserRecord; threadId: string; targetAccent: AccentTarget; turns: SpokenTurn[] },
): Promise<number | null> {
  const { user, threadId } = params;
  const rated = (
    await Promise.all(
      params.turns.map((turn) =>
        rateTurn(kit, user, params.targetAccent, turn)
          .catch((err: unknown) => {
            if (
              !(err instanceof PronunciationUnavailableError) &&
              !(err instanceof NoSpeechError)
            ) {
              console.warn(
                '[LiveTalk] Talaffuz o‘lchanmadi:',
                err instanceof Error ? err.message : err,
              );
            }
            return null;
          })
          .finally(() => turn.pcm.fill(0)),
      ),
    )
  ).filter((rating) => rating !== null);
  if (rated.length === 0) return null;

  await kit.recordSounds(
    user.id,
    rated.flatMap((rating) => rating.sounds),
  );
  await rateTurns(kit.store, {
    userId: user.id,
    threadId,
    ratings: rated.map(({ turnId, clarityPct, words }) => ({
      turnId,
      clarityPct,
      words,
      fixes: fixesOf(words),
    })),
  });
  return Math.round(rated.reduce((sum, rating) => sum + rating.clarityPct, 0) / rated.length);
}

const running = new Map<string, Promise<void>>();

/** Does what is left to do after a call, while the learner is already looking at the summary. */
export function finishLater(threadId: string, work: () => Promise<void>): void {
  const job = work()
    .catch((err: unknown) => {
      console.error('[LiveTalk] Yakunlanmadi:', err instanceof Error ? err.message : err);
    })
    .finally(() => running.delete(threadId));
  running.set(threadId, job);
}

/** For a server that stops: what has been practised should be counted before. */
export const allFinished = (): Promise<unknown> => Promise.all(running.values());

/** Resolves when the voice of a call has been listened to, at once if nobody is listening to it. */
export const whenRated = (threadId: string): Promise<void> =>
  running.get(threadId) ?? Promise.resolve();

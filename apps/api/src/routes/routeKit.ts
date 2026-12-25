import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { TiloraTokenClaims } from '../auth/telegramAuth.js';
import type { RuleScore } from '../domain/sounds.js';
import type { measureSounds, rateVoice } from '../integrations/accentAnalyzer.js';
import type { runDualVoiceCoachTurn } from '../integrations/liveVoiceCoach.js';
import type { transcribeWithFallback } from '../integrations/sttRouter.js';
import type { synthesizeWithFallback } from '../integrations/ttsRouter.js';
import type { generateWithFallback } from '../integrations/zeroBudgetRouter.js';
import type { DailyQuotaState, QuotaGuard } from '../services/quotaGuard.js';
import type {
  TiloraStore,
  UserMemoryProfileRecord,
  UserRecord,
  UserVocabWordRecord,
} from '../store/tiloraStore.js';

/** What a request was charged, to be given back when the work fails. */
export interface Charge {
  quota: DailyQuotaState;
  metric: 'accentTestsUsed' | 'voiceSecUsed' | 'textTurnsUsed' | 'vocabAiUsed';
  amount: number;
}

/** What `server.ts` hands to the route files: the same sign-in, limits and AI chains everywhere. */
export interface RouteKit {
  store: TiloraStore;
  quotaGuard: QuotaGuard;
  /** The learner behind the request. Their name is known to the PII filter from here on. */
  requireUser: (req: FastifyRequest) => Promise<UserRecord>;
  requireAuth: (req: FastifyRequest) => Promise<TiloraTokenClaims>;
  /** The same for a token that did not come in a header. */
  authenticate: (token: string) => Promise<TiloraTokenClaims>;
  /** Loads a learner and tells the PII filter whose name must not leave the server. */
  loadUser: (userId: string) => Promise<UserRecord | null>;
  /** Seconds of an uploaded clip, measured from the clip. */
  measureTurnAudio: (audio: Buffer, mimeType: string, claimedSec: number) => Promise<number>;
  recordSounds: (userId: string, sounds: RuleScore[]) => Promise<void>;
  transcribe: typeof transcribeWithFallback;
  synthesize: typeof synthesizeWithFallback;
  generate: typeof generateWithFallback;
  rateVoice: typeof rateVoice;
  measureSounds: typeof measureSounds;
  coach: typeof runDualVoiceCoachTurn;
  refundOnFailure: <T>(userId: string, charge: Charge, work: () => Promise<T>) => Promise<T>;
  loadPersonalization: (userId: string) => Promise<{
    memory: UserMemoryProfileRecord | null;
    allWords: UserVocabWordRecord[];
    targetVocab: UserVocabWordRecord[];
  }>;
  /** Counts learned words that were used, and refreshes what the AI remembers. */
  recordVocabUsage: (
    userId: string,
    spokenText: string,
    allWords: UserVocabWordRecord[],
  ) => Promise<UserVocabWordRecord[]>;
}

/** Earlier dialogue lines sent by the client; long lines are shortened instead of rejected. */
export const HistorySchema = z.array(
  z.object({
    role: z.enum(['user', 'ai']),
    text: z.string().transform((text) => text.slice(0, 1000)),
  }),
);

export function parseHistoryField(raw: unknown): z.infer<typeof HistorySchema> {
  try {
    return HistorySchema.parse(JSON.parse(String(raw)));
  } catch {
    return [];
  }
}

export function httpError(statusCode: number, message: string, publicCode?: string): Error {
  return Object.assign(new Error(message), { statusCode, publicCode });
}

/** Reads a multipart request with one clip and some text fields. The clip stays in memory. */
export async function readClip(
  req: FastifyRequest,
): Promise<{ audio: Buffer; mimeType: string; fields: Record<string, string> }> {
  let audio: Buffer | null = null;
  let mimeType = 'audio/wav';
  const fields: Record<string, string> = {};
  if (req.isMultipart()) {
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        audio = await part.toBuffer();
        mimeType = part.mimetype || mimeType;
      } else {
        fields[part.fieldname] = String(part.value);
      }
    }
  }
  if (!audio || audio.byteLength === 0) throw httpError(400, 'Audio fayl topilmadi');
  return { audio, mimeType, fields };
}

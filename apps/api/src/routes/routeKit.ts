import type { FastifyRequest } from 'fastify';
import type { TiloraTokenClaims } from '../auth/telegramAuth.js';
import type { RuleScore } from '../domain/sounds.js';
import type { rateVoice } from '../integrations/accentAnalyzer.js';
import type { transcribeWithFallback } from '../integrations/sttRouter.js';
import type { generateWithFallback } from '../integrations/zeroBudgetRouter.js';
import type { QuotaGuard } from '../services/quotaGuard.js';
import type { TiloraStore, UserRecord } from '../store/tiloraStore.js';

/** What `server.ts` hands to the route files: the same sign-in, limits and AI chains everywhere. */
export interface RouteKit {
  store: TiloraStore;
  quotaGuard: QuotaGuard;
  /** The learner behind the request. Their name is known to the PII filter from here on. */
  requireUser: (req: FastifyRequest) => Promise<UserRecord>;
  requireAuth: (req: FastifyRequest) => Promise<TiloraTokenClaims>;
  /** Seconds of an uploaded clip, measured from the clip. */
  measureTurnAudio: (audio: Buffer, mimeType: string, claimedSec: number) => Promise<number>;
  recordSounds: (userId: string, sounds: RuleScore[]) => Promise<void>;
  transcribe: typeof transcribeWithFallback;
  generate: typeof generateWithFallback;
  rateVoice: typeof rateVoice;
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

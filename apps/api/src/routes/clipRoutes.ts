import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { MAX_PIECE_BYTES } from '../services/clipPieces.js';
import type { RouteKit } from './routeKit.js';

const PieceHeaders = z.object({
  'x-clip-id': z.string().regex(/^[\w-]{8,64}$/),
  'x-clip-piece': z.coerce.number().int().min(0).max(999),
  /** The language, when nobody speaks after this piece and the clip may be listened to already. */
  'x-clip-pause': z.literal('uz').optional().catch(undefined),
});

/**
 * Takes a clip piece by piece while it is being spoken. The request that uses it then names it with
 * `clipId` and `clipPieces` instead of carrying the sound.
 *
 * Which piece it is stands in the headers: with an address of its own for every piece a browser on
 * another domain would ask for permission before each of them.
 */
export function registerClipRoutes(app: FastifyInstance, kit: RouteKit): void {
  /** Listening costs something even when the line is never sent. */
  const hasLinesLeft = async (userId: string) => {
    const user = await kit.store.getUserById(userId);
    if (!user) return false;
    return (await kit.quotaGuard.getQuotaState(userId, user.isPro)).mateTurnsRemaining > 0;
  };
  void app.register(async (scope) => {
    scope.addContentTypeParser(
      'application/octet-stream',
      { parseAs: 'buffer', bodyLimit: MAX_PIECE_BYTES },
      (_req, body, done) => done(null, body),
    );
    scope.post('/api/v1/clips', async (req, reply) => {
      const { sub } = await kit.requireAuth(req);
      const {
        'x-clip-id': id,
        'x-clip-piece': index,
        'x-clip-pause': pause,
      } = PieceHeaders.parse(req.headers);
      kit.clips.add(sub, id, index, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
      if (!pause) kit.ears.wentOn(sub, id, index);
      else if (await hasLinesLeft(sub)) {
        kit.ears.paused(sub, id, index + 1, () => kit.clips.copy(sub, id, index + 1));
      }
      return reply.status(204).send();
    });
  });
}

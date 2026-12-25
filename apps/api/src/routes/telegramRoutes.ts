import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../config/env.js';
import { buildAuthSessionResponse } from '../services/accountService.js';
import { DOOR_SEC, type Door, type TelegramDoors } from '../services/telegramDoors.js';
import { httpError, type RouteKit } from './routeKit.js';

/** Enough for a class behind one address, and for somebody who tries a few times. */
const DOOR_LIMIT = { max: 60, windowSec: 15 * 60 };

/**
 * Signing in with Telegram, and giving an account its Telegram. Both begin here with a number, are agreed
 * to in the bot, and end with `wait`, which the site or the app asks until somebody has answered.
 */
export function registerTelegramRoutes(
  app: FastifyInstance,
  kit: RouteKit,
  deps: {
    doors: TelegramDoors;
    /** Counts what one address has begun; `null` when it may go on, else the seconds to wait. */
    limit: (key: string, limit: { max: number; windowSec: number }) => Promise<number | null>;
    addressOf: (req: Parameters<RouteKit['requireUser']>[0]) => string | null;
  },
): void {
  const begin = (kind: Door['kind'], userId = '') => {
    if (!env.TELEGRAM_BOT_TOKEN.trim()) {
      throw httpError(503, 'Telegram orqali kirish hozircha ishlamaydi.', 'TELEGRAM_OFF');
    }
    const { code, secret, number } = deps.doors.open(kind, userId);
    const bot = env.TELEGRAM_BOT_USERNAME.replace(/^@/, '');
    return {
      url: `https://t.me/${bot}?start=${kind}_${code}`,
      number,
      secret,
      expiresInSec: DOOR_SEC,
    };
  };

  app.post('/api/v1/auth/telegram/door', async (req, reply) => {
    const wait = await deps.limit(`door:ip:${deps.addressOf(req) ?? 'unknown'}`, DOOR_LIMIT);
    if (wait !== null) {
      return reply.status(429).header('Retry-After', String(wait)).send({
        error: 'TOO_MANY_ATTEMPTS',
        message: 'Urinishlar juda ko‘p. Birozdan keyin qayta urinib ko‘ring.',
      });
    }
    return begin('login');
  });

  app.post('/api/v1/account/telegram/door', async (req) => {
    const user = await kit.requireUser(req);
    if (user.telegramId !== null) {
      throw httpError(409, 'Akkauntga Telegram allaqachon ulangan.', 'TELEGRAM_TAKEN');
    }
    return begin('link', user.id);
  });

  app.post('/api/v1/auth/telegram/door/wait', async (req) => {
    const { secret } = z.object({ secret: z.string().min(20).max(80) }).parse(req.body ?? {});
    const passed = deps.doors.pass(secret);
    if (!passed) throw httpError(410, 'Vaqt tugadi. Qaytadan boshlang.', 'DOOR_GONE');
    if (!passed.openedBy) return { status: 'waiting' };
    const user = await kit.store.getUserById(passed.openedBy);
    if (!user) throw httpError(410, 'Vaqt tugadi. Qaytadan boshlang.', 'DOOR_GONE');
    return { status: 'open', ...(await buildAuthSessionResponse(kit.quotaGuard, user)) };
  });
}

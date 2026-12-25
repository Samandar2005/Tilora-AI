import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { fixMistake } from '../services/mistakeFix.js';
import { createHelp } from '../services/talkHelp.js';
import { httpError, readClip, sentClip, type RouteKit } from './routeKit.js';

const Common = z.object({
  threadId: z.string().max(80).default(''),
  targetAccent: z.enum(['US', 'UK']).optional(),
  uiLang: z.enum(['uz_latn', 'uz_cyrl', 'ru', 'en']).optional(),
});

/** Help for a learner who is stuck in a talk. */
export function registerHelpRoutes(app: FastifyInstance, kit: RouteKit): void {
  const help = createHelp(kit);

  /** "How do I say this?" in the learner's language: a clip, or text. */
  app.post('/api/v1/coach/how-to-say', async (req) => {
    const user = await kit.requireUser(req);
    const clip = req.isMultipart()
      ? await readClip(req, (fields) => sentClip(kit, user.id, fields))
      : null;
    const body = Common.extend({ text: z.string().trim().max(400).default('') }).parse(
      clip?.fields ?? req.body ?? {},
    );
    if (!clip && !body.text) throw httpError(400, 'Audio fayl yoki matn topilmadi');
    return help.howToSay(user, {
      audio: clip?.audio ?? null,
      mimeType: clip?.mimeType ?? '',
      text: body.text,
      threadId: body.threadId,
      targetAccent: body.targetAccent ?? user.targetAccent,
      uiLang: body.uiLang ?? user.uiLang,
    });
  });

  /** The learner puts the mistake of a turn right: a clip, text, or giving up. */
  app.post('/api/v1/coach/fix', async (req) => {
    const user = await kit.requireUser(req);
    const clip = req.isMultipart()
      ? await readClip(req, (fields) => sentClip(kit, user.id, fields))
      : null;
    const body = Common.extend({
      threadId: z.string().min(1).max(80),
      turnId: z.string().min(1).max(80),
      text: z.string().trim().max(400).default(''),
      giveUp: z.boolean().default(false),
    }).parse(clip?.fields ?? req.body ?? {});
    if (!clip && !body.text && !body.giveUp) {
      throw httpError(400, 'Audio fayl yoki matn topilmadi');
    }
    return fixMistake(kit, user, {
      ...body,
      audio: clip?.audio ?? null,
      mimeType: clip?.mimeType ?? '',
      targetAccent: body.targetAccent ?? user.targetAccent,
      uiLang: body.uiLang ?? user.uiLang,
    });
  });

  /** "I did not understand": a line of the partner in easier words. */
  app.post('/api/v1/coach/simpler', async (req) => {
    const user = await kit.requireUser(req);
    const body = Common.extend({
      threadId: z.string().min(1).max(80),
      turnId: z.string().min(1).max(80),
    }).parse(req.body ?? {});
    return help.simpler(user, {
      threadId: body.threadId,
      turnId: body.turnId,
      targetAccent: body.targetAccent ?? user.targetAccent,
      uiLang: body.uiLang ?? user.uiLang,
    });
  });
}

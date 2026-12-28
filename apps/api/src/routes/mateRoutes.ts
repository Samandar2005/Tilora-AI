import { PassThrough } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { MATE_MODES, MATE_TONES, matePersonOf } from '../domain/mate.js';
import type { OpenLiveVoice } from '../integrations/geminiLive.js';
import { readAsTalking } from '../integrations/uzbekReader.js';
import { createMate } from '../services/mateTalk.js';
import {
  HistorySchema,
  httpError,
  parseHistoryField,
  readClip,
  sentClip,
  type RouteKit,
} from './routeKit.js';

const Lang = z.enum(['uz_latn', 'uz_cyrl', 'ru', 'en']).optional();
const IdParams = z.object({ id: z.string().min(1).max(80) });
/** What a talk with the companion is to be. */
export const MateTalk = z.object({
  person: z.string().max(20).default(''),
  mode: z.enum(MATE_MODES).default('free'),
  side: z.enum(['for', 'against']).default('for'),
  topic: z.string().trim().max(200).default(''),
  uiLang: Lang,
  /** `true` in JSON, "true" in a form. */
  isPrivate: z
    .preprocess((value) => value === true || value === 'true', z.boolean())
    .default(false),
  isOpen: z.preprocess((value) => value === true || value === 'true', z.boolean()).default(false),
});

/** The companion: talks in Uzbek, for the sake of talking. */
export function registerMateRoutes(
  app: FastifyInstance,
  kit: RouteKit,
  openVoice: OpenLiveVoice,
): void {
  const mate = createMate(kit);

  app.get('/api/v1/mate', async (req) => {
    const user = await kit.requireUser(req);
    const { uiLang, all } = z.object({ uiLang: Lang, all: z.string().optional() }).parse(req.query);
    return mate.home(user, uiLang ?? user.uiLang, all === '1');
  });

  app.post('/api/v1/mate/open', async (req) => {
    const user = await kit.requireUser(req);
    const body = MateTalk.parse(req.body ?? {});
    if (body.mode !== 'free' && !body.topic) throw httpError(400, 'Mavzu tanlanmagan.', 'NO_TOPIC');
    return mate.open(user, { ...body, uiLang: body.uiLang ?? user.uiLang });
  });

  /** One line, spoken or written. */
  app.post('/api/v1/mate/turn', async (req) => {
    const user = await kit.requireUser(req);
    const clip = req.isMultipart()
      ? await readClip(req, (fields) => sentClip(kit, user.id, fields))
      : null;
    const raw = (clip?.fields ?? req.body ?? {}) as Record<string, unknown>;
    const body = MateTalk.extend({
      threadId: z.string().max(80).default(''),
      text: z.string().trim().max(1500).default(''),
    }).parse(raw);
    if (!clip && !body.text) throw httpError(400, 'Audio fayl yoki matn topilmadi');
    const { clipId = '', clipPieces } = clip?.fields ?? {};
    const early = clipId ? await kit.ears.take(user.id, clipId, Number(clipPieces)) : null;
    return mate.turn(user, {
      ...body,
      early,
      uiLang: body.uiLang ?? user.uiLang,
      audio: clip?.audio ?? null,
      mimeType: clip?.mimeType ?? '',
      history: clip
        ? parseHistoryField(raw.history ?? '[]')
        : HistorySchema.catch([]).parse(raw.history ?? []),
    });
  });

  app.get('/api/v1/mate/threads/:id', async (req) => {
    const user = await kit.requireUser(req);
    return { thread: await mate.read(user, IdParams.parse(req.params).id) };
  });

  app.delete('/api/v1/mate/threads/:id', async (req) => {
    const { sub } = await kit.requireAuth(req);
    if (!(await kit.store.deleteChatThread(sub, IdParams.parse(req.params).id))) {
      throw httpError(404, 'Suhbat topilmadi.', 'THREAD_NOT_FOUND');
    }
    return { deleted: true };
  });

  app.post('/api/v1/mate/threads/:id/recap', async (req) => {
    const user = await kit.requireUser(req);
    const { uiLang } = z.object({ uiLang: Lang }).parse(req.body ?? {});
    return { recap: await mate.recap(user, IdParams.parse(req.params).id, uiLang ?? user.uiLang) };
  });

  /**
   * A line of a companion as it is spoken: 16-bit samples at 24 kHz that arrive while the voice is still
   * talking. Before the first of them comes, a failure is an answer like any other.
   */
  app.post('/api/v1/mate/say', async (req, reply) => {
    const user = await kit.requireUser(req);
    const { text, person, tone } = z
      .object({
        text: z.string().trim().min(1).max(1000),
        person: z.string().max(20).default(''),
        tone: z.enum(MATE_TONES).catch('calm'),
      })
      .parse(req.body ?? {});
    await kit.quotaGuard.consume(user.id, user.isPro, 'ttsRequestsUsed');
    const { liveVoice: voiceName, manner } = matePersonOf(person);
    const sound = new PassThrough();
    const leaving = new AbortController();
    // Whoever has closed the page, or listens to something else by now
    reply.raw.on('close', () => leaving.abort());
    await new Promise<void>((resolve, reject) => {
      readAsTalking(
        openVoice,
        { text, voice: { voiceName, manner, tone } },
        (pcm) => {
          sound.write(pcm);
          resolve();
        },
        leaving.signal,
      ).then(
        () => sound.end(),
        (err: unknown) => {
          console.warn('[MateSay]', err instanceof Error ? err.message.slice(0, 160) : err);
          reject(httpError(503, 'Ovoz hozir ishlamayapti.', 'VOICE_AWAY'));
        },
      );
    });
    return reply.type('application/octet-stream').header('Cache-Control', 'no-store').send(sound);
  });

  /** Forgets one thing, or everything. */
  app.delete('/api/v1/mate/facts/:id', async (req) => {
    const { sub } = await kit.requireAuth(req);
    const { id } = IdParams.parse(req.params);
    await kit.store.deleteMateFacts(sub, id === 'all' ? undefined : [id]);
    return { facts: await kit.store.listMateFacts(sub) };
  });
}

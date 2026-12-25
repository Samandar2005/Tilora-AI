import { PassThrough } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { PARTNER_IDS, PARTNERS } from '../domain/partners.js';
import type { LiveCoachTurnMessage } from '../domain/uzbekAccentCalibration.js';
import { voiceOfPartner, voicesIn } from '../domain/voices.js';
import type { DualVoiceTurnResult } from '../integrations/liveVoiceCoach.js';
import { describeContext, explainCorrection, summarizeTalk } from '../integrations/talkPartner.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import { appendLiveCoachTurnToThread } from '../services/accountService.js';
import { noteMistakes } from '../services/mistakeNotebook.js';
import { describeScene, findScene } from '../services/sceneBook.js';
import { openTalk } from '../services/talkOpening.js';
import { createTalk, threadInfo, type TurnRequest } from '../services/talkTurn.js';
import type { UserRecord } from '../store/tiloraStore.js';
import {
  HistorySchema,
  httpError,
  parseHistoryField,
  sentClip,
  type RouteKit,
} from './routeKit.js';

const ACCENTS = ['US', 'UK'] as const;
const LANGS = ['uz_latn', 'uz_cyrl', 'ru', 'en'] as const;
const IdParams = z.object({ id: z.string().min(1).max(80) });

const JsonTurn = z.object({
  audioBase64: z.string().min(10).optional(),
  textInput: z.string().max(1000).optional().default(''),
  mimeType: z.string().default('audio/wav'),
  threadId: z.string().max(80).optional().default(''),
  partner: z.string().max(20).optional().default(''),
  expectedText: z.string().optional().default(''),
  conversationContext: z.string().max(500).optional().default(''),
  repairTarget: z.string().max(300).optional().default(''),
  history: HistorySchema.optional().default([]),
  activeSpeechSec: z.coerce.number().int().min(0).max(180).default(10),
  targetAccent: z.enum(ACCENTS).optional(),
  uiLang: z.enum(LANGS).optional(),
  optInDataset: z.boolean().optional().default(false),
  skipTts: z.boolean().optional().default(false),
});

async function readTurnRequest(
  kit: RouteKit,
  req: FastifyRequest,
  user: UserRecord,
): Promise<TurnRequest> {
  let turn: TurnRequest;
  if (req.isMultipart()) {
    let audio: Buffer | null = null;
    let mimeType = 'audio/wav';
    const fields: Record<string, string> = {};
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        if (part.fieldname !== 'audio') continue;
        audio = await part.toBuffer(); // Held strictly in RAM
        mimeType = part.mimetype || mimeType;
      } else {
        fields[part.fieldname] = String(part.value);
      }
    }
    const pick = <T extends string>(list: readonly T[], value: string | undefined, or: T): T =>
      list.find((item) => item === value) ?? or;
    turn = {
      audio: audio ?? sentClip(kit, user.id, fields),
      mimeType,
      textInput: (fields.textInput ?? '').slice(0, 1000).trim(),
      expectedText: fields.expectedText ?? '',
      threadId: (fields.threadId ?? '').slice(0, 80),
      partner: fields.partner ?? '',
      context: (fields.conversationContext ?? '').slice(0, 500),
      repairTarget: (fields.repairTarget ?? '').slice(0, 300),
      history: fields.historyJson ? parseHistoryField(fields.historyJson) : [],
      claimedSec: Math.max(0, Math.min(180, Number(fields.activeSpeechSec) || 0)),
      targetAccent: pick(ACCENTS, fields.targetAccent, user.targetAccent),
      uiLang: pick(LANGS, fields.uiLang, user.uiLang),
      optInDataset: fields.optInDataset === 'true',
      skipTts: fields.skipTts === 'true',
    };
  } else {
    const body = JsonTurn.parse(req.body);
    turn = {
      audio: body.audioBase64 ? Buffer.from(body.audioBase64, 'base64') : null,
      mimeType: body.mimeType,
      textInput: body.textInput.trim(),
      expectedText: body.expectedText,
      threadId: body.threadId,
      partner: body.partner,
      context: body.conversationContext,
      repairTarget: body.repairTarget,
      history: body.history,
      claimedSec: body.activeSpeechSec,
      targetAccent: body.targetAccent ?? user.targetAccent,
      uiLang: body.uiLang ?? user.uiLang,
      optInDataset: body.optInDataset,
      skipTts: body.skipTts,
    };
  }
  if (turn.audio?.byteLength === 0) turn.audio = null;
  if (!turn.audio && !turn.textInput) throw httpError(400, 'Audio fayl yoki matn topilmadi');
  return turn;
}

export function registerTalkRoutes(app: FastifyInstance, kit: RouteKit): void {
  const { store } = kit;

  const talk = createTalk(kit);
  const prepareTurn = async (req: FastifyRequest) => {
    const user = await kit.requireUser(req);
    return talk.prepare(user, await readTurnRequest(kit, req, user));
  };

  /** The people to talk to, each with the voice they have for this learner. */
  app.get('/api/v1/partners', async (req) => {
    const { voices } = await kit.requireUser(req);
    return {
      partners: PARTNERS.map((partner) => ({
        id: partner.id,
        name: partner.name,
        speaker: voiceOfPartner(partner, voices),
        thing: partner.thing,
        about: partner.about,
      })),
    };
  });

  /** The voices to choose from; they are chosen with `PATCH /account/profile`. */
  app.get('/api/v1/voices', async (req) => {
    const user = await kit.requireUser(req);
    const { accent } = z.object({ accent: z.enum(ACCENTS).optional() }).parse(req.query);
    return { voices: voicesIn(accent ?? user.targetAccent) };
  });

  /** Begins a new talk: the partner says the first line. */
  app.post('/api/v1/coach/open', async (req) => {
    const user = await kit.requireUser(req);
    const body = z
      .object({
        partner: z.enum(PARTNER_IDS).optional(),
        conversationContext: z.string().max(500).default(''),
        targetAccent: z.enum(ACCENTS).optional(),
        uiLang: z.enum(LANGS).optional(),
      })
      .parse(req.body ?? {});
    const { thread, ...opening } = await openTalk(kit, user, {
      partner: body.partner ?? '',
      context: body.conversationContext,
      targetAccent: body.targetAccent ?? user.targetAccent,
      uiLang: body.uiLang ?? user.uiLang,
    });
    return { ...opening, thread: threadInfo(thread) };
  });

  // The whole turn in one answer: partner, corrections and both voices (mobile app)
  app.post('/api/v1/coach/live-voice-turn', async (req) => {
    const p = await prepareTurn(req);
    let result: DualVoiceTurnResult;
    try {
      result = await kit.refundOnFailure(p.user.id, p.charge, () => talk.analyse(p));
      await talk.keepForTraining(p, result);
    } finally {
      p.turn.audio?.fill(0);
    }
    const recorded = await talk.recordTurn(p, result);
    const savedThread = await appendLiveCoachTurnToThread(store, {
      userId: p.user.id,
      threadId: p.turn.threadId || undefined,
      conversationContext: p.context || 'daily_life',
      targetAccent: p.turn.targetAccent,
      analysis: result.analysis,
      latencyMs: result.latencyMs,
      typed: !p.turn.audio,
    });
    return {
      ...result,
      quota: p.charge.quota,
      ...recorded,
      targetVocabWords: p.personal.targetVocab.map((w) => ({
        id: w.id,
        word: w.word,
        meaningLocalized: w.meaningLocalized,
        usageCountInChat: w.usageCountInChat,
      })),
      memorySummary: p.personal.memory?.personaSummary ?? '',
      thread: threadInfo(savedThread),
    };
  });

  /**
   * The same turn as a stream of lines, each sent as soon as it is known: what was heard, the
   * partner's answer, and later the corrections. The partner does not wait for the analysis.
   */
  app.post('/api/v1/coach/turn', async (req, reply) => {
    const p = await prepareTurn(req);
    const lines = new PassThrough();
    const tell = (event: object) => {
      if (!lines.destroyed) lines.write(`${JSON.stringify(event)}\n`);
    };

    void talk
      .run(p, tell)
      .catch((err: Error & { statusCode?: number; publicCode?: string }) => {
        const status = err.statusCode ?? 500;
        tell({
          type: 'error',
          status,
          error: err.publicCode ?? (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR'),
          message: err.message,
        });
      })
      .finally(() => lines.end());
    return reply
      .type('application/x-ndjson; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .header('X-Accel-Buffering', 'no')
      .send(lines);
  });

  app.post('/api/v1/coach/explain', async (req) => {
    const user = await kit.requireUser(req);
    const body = z
      .object({
        said: z.string().trim().min(1).max(500),
        better: z.string().trim().min(1).max(500),
        question: z.string().trim().max(300).default(''),
      })
      .parse(req.body ?? {});
    const quota = await kit.quotaGuard.consume(user.id, user.isPro, 'textTurnsUsed');
    return kit.refundOnFailure(user.id, { quota, metric: 'textTurnsUsed', amount: 1 }, () =>
      explainCorrection({
        ...body,
        cefrLevel: user.cefrLevel,
        uiLang: user.uiLang,
        sessionUuid: createAnonymousSessionUuid(),
        generate: kit.generate,
      }),
    );
  });

  app.post('/api/v1/coach/conversations/:id/summary', async (req) => {
    const user = await kit.requireUser(req);
    const { id } = IdParams.parse(req.params);
    const thread = await store.getChatThread(user.id, id);
    if (!thread) throw httpError(404, 'Suhbat topilmadi.', 'THREAD_NOT_FOUND');
    const turnsCount = thread.turnsJson.length;
    const last = thread.turnsJson.at(-1);
    const lastLine = (last?.aiReply || last?.heardText || '').slice(0, 120);
    const { summary: known } = thread;
    if (known?.turnsCount === turnsCount && (known.lastLine ?? lastLine) === lastLine) {
      return { summary: known };
    }
    const lines = thread.turnsJson.flatMap((turn): LiveCoachTurnMessage[] => [
      ...(turn.heardText ? [{ role: 'user' as const, text: turn.heardText }] : []),
      ...(turn.aiReply ? [{ role: 'ai' as const, text: turn.aiReply }] : []),
    ]);
    if (lines.filter((line) => line.role === 'user').length < 2) {
      throw httpError(422, 'Xulosa uchun suhbat juda qisqa.', 'TALK_TOO_SHORT');
    }
    const scene =
      thread.kind === 'roleplay' ? await findScene(store, user.id, thread.contextPreset) : null;
    const quota = await kit.quotaGuard.consume(user.id, user.isPro, 'textTurnsUsed');
    const written = await kit.refundOnFailure(
      user.id,
      { quota, metric: 'textTurnsUsed', amount: 1 },
      () =>
        summarizeTalk({
          topic: scene
            ? describeScene(scene)
            : describeContext(
                thread.customContext
                  ? `${thread.contextPreset}: ${thread.customContext}`
                  : thread.contextPreset,
              ),
          lines,
          cefrLevel: user.cefrLevel,
          uiLang: user.uiLang,
          sessionUuid: createAnonymousSessionUuid(),
          generate: kit.generate,
        }),
    );
    const summary = { ...written, turnsCount, lastLine };
    await noteMistakes(store, user.id, summary.mistakes, scene ? 'scene' : 'talk');
    await store.upsertChatThread({ id, userId: user.id, summary });
    return { summary };
  });
}

import { PassThrough } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { LiveCoachTurnMessage } from '../domain/uzbekAccentCalibration.js';
import type { DualVoiceTurnResult } from '../integrations/liveVoiceCoach.js';
import { describePhrase, explainCorrection, summarizeTalk } from '../integrations/talkPartner.js';
import { createAnonymousSessionUuid } from '../security/piiFilter.js';
import { appendLiveCoachTurnToThread } from '../services/accountService.js';
import { noteMistakes } from '../services/mistakeNotebook.js';
import { getTashkentDateKey } from '../services/quotaGuard.js';
import { createTalk, threadInfo, type TurnRequest } from '../services/talkTurn.js';
import type { UserRecord, UserVocabWordRecord } from '../store/tiloraStore.js';
import { HistorySchema, httpError, parseHistoryField, type RouteKit } from './routeKit.js';

const ACCENTS = ['US', 'UK'] as const;
const LANGS = ['uz_latn', 'uz_cyrl', 'ru', 'en'] as const;
const IdParams = z.object({ id: z.string().min(1).max(80) });

const JsonTurn = z.object({
  audioBase64: z.string().min(10).optional(),
  textInput: z.string().max(1000).optional().default(''),
  mimeType: z.string().default('audio/wav'),
  threadId: z.string().max(80).optional().default(''),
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

async function readTurnRequest(req: FastifyRequest, user: UserRecord): Promise<TurnRequest> {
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
      audio,
      mimeType,
      textInput: (fields.textInput ?? '').slice(0, 1000).trim(),
      expectedText: fields.expectedText ?? '',
      threadId: (fields.threadId ?? '').slice(0, 80),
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
    return talk.prepare(user, await readTurnRequest(req, user));
  };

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
    if (thread.summary && thread.summary.turnsCount === turnsCount) {
      return { summary: thread.summary };
    }
    const lines = thread.turnsJson.flatMap((turn): LiveCoachTurnMessage[] => [
      ...(turn.heardText ? [{ role: 'user' as const, text: turn.heardText }] : []),
      ...(turn.aiReply ? [{ role: 'ai' as const, text: turn.aiReply }] : []),
    ]);
    if (lines.filter((line) => line.role === 'user').length < 2) {
      throw httpError(422, 'Xulosa uchun suhbat juda qisqa.', 'TALK_TOO_SHORT');
    }
    const quota = await kit.quotaGuard.consume(user.id, user.isPro, 'textTurnsUsed');
    const written = await kit.refundOnFailure(
      user.id,
      { quota, metric: 'textTurnsUsed', amount: 1 },
      () =>
        summarizeTalk({
          context: thread.customContext
            ? `${thread.contextPreset}: ${thread.customContext}`
            : thread.contextPreset,
          lines,
          cefrLevel: user.cefrLevel,
          uiLang: user.uiLang,
          sessionUuid: createAnonymousSessionUuid(),
          generate: kit.generate,
        }),
    );
    const summary = { ...written, turnsCount };
    await noteMistakes(store, user.id, summary.mistakes, 'talk');
    await store.upsertChatThread({ id, userId: user.id, summary });
    return { summary };
  });

  /** Keeps a word or phrase the learner chose. Its meaning is looked up unless it is given. */
  app.post('/api/v1/vocab/words', async (req) => {
    const user = await kit.requireUser(req);
    const body = z
      .object({
        text: z.string().trim().min(1).max(120).regex(/[a-z]/i, 'Inglizcha so‘z yozing'),
        meaning: z.string().trim().max(200).default(''),
        context: z.string().trim().max(400).default(''),
      })
      .parse(req.body ?? {});
    const text =
      body.text.replace(/\s+/g, ' ').replace(/^["'“‘(]+|["'”’).,!?;:]+$/g, '') || body.text;
    const known = (await store.listVocabWords(user.id)).find(
      (word) => word.word.toLowerCase() === text.toLowerCase(),
    );
    if (known) return { word: known, added: false };

    const described = body.meaning
      ? null
      : await kit.quotaGuard.consume(user.id, user.isPro, 'vocabAiUsed').then(() =>
          describePhrase({
            text,
            context: body.context,
            uiLang: user.uiLang,
            sessionUuid: createAnonymousSessionUuid(),
            generate: kit.generate,
          }),
        );
    const word: UserVocabWordRecord = await store.upsertVocabWord({
      userId: user.id,
      assignedDate: getTashkentDateKey(),
      word: text,
      source: 'own',
      ipa: described?.ipa ?? '',
      partOfSpeech: described?.part_of_speech ?? 'phrase',
      cefrLevel: described?.cefr ?? user.cefrLevel,
      topic: 'own',
      meaningLocalized: body.meaning || described?.meaning || '',
      examplesJson: described?.example
        ? [{ english: described.example.english, localized: described.example.meaning }]
        : body.context
          ? [{ english: body.context, localized: '' }]
          : [],
    });
    return { word, added: true };
  });
}

import { setTimeout as sleep } from 'node:timers/promises';
import type { FastifyInstance } from 'fastify';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { z } from 'zod';
import { env } from '../config/env.js';
import type { OpenLiveVoice } from '../integrations/geminiLive.js';
import { runWithPiiVault } from '../security/piiFilter.js';
import { LiveLine } from '../services/liveLine.js';
import { allFinished } from '../services/liveRating.js';
import { LiveTalk, type LiveEnd, type LiveEndMessage } from '../services/liveTalk.js';
import type { UserRecord } from '../store/tiloraStore.js';
import { MateTalk } from './mateRoutes.js';
import type { RouteKit } from './routeKit.js';

const PATH = '/api/v1/live';
/** A tenth of a second of sound is 3 KB; nothing a client sends is much larger. */
const MAX_MESSAGE_BYTES = 32 * 1024;
const START_MS = 10_000;
/** For so long a client that comes back too late is told how the call ended. */
const REMEMBERED_MS = 120_000;
/** When the server stops: time for the last message, and for what is counted after a call. */
const LAST_WORDS_MS = 200;
const LAST_COUNT_MS = 5_000;

/** In the message and not in the address: addresses end up in logs. */
const token = z.string().min(10).max(4000);
const FirstMessage = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('start'),
    token,
    context: z.string().max(500).default(''),
    scenarioSlug: z.string().max(80).default(''),
    partner: z.string().max(20).default(''),
    targetAccent: z.enum(['US', 'UK']).optional(),
    /** Whether the client knows how to go on after a lost connection. */
    canComeBack: z.boolean().default(false),
    /** The Uzbek companion instead of an English partner. */
    mate: MateTalk.extend({ threadId: z.string().max(80).default('') }).optional(),
  }),
  z.object({
    type: z.literal('back'),
    token,
    call: z.string().max(80),
    /** How many messages of the call have arrived. */
    got: z.number().int().min(0),
  }),
]);
type FirstMessage = z.infer<typeof FirstMessage>;

const LaterMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('beat'), got: z.number().int().min(0) }),
  z.object({ type: z.literal('stop') }),
]);

const isAllowedOrigin = (origin: string | undefined): boolean =>
  !origin || // apps send none
  env.TMA_ALLOWED_ORIGIN === '*' ||
  env.TMA_ALLOWED_ORIGIN.split(',').some((item) => item.trim() === origin);

const bytesOf = (data: RawData): Buffer =>
  Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data);

function parse<T>(schema: z.ZodType<T>, data: RawData): T | null {
  try {
    return schema.parse(JSON.parse(bytesOf(data).toString('utf8')));
  } catch {
    return null;
  }
}

interface Call {
  userId: string;
  line: LiveLine;
  /** Missing while it is ringing. */
  talk: LiveTalk | null;
  /** Why it is over; a call can end while it is still ringing. */
  over: LiveEnd | null;
}

/**
 * Live talks over a WebSocket. The client sends one `start` message, then the microphone as binary
 * frames; it gets the voice as binary frames and everything else as JSON. When the connection is
 * lost it opens another one with `back` and goes on where it was.
 */
export function registerLiveRoutes(
  app: FastifyInstance,
  kit: RouteKit,
  openVoice: OpenLiveVoice,
): void {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  /** The call of each learner. There is one at most: a second call ends the first. */
  const calls = new Map<string, Call>();
  const ended = new Map<string, { userId: string; end: LiveEndMessage }>();

  const hangUp = async (call: Call, reason: LiveEnd, isQuick = false): Promise<void> => {
    call.over ??= reason;
    await call.talk?.stop(call.over, isQuick);
  };

  const remember = ({ userId, line }: Call, end: LiveEndMessage) => {
    ended.set(line.id, { userId, end });
    setTimeout(() => ended.delete(line.id), REMEMBERED_MS).unref();
  };

  const ring = async (
    ws: WebSocket,
    user: UserRecord,
    message: Extract<FirstMessage, { type: 'start' }>,
    onCall: (call: Call) => void,
  ): Promise<void> => {
    const before = calls.get(user.id);
    if (before) await hangUp(before, 'elsewhere');
    if (ws.readyState !== ws.OPEN) return; // hung up before it could ring
    const line = new LiveLine(message.canComeBack);
    line.connect(ws);
    const call: Call = { userId: user.id, line, talk: null, over: null };
    calls.set(user.id, call);
    onCall(call);
    const { context, scenarioSlug, partner, targetAccent } = message;
    const mate = message.mate && {
      ...message.mate,
      uiLang: message.mate.uiLang ?? user.uiLang,
    };
    call.talk = await LiveTalk.start({
      kit,
      openVoice,
      user,
      line,
      request: {
        context,
        scenarioSlug,
        partner,
        targetAccent: targetAccent ?? user.targetAccent,
        mate: mate ?? null,
      },
      onEnd: (end) => {
        if (calls.get(user.id) === call) calls.delete(user.id);
        remember(call, end);
        line.tell(end);
        line.close();
      },
    });
    if (call.over) await call.talk.stop(call.over);
  };

  const answerCall = (ws: WebSocket) => {
    let call: Call | null = null;
    let hasBegun = false;
    const refuse = (error: string) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'error', error }));
      ws.close(1008, error);
    };
    const tooLate = setTimeout(() => refuse('START_EXPECTED'), START_MS);

    const begin = async (message: FirstMessage | null) => {
      if (!message) return refuse('START_EXPECTED');
      const user = await kit
        .authenticate(message.token)
        .then((claims) => kit.loadUser(claims.sub))
        .catch(() => null);
      if (!user) return refuse('SESSION_ENDED');
      if (message.type === 'start') {
        return ring(ws, user, message, (own) => {
          call = own;
        });
      }
      const running = calls.get(user.id);
      if (running?.line.id === message.call) {
        call = running;
        running.talk?.onBack(running.line.reconnect(ws, message.got));
        return;
      }
      const past = ended.get(message.call);
      if (past?.userId !== user.id) return refuse('CALL_ENDED');
      ws.send(JSON.stringify(past.end));
      ws.close(1000);
    };

    ws.on('message', (data, isBinary) => {
      if (!hasBegun) {
        hasBegun = true;
        clearTimeout(tooLate);
        // The learner's name must stay out of what the AI is told, as in every request
        runWithPiiVault(() => begin(isBinary ? null : parse(FirstMessage, data))).catch(
          (err: unknown) => {
            console.error('[LiveTalk]', err instanceof Error ? err.message : err);
            refuse('INTERNAL_ERROR');
          },
        );
        return;
      }
      if (!call?.line.uses(ws)) return; // the call goes over another connection by now
      call.line.arrived(isBinary);
      if (isBinary) {
        call.talk?.onAudio(bytesOf(data));
        return;
      }
      const message = parse(LaterMessage, data);
      if (message?.type === 'beat') call.line.confirm(message.got);
      if (message?.type === 'stop') void hangUp(call, 'stop');
    });
    ws.on('close', () => {
      clearTimeout(tooLate);
      if (!call?.line.uses(ws)) return;
      // A call that was answered waits for the learner; `LiveTalk` ends it when nobody comes
      if (!call.talk || !call.line.canComeBack) void hangUp(call, 'stop');
    });
    ws.on('error', () => ws.terminate());
  };

  app.server.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    if (pathname !== PATH || !isAllowedOrigin(req.headers.origin)) {
      socket.end(`HTTP/1.1 ${pathname === PATH ? '403 Forbidden' : '404 Not Found'}\r\n\r\n`);
      return;
    }
    sockets.handleUpgrade(req, socket, head, answerCall);
  });
  app.addHook('preClose', async () => {
    // What was said must not be lost with the server
    if (calls.size > 0) {
      await Promise.allSettled(
        [...calls.values()].map((call) => hangUp(call, 'unavailable', true)),
      );
      await sleep(LAST_WORDS_MS);
    }
    for (const ws of sockets.clients) ws.terminate();
    await Promise.race([allFinished(), sleep(LAST_COUNT_MS, null, { ref: false })]);
  });
}

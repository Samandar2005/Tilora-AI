import type { FastifyInstance } from 'fastify';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { z } from 'zod';
import { env } from '../config/env.js';
import type { OpenLiveVoice } from '../integrations/geminiLive.js';
import { runWithPiiVault } from '../security/piiFilter.js';
import { startLiveTalk, type LiveEnd, type LiveTalk } from '../services/liveTalk.js';
import type { RouteKit } from './routeKit.js';

const PATH = '/api/v1/live';
/** A tenth of a second of sound is 3 KB; nothing a client sends is much larger. */
const MAX_MESSAGE_BYTES = 32 * 1024;
const START_MS = 10_000;

const StartMessage = z.object({
  type: z.literal('start'),
  /** In the message and not in the address: addresses end up in logs. */
  token: z.string().min(10).max(4000),
  context: z.string().max(500).default(''),
  scenarioSlug: z.string().max(80).default(''),
  partner: z.string().max(20).default(''),
  targetAccent: z.enum(['US', 'UK']).optional(),
});

const isAllowedOrigin = (origin: string | undefined): boolean =>
  !origin || // apps send none
  env.TMA_ALLOWED_ORIGIN === '*' ||
  env.TMA_ALLOWED_ORIGIN.split(',').some((item) => item.trim() === origin);

const bytesOf = (data: RawData): Buffer =>
  Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data);

/**
 * Live talks over a WebSocket. The client sends one `start` message, then the microphone as binary
 * frames; it gets the voice as binary frames and everything else as JSON.
 */
export function registerLiveRoutes(
  app: FastifyInstance,
  kit: RouteKit,
  openVoice: OpenLiveVoice,
): void {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  /** How to end the call of a learner. There is one for each: a second call ends the first. */
  const calls = new Map<string, (reason: LiveEnd) => Promise<void>>();

  const answerCall = (ws: WebSocket) => {
    let talk: LiveTalk | null = null;
    let started = false;
    /** Why it is over; a call can end while it is still ringing. */
    let over: LiveEnd | null = null;
    const hangUp = async (reason: LiveEnd) => {
      over ??= reason;
      await talk?.stop(over);
    };
    const send = (message: object) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
    };
    const refuse = (error: string) => {
      send({ type: 'error', error });
      ws.close(1008, error);
    };
    const tooLate = setTimeout(() => refuse('START_EXPECTED'), START_MS);

    const start = async (raw: string) => {
      const parsed = z
        .string()
        .transform((text) => JSON.parse(text) as unknown)
        .pipe(StartMessage)
        .safeParse(raw);
      if (!parsed.success) return refuse('START_EXPECTED');
      const { token, targetAccent, ...request } = parsed.data;
      const user = await kit
        .authenticate(token)
        .then((claims) => kit.loadUser(claims.sub))
        .catch(() => null);
      if (!user) return refuse('SESSION_ENDED');
      await calls.get(user.id)?.('elsewhere');
      calls.set(user.id, hangUp);
      talk = await startLiveTalk({
        kit,
        openVoice,
        user,
        request: { ...request, targetAccent: targetAccent ?? user.targetAccent },
        tell: send,
        play: (pcm) => {
          if (ws.readyState === ws.OPEN) ws.send(pcm, { binary: true });
        },
        onEnd: () => {
          if (calls.get(user.id) === hangUp) calls.delete(user.id);
          ws.close(1000);
        },
      });
      if (over) await talk.stop(over);
    };

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        talk?.onAudio(bytesOf(data));
        return;
      }
      if (!started) {
        started = true;
        clearTimeout(tooLate);
        // The learner's name must stay out of what the AI is told, as in every request
        runWithPiiVault(() => start(bytesOf(data).toString('utf8'))).catch((err: unknown) => {
          console.error('[LiveTalk]', err instanceof Error ? err.message : err);
          refuse('INTERNAL_ERROR');
        });
        return;
      }
      void hangUp('stop'); // the only other message there is
    });
    ws.on('close', () => {
      clearTimeout(tooLate);
      void hangUp('stop');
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
    for (const ws of sockets.clients) ws.terminate();
  });
}

/** The few calls of the Telegram Bot API that Tilora needs. */
export interface TelegramApi {
  /** Returns the HTTP status: 403 means that the learner has blocked the bot. */
  call(method: string, payload: Record<string, unknown>): Promise<number>;
  /** Asks for something and returns it, or `null` when Telegram refuses. */
  ask<T>(method: string, payload?: Record<string, unknown>): Promise<T | null>;
  sendVoice(chatId: number, ogg: Buffer, options: Record<string, unknown>): Promise<number>;
  /** A file somebody sent. It is held in memory only. */
  download(fileId: string): Promise<Buffer>;
}

const REQUEST_MS = 20_000;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** Pauses before asking again. From our server one new connection to Telegram in ten breaks off. */
const RETRY_MS = [150, 500, 1500];
const BROKEN = new Set([
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
]);

/** Whether Telegram was not reached. An answer that only takes long is not asked for twice. */
const isBrokenConnection = (err: unknown): boolean =>
  BROKEN.has(String((err as { cause?: { code?: string } } | null)?.cause?.code));

/** Asks again when the connection breaks: otherwise what the bot says would silently be lost. */
async function reach(ask: () => Promise<Response>): Promise<Response> {
  for (const pause of RETRY_MS) {
    try {
      return await ask();
    } catch (err) {
      if (!isBrokenConnection(err)) throw err;
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
  return ask();
}

export function createTelegramApi(
  token: string,
  fetchFn: typeof fetch = fetch,
  base = 'https://api.telegram.org',
): TelegramApi {
  if (!token.trim()) {
    // No bot is configured: nothing to say, and nowhere to say it
    return {
      call: async () => 0,
      ask: async () => null,
      sendVoice: async () => 0,
      download: () => Promise.reject(new Error('TELEGRAM_BOT_TOKEN kiritilmagan')),
    };
  }
  const post = (method: string, body: FormData | string): Promise<Response> =>
    reach(() =>
      fetchFn(`${base}/bot${token}/${method}`, {
        method: 'POST',
        ...(typeof body === 'string' ? { headers: { 'Content-Type': 'application/json' } } : {}),
        body,
        signal: AbortSignal.timeout(REQUEST_MS),
      }),
    );
  const report = async (method: string, res: Response): Promise<number> => {
    if (!res.ok) {
      const reason = await res.text().catch(() => '');
      console.warn(`[TelegramBot] ${method} (${res.status}): ${reason.slice(0, 200)}`);
    }
    return res.status;
  };

  return {
    call: async (method, payload) => report(method, await post(method, JSON.stringify(payload))),

    ask: async <T>(method: string, payload: Record<string, unknown> = {}) => {
      const res = await post(method, JSON.stringify(payload));
      if (!res.ok) {
        await report(method, res);
        return null;
      }
      return ((await res.json()) as { result: T }).result;
    },

    sendVoice: async (chatId, ogg, options) => {
      const form = new FormData();
      form.append('chat_id', String(chatId));
      form.append('voice', new Blob([new Uint8Array(ogg)], { type: 'audio/ogg' }), 'tilora.ogg');
      for (const [name, value] of Object.entries(options)) {
        form.append(name, typeof value === 'string' ? value : JSON.stringify(value));
      }
      return report('sendVoice', await post('sendVoice', form));
    },

    download: async (fileId) => {
      const res = await post('getFile', JSON.stringify({ file_id: fileId }));
      const found = (await res.json()) as {
        ok: boolean;
        result?: { file_path?: string; file_size?: number };
      };
      const path = found.result?.file_path;
      if (!found.ok || !path) throw new Error('Telegram gave no file');
      if ((found.result?.file_size ?? 0) > MAX_FILE_BYTES) throw new Error('The file is too large');
      const file = await reach(() =>
        fetchFn(`${base}/file/bot${token}/${path}`, { signal: AbortSignal.timeout(REQUEST_MS) }),
      );
      if (!file.ok) throw new Error(`Telegram file HTTP ${file.status}`);
      return Buffer.from(await file.arrayBuffer());
    },
  };
}

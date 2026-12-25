import { afterEach, describe, expect, it, vi } from 'vitest';
import { synthesizeWithFallback, type TtsProviderName } from '../src/integrations/ttsRouter.js';
import { buildApp, type ServerDeps } from '../src/server.js';
import { ClipPieces } from '../src/services/clipPieces.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { UsualVoice } from '../src/services/usualVoice.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const piece = (value: number, seconds = 1) => Buffer.alloc(seconds * 32_000, value);

describe('A clip that is sent while it is spoken', () => {
  it('becomes one WAV file, in order and whatever the order of arrival', () => {
    const clips = new ClipPieces();
    const second = piece(2);
    clips.add('u', 'clip-0001', 1, second);
    clips.add('u', 'clip-0001', 0, piece(9));
    clips.add('u', 'clip-0001', 0, piece(1)); // sent again
    const wav = clips.take('u', 'clip-0001', 2)!;
    expect(wav.subarray(0, 4).toString()).toBe('RIFF');
    expect(wav.readUInt32LE(24)).toBe(16_000);
    expect(wav.readUInt32LE(40)).toBe(64_000);
    expect([wav[44], wav[44 + 32_000]]).toEqual([1, 2]);
    expect(second.every((byte) => byte === 0)).toBe(true); // wiped
    expect(clips.take('u', 'clip-0001', 2)).toBeNull(); // only once
  });

  it('is not used when a piece is missing, and belongs to its owner', () => {
    const clips = new ClipPieces();
    clips.add('u', 'clip-0001', 0, piece(1));
    clips.add('u', 'clip-0001', 2, piece(3));
    expect(clips.take('somebody', 'clip-0001', 1)).toBeNull();
    expect(clips.take('u', 'clip-0001', 3)).toBeNull();
    expect(clips.size).toBe(0);
  });

  it('cannot fill the memory', () => {
    let now = 0;
    const clips = new ClipPieces(100_000, () => now);
    expect(() => clips.add('u', 'clip-0001', 0, Buffer.alloc(3))).toThrow(/buzilgan/);
    clips.add('u', 'clip-0001', 0, piece(1));
    clips.add('u', 'clip-0002', 0, piece(1));
    clips.add('u', 'clip-0003', 0, piece(1)); // the oldest makes room
    expect(clips.size).toBe(2);
    expect(clips.take('u', 'clip-0001', 1)).toBeNull();
    clips.add('v', 'clip-0004', 0, piece(1));
    expect(() => clips.add('w', 'clip-0005', 0, piece(1))).toThrow(/band/);

    now = 91_000;
    clips.sweep();
    expect(clips.size).toBe(0);
    clips.add('w', 'clip-0005', 0, piece(1));
    const long = new ClipPieces();
    for (let i = 0; i < 180; i += 1) long.add('u', 'clip-0001', i, piece(1));
    expect(() => long.add('u', 'clip-0001', 180, piece(1))).toThrow(/uzun/);
    expect(long.size).toBe(0);
  });
});

async function setup(over: Partial<ServerDeps> = {}) {
  const store = new InMemoryTiloraStore();
  const heard: Buffer[] = [];
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeVoiceSec: 500 }),
    analyzeMemoryFn: async () => null,
    measureAudioFn: async (audio) => Math.round((audio.byteLength - 44) / 32_000),
    transcribeFn: async ({ audioBuffer }) => {
      heard.push(Buffer.from(audioBuffer));
      return { provider: 'groq-whisper', transcript: 'I like it here', latencyMs: 1, sessionUuid: 's' };
    },
    generateLlmFn: async (_prompt, _task, options) => {
      const data = options?.systemInstruction?.startsWith('# TALK PARTNER')
        ? { reply: 'Why?', ideas: [] }
        : { reply: 'What rate do you need?', goals_done: [] };
      return {
        provider: 'groq-llama-3.3',
        data: JSON.stringify(data),
        sessionUuid: 's',
        latencyMs: 1,
        attempts: [],
      };
    },
    runDualVoiceCoachFn: async () => {
      throw new Error('nobody analyses here');
    },
    ...over,
  });
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username: 'learner', displayName: 'Dilnoza', password: 'test-password' },
  });
  const { token, user } = res.json();
  const authorization = `Bearer ${token}`;
  const send = (index: number, body: Buffer, id = 'clip-0001') =>
    app.inject({
      method: 'POST',
      url: '/api/v1/clips',
      headers: {
        authorization,
        'content-type': 'application/octet-stream',
        'x-clip-id': id,
        'x-clip-piece': String(index),
      },
      payload: body,
    });
  const ask = (url: string, fields: Record<string, string>) => {
    const mark = 'piece-test';
    const parts = Object.entries(fields).map(
      ([name, value]) =>
        `--${mark}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
    );
    return app.inject({
      method: 'POST',
      url: `/api/v1${url}`,
      headers: { authorization, 'content-type': `multipart/form-data; boundary=${mark}` },
      payload: `${parts.join('')}--${mark}--\r\n`,
    });
  };
  return { app, store, heard, send, ask, userId: user.id as string, authorization };
}

describe('Turns with a clip that is there already', () => {
  for (const [url, fields] of [
    ['/coach/turn', {}],
    ['/chat/voice-turn', { scenarioSlug: 'dispatch-rate-negotiation' }],
  ] as const) {
    it(`${url} hears the whole clip and charges its real length`, async () => {
      const { heard, send, ask } = await setup();
      expect((await send(0, piece(1))).statusCode).toBe(204);
      expect((await send(1, piece(2, 2))).statusCode).toBe(204);
      const res = await ask(url, { ...fields, clipId: 'clip-0001', clipPieces: '2' });
      expect(res.statusCode).toBe(200);
      expect(res.payload).toContain('I like it here');
      expect(heard[0].byteLength).toBe(44 + 3 * 32_000);
      const quota = /"voiceSecRemaining":(\d+)/.exec(res.payload)?.[1];
      expect(Number(quota)).toBe(497);
    });

    it(`${url} asks for the clip again, free of charge, when something is missing`, async () => {
      const { heard, send, ask } = await setup();
      await send(0, piece(1));
      const res = await ask(url, { ...fields, clipId: 'clip-0001', clipPieces: '2' });
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toBe('CLIP_INCOMPLETE');
      expect(heard).toHaveLength(0);
    });
  }

  it('takes pieces only from somebody who is signed in, and only sound', async () => {
    const { app, authorization, send } = await setup();
    const url = '/api/v1/clips';
    const type = { 'content-type': 'application/octet-stream' };
    const named = { ...type, 'x-clip-id': 'clip-0001', 'x-clip-piece': '0' };
    const post = (headers: Record<string, string>, payload: Buffer | string) =>
      app.inject({ method: 'POST', url, headers, payload }).then((res) => res.statusCode);
    expect(await post(named, piece(1))).toBe(401);
    expect(await post({ ...type, authorization }, piece(1))).toBe(400);
    expect(await post({ authorization, 'content-type': 'application/json' }, '{}')).toBe(400);
    expect((await send(0, Buffer.alloc(200 * 1024))).statusCode).toBe(413);
  });
});

describe('Browsers on another domain', () => {
  it('may use every method, and ask for permission only once in a while', async () => {
    const { app } = await setup();
    for (const method of ['POST', 'PATCH', 'DELETE']) {
      const res = await app.inject({
        method: 'OPTIONS',
        url: '/api/v1/clips',
        headers: {
          origin: 'https://app.example',
          'access-control-request-method': method,
          'access-control-request-headers': 'authorization,x-clip-id',
        },
      });
      expect(res.headers['access-control-allow-methods']).toContain(method);
      expect(res.headers['access-control-allow-headers']).toContain('x-clip-id');
      expect(res.headers['access-control-max-age']).toBe('7200');
    }
  });
});

describe('The voice of a talk', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('stays with the service that spoke last, for half an hour', async () => {
    let now = 0;
    const asked: Array<TtsProviderName | undefined> = [];
    let speaking: TtsProviderName = 'kokoro-82m';
    const usual = new UsualVoice(
      async (params) => {
        asked.push(params.preferred);
        return {
          provider: speaking,
          voiceOf: speaking,
          audioBuffer: Buffer.from('x'),
          mimeType: 'audio/wav',
          latencyMs: 1,
        };
      },
      () => now,
    );
    await usual.speakTo('u', { text: 'One.' });
    speaking = 'azure-f0'; // the first one has failed
    await usual.speakTo('u', { text: 'Two.' });
    await usual.speakTo('u', { text: 'Three.' });
    await usual.speakTo('u', { text: 'Four.', speaker: 'man' }); // somebody else
    await usual.speakTo('v', { text: 'Five.' });
    now += 31 * 60_000;
    await usual.speakTo('u', { text: 'Six.' });
    expect(asked).toEqual([undefined, 'kokoro-82m', 'azure-f0', undefined, undefined, undefined]);
  });

  it('is asked first, and the others still take over', async () => {
    const { env } = await import('../src/config/env.js');
    const before = { deepgram: env.DEEPGRAM_API_KEY, kokoro: env.KOKORO_TTS_URL };
    env.DEEPGRAM_API_KEY = 'test';
    env.KOKORO_TTS_URL = 'http://kokoro.test';
    let deepgramWorks = true;
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const host = new URL(String(input)).host;
      asked.push(host);
      if (host.includes('deepgram') && !deepgramWorks) return new Response('no', { status: 400 });
      return new Response(Buffer.alloc(2_000, 1), { headers: { 'content-type': 'audio/wav' } });
    });
    try {
      const say = (text: string) => synthesizeWithFallback({ text, preferred: 'deepgram-aura' });
      const first = await say('A steady voice, please.');
      expect([first.provider, first.voiceOf]).toEqual(['deepgram-aura', 'deepgram-aura']);
      const again = await say('A steady voice, please.');
      expect([again.provider, again.voiceOf]).toEqual(['memory-cache', 'deepgram-aura']);
      deepgramWorks = false;
      expect((await say('And now somebody else.')).voiceOf).toBe('kokoro-82m');
      expect(asked.map((host) => host.split('.').at(-2))).toEqual(['deepgram', 'deepgram', 'kokoro']);
    } finally {
      env.DEEPGRAM_API_KEY = before.deepgram;
      env.KOKORO_TTS_URL = before.kokoro;
    }
  });
});

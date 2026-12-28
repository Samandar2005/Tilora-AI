import { describe, expect, it, vi } from 'vitest';
import { wavOf } from '../src/audio/wavOf.js';
import { buildApp } from '../src/server.js';
import { EarlyEars } from '../src/services/earlyEars.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const nap = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Loud enough to be speech. */
const sound = () => {
  const pcm = Buffer.alloc(16_000);
  for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(i % 40 < 20 ? 9_000 : -9_000, i);
  return pcm;
};

describe('Listening while somebody may still go on', () => {
  const ears = (listen = vi.fn(async () => ' Salom ')) => ({
    listen,
    ear: new EarlyEars(listen, 5),
  });
  const wav = () => wavOf([sound()]);

  it('has heard the clip when it is sent, and wipes its copy', async () => {
    const { ear, listen } = ears();
    const copy = wav();
    ear.paused('u', 'c', 2, () => copy);
    await nap(20);
    expect(await ear.take('u', 'c', 2)).toBe('Salom');
    expect(listen).toHaveBeenCalledTimes(1);
    expect(copy.every((byte) => byte === 0)).toBe(true);
    expect(await ear.take('u', 'c', 2)).toBeNull(); // once
  });

  it('forgets what it heard when they speak on', async () => {
    const { ear } = ears();
    ear.paused('u', 'c', 2, wav);
    await nap(20);
    ear.wentOn('u', 'c', 1); // sent before the pause, and late
    ear.wentOn('u', 'c', 2);
    expect(await ear.take('u', 'c', 2)).toBeNull();
    ear.paused('u', 'c', 2, wav);
    await nap(20);
    expect(await ear.take('u', 'c', 3)).toBeNull(); // the clip is longer than what was heard
  });

  it('does not listen after a breath, to nothing, or again and again', async () => {
    const { ear, listen } = ears();
    ear.paused('u', 'breath', 1, wav);
    ear.wentOn('u', 'breath', 1);
    ear.paused('u', 'missing', 2, () => null);
    ear.paused('u', 'silent', 1, () => wavOf([Buffer.alloc(16_000)]));
    await nap(20);
    expect(listen).not.toHaveBeenCalled();
    for (let i = 1; i < 7; i += 1) {
      ear.paused('u', 'long', i, wav);
      await nap(12);
    }
    expect(listen).toHaveBeenCalledTimes(2);
  });

  it('leaves a clip that nobody understood to the usual way', async () => {
    const { ear } = ears(vi.fn(async () => Promise.reject(new Error('busy'))));
    ear.paused('u', 'c', 1, wav);
    await nap(20);
    expect(await ear.take('u', 'c', 1)).toBeNull();
  });
});

it('answers a line that was written down on its way without listening twice', async () => {
  const store = new InMemoryTiloraStore();
  const transcribe = vi.fn(async () => ({
    provider: 'gemini-transcribe' as const,
    transcript: 'Bugun charchadim',
    latencyMs: 1,
    sessionUuid: 'x',
  }));
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeMateTurns: 1 }),
    transcribeFn: transcribe,
    analyzeMemoryFn: async () => null,
    generateLlmFn: async () => ({
      provider: 'gemini-flash-free',
      data: JSON.stringify({ reply: 'Dam oling', ideas: [], remember: [] }),
      sessionUuid: 'x',
      latencyMs: 1,
      attempts: [],
    }),
  });
  const { token } = (
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'dilnoza_k', displayName: 'Dilnoza', password: 'test-password' },
    })
  ).json();
  const authorization = `Bearer ${token}`;
  const piece = (id: string, more = {}) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/clips',
      headers: {
        authorization,
        'content-type': 'application/octet-stream',
        'x-clip-id': id,
        'x-clip-piece': '0',
        ...more,
      },
      payload: sound(),
    });
  const send = (id: string) => {
    const line = (name: string, value: string) =>
      `--b\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    return app.inject({
      method: 'POST',
      url: '/api/v1/mate/turn',
      headers: { authorization, 'content-type': 'multipart/form-data; boundary=b' },
      payload: `${line('clipId', id)}${line('clipPieces', '1')}--b--\r\n`,
    });
  };
  expect((await piece('clip-0001', { 'x-clip-pause': 'uz' })).statusCode).toBe(204);
  await nap(420);
  expect(transcribe).toHaveBeenCalledTimes(1);
  const turn = await send('clip-0001');
  expect(turn.json()).toMatchObject({ heard: 'Bugun charchadim', reply: 'Dam oling' });
  expect(transcribe).toHaveBeenCalledTimes(1);

  // Whoever has no lines left is not listened to
  await piece('clip-0002', { 'x-clip-pause': 'uz' });
  await nap(420);
  expect(transcribe).toHaveBeenCalledTimes(1);
  await app.close();
});

import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import {
  castOf,
  chosenVoices,
  DEFAULT_SPEAKER,
  SPEAKERS,
  voiceOfPartner,
  voicesIn,
} from '../src/domain/voices.js';
import { azureVoiceTracker, synthesizeWithAzureF0 } from '../src/integrations/azureF0.js';
import { audioProviderCooldown } from '../src/integrations/providerCooldown.js';
import { synthesizeWithFallback } from '../src/integrations/ttsRouter.js';
import { buildApp } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { UsualVoice } from '../src/services/usualVoice.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

type AzureAnswer = { status: number; body?: string } | { closed: true };
const azure = vi.hoisted(() => ({
  /** What Azure answers, one after another; the last one stays. */
  answers: [] as unknown[],
  asked: [] as Array<{ format: string; ssml: string }>,
}));

vi.mock('node:https', async (original) => ({
  ...(await original<typeof import('node:https')>()),
  request: (
    _url: string,
    options: { headers: Record<string, string> },
    onAnswer: (res: EventEmitter & { statusCode: number }) => void,
  ) => {
    const req = Object.assign(new EventEmitter(), {
      reusedSocket: true,
      end: (ssml: string) => {
        azure.asked.push({ format: options.headers['X-Microsoft-OutputFormat'], ssml });
        const answer = (
          azure.answers.length > 1 ? azure.answers.shift() : azure.answers[0]
        ) as AzureAnswer;
        setImmediate(() => {
          if ('closed' in answer) {
            req.emit('error', Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
            return;
          }
          const res = Object.assign(new EventEmitter(), { statusCode: answer.status });
          onAnswer(res);
          res.emit('data', Buffer.from(answer.body ?? ''));
          res.emit('end');
        });
      },
    });
    return req;
  },
}));

const KEYS = [
  'AZURE_SPEECH_KEY',
  'AZURE_SPEECH_REGION',
  'KOKORO_TTS_URL',
  'CLOUDFLARE_R2_ENDPOINT',
  'CLOUDFLARE_R2_BUCKET',
  'CLOUDFLARE_R2_ACCESS_KEY_ID',
  'CLOUDFLARE_R2_SECRET_ACCESS_KEY',
] as const;
const before = Object.fromEntries(KEYS.map((key) => [key, env[key]])) as Record<
  (typeof KEYS)[number],
  string
>;

beforeEach(() => {
  env.AZURE_SPEECH_KEY = 'test';
  env.AZURE_SPEECH_REGION = 'swedencentral';
  azure.answers = [{ status: 200, body: 'hd' }];
  azure.asked = [];
  audioProviderCooldown.clear();
});
afterEach(() => {
  Object.assign(env, before);
  vi.unstubAllGlobals();
});

describe('The voices', () => {
  it('are eight American people and four British ones at every service', () => {
    const count = (accent: 'US' | 'UK', of: (cast: ReturnType<typeof castOf>) => string) =>
      new Set(SPEAKERS.map((speaker) => of(castOf(accent, speaker)))).size;
    for (const [accent, people] of [
      ['US', 8],
      ['UK', 4],
    ] as const) {
      expect(count(accent, (cast) => cast.hd[0])).toBe(people);
      expect(count(accent, (cast) => cast.even[0])).toBe(people);
      expect(count(accent, (cast) => cast.edge ?? cast.even[0])).toBe(people);
      expect(count(accent, (cast) => cast.kokoro)).toBe(people);
      expect(count(accent, (cast) => cast.deepgram)).toBe(people);
      expect(count(accent, (cast) => cast.gemini)).toBe(people);
      for (const speaker of SPEAKERS) {
        const { hd, even } = castOf(accent, speaker);
        expect(hd[0]).toMatch(accent === 'US' ? /^en-US-\w+:DragonHD/ : /^en-GB-\w+:DragonHD/);
        // The one who reads slowly is the same person
        expect(even[0]).toContain(hd[0].split(':')[0]);
      }
    }
  });

  it('can be chosen in both accents, each once, with words for how they sound', () => {
    for (const [accent, people] of [
      ['US', 8],
      ['UK', 4],
    ] as const) {
      const voices = voicesIn(accent);
      expect(voices).toHaveLength(people);
      expect(voices.flatMap((voice) => voice.speakers).sort()).toEqual([...SPEAKERS].sort());
      for (const lang of ['uz_latn', 'uz_cyrl', 'ru', 'en'] as const) {
        expect(new Set(voices.map((voice) => voice.about[lang])).size).toBe(people);
      }
      for (const { about } of voices) {
        expect(`${about.uz_cyrl}${about.ru}`).not.toMatch(/[a-z]/i);
        expect(about.uz_latn).not.toMatch(/['`]/); // the letters o‘ and g‘ have a sign of their own
      }
    }
  });

  it('stay those of a woman or a man, whatever is stored', () => {
    const emma = { id: 'emma', speaker: 'woman' } as const;
    expect(voiceOfPartner(emma, {})).toBe('woman');
    expect(voiceOfPartner(emma, { emma: 'woman3', jack: 'man4' })).toBe('woman3');
    expect(voiceOfPartner(emma, { emma: 'man3' })).toBe('woman');
    expect(chosenVoices({ emma: 'woman3', reader: 'robot', leo: 7 })).toEqual({ emma: 'woman3' });
    expect(chosenVoices(null)).toEqual({});
    expect(chosenVoices('man')).toEqual({});
  });
});

describe('Azure', () => {
  const read = (more: object = {}) =>
    synthesizeWithAzureF0({ text: 'Tea & bread?', targetAccent: 'US', ...more });

  it('reads with the HD voice, at a pace a learner can follow, into a small file', async () => {
    expect((await read()).toString()).toBe('hd');
    const [{ format, ssml }] = azure.asked;
    expect(format).toContain('mp3');
    expect(ssml).toContain("name='en-US-Ava:DragonHDLatestNeural'");
    expect(ssml).toContain("rate='-12%'");
    expect(ssml).toContain('Tea &amp; bread?');
  });

  it('reads slowly with the voice that can, and that is the same person', async () => {
    await read({ speed: 0.75, speaker: 'man' });
    expect(azure.asked).toHaveLength(1);
    expect(azure.asked[0].ssml).toContain("name='en-US-AndrewNeural'");
    expect(azure.asked[0].ssml).toContain("rate='-40%'");
  });

  it('takes the ordinary voice where the region has no HD ones', async () => {
    azure.answers = [{ status: 400 }, { status: 200, body: 'even' }];
    expect((await read({ targetAccent: 'UK' })).toString()).toBe('even');
    expect(azure.asked[1].ssml).toContain("name='en-GB-AdaMultilingualNeural'");
  });

  it('asks once more when the kept connection was closed, but not when it is refused', async () => {
    azure.answers = [{ closed: true }, { status: 200, body: 'hd' }];
    expect((await read()).toString()).toBe('hd');
    azure.answers = [{ status: 429 }];
    azure.asked = [];
    await expect(read()).rejects.toMatchObject({ status: 429 });
    expect(azure.asked).toHaveLength(1);
  });
});

describe('Who speaks', () => {
  /** Our own voice service, which has only the free voices. */
  const withOwnService = () => {
    env.KOKORO_TTS_URL = 'http://kokoro.test';
    const asked: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      asked.push(JSON.parse(String(init.body)));
      return new Response('free', {
        headers: { 'content-type': 'audio/mpeg', 'x-tts-engine': 'edge-neural' },
      });
    });
    return asked;
  };

  it('is Azure first; the same person stands in, and Azure is asked again', async () => {
    const free = withOwnService();
    const usual = new UsualVoice(synthesizeWithFallback);
    expect(await usual.speakTo('u', { text: 'One line.' })).toMatchObject({
      provider: 'azure-f0',
      mimeType: 'audio/mpeg',
    });
    azure.answers = [{ status: 429 }];
    expect(await usual.speakTo('u', { text: 'Two lines.' })).toMatchObject({
      provider: 'kokoro-82m',
      voiceOf: 'azure-f0',
    });
    expect(free).toEqual([
      expect.objectContaining({
        voice: 'af_heart',
        edge_voice: 'en-US-AvaNeural',
        edge_pace: -10,
      }),
    ]);
    azure.answers = [{ status: 200, body: 'hd' }];
    expect((await usual.speakTo('u', { text: 'Three lines.' })).provider).toBe('azure-f0');
  });

  it('goes on being somebody else who has taken over', async () => {
    const free = withOwnService();
    const usual = new UsualVoice(synthesizeWithFallback);
    azure.answers = [{ status: 429 }];
    await usual.speakTo('u', { text: 'First.', speaker: 'woman2' });
    azure.answers = [{ status: 200, body: 'hd' }];
    const next = await usual.speakTo('u', { text: 'Second.', speaker: 'woman2' });
    expect(next.provider).toBe('kokoro-82m');
    expect(free[1]).toMatchObject({ edge_voice: 'en-US-MichelleNeural', edge_pace: 0 });
  });

  it('is kept for good only when it is the first choice', async () => {
    env.CLOUDFLARE_R2_ENDPOINT = 'https://r2.test';
    env.CLOUDFLARE_R2_BUCKET = 'tilora';
    env.CLOUDFLARE_R2_ACCESS_KEY_ID = 'id';
    env.CLOUDFLARE_R2_SECRET_ACCESS_KEY = 'secret';
    env.KOKORO_TTS_URL = 'http://kokoro.test';
    const files = new Map<string, { body: BodyInit; type: string }>();
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (!url.startsWith('https://r2.test')) return new Response('somebody else');
      if (init.method === 'PUT') {
        const type = new Headers(init.headers).get('content-type') ?? '';
        files.set(url, { body: init.body!, type });
        return new Response('');
      }
      const file = files.get(url);
      return file
        ? new Response(file.body, { headers: { 'content-type': file.type } })
        : new Response('', { status: 404 });
    });
    const say = (text: string, more: object = {}) =>
      synthesizeWithFallback({ text, cacheStatic: true, ...more });

    expect((await say('A word to keep.')).provider).toBe('azure-f0');
    expect(files.size).toBe(1);
    // As after a restart: the memory of the server is full of other lines
    for (let i = 0; i < 120; i += 1) await synthesizeWithFallback({ text: `Line number ${i}.` });
    azure.asked = [];
    const again = await say('A word to keep.');
    expect(again).toMatchObject({ provider: 'r2-cache', mimeType: 'audio/mpeg' });
    expect(again.audioBuffer.toString()).toBe('hd');
    expect(azure.asked).toHaveLength(0);

    await say('A word to keep.', { speed: 0.75 });
    await say('A word to keep.', { speaker: 'man' });
    expect(files.size).toBe(3);
    azure.answers = [{ status: 500 }];
    expect((await say('Said by a stand-in.')).provider).toBe('kokoro-82m');
    expect(files.size).toBe(3);
  });

  it('is somebody else once Azure has read its share of the month', async () => {
    withOwnService();
    azureVoiceTracker.recordUsage(env.AZURE_TTS_MONTHLY_CHARS);
    const { provider } = await synthesizeWithFallback({ text: 'No more free letters.' });
    expect(provider).toBe('kokoro-82m');
    expect(azure.asked).toHaveLength(0);
  });
});

describe('Choosing a voice', () => {
  const setup = async () => {
    const store = new InMemoryTiloraStore();
    const spoken: Array<string | undefined> = [];
    const app = await buildApp({
      store,
      quotaGuard: new QuotaGuard(store),
      analyzeMemoryFn: async () => null,
      synthesizeFn: async ({ speaker }) => {
        spoken.push(speaker);
        return {
          provider: 'azure-f0',
          audioBuffer: Buffer.from('x'),
          mimeType: 'audio/mpeg',
          latencyMs: 1,
        };
      },
    });
    const { token } = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { username: 'learner', displayName: 'Dilnoza', password: 'test-password' },
      })
    ).json();
    const ask = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
      app.inject({
        method,
        url: `/api/v1${url}`,
        headers: { authorization: `Bearer ${token}` },
        payload,
      });
    const choose = (voices: object) => ask('PATCH', '/account/profile', { voices });
    const partnerVoices = async () =>
      Object.fromEntries(
        (await ask('GET', '/partners'))
          .json()
          .partners.map((it: { id: string; speaker: string }) => [it.id, it.speaker]),
      );
    return { app, ask, choose, partnerVoices, spoken };
  };

  it('shows what there is in the accent of the learner', async () => {
    const { app, ask } = await setup();
    const listed = async (url: string) => (await ask('GET', url)).json().voices;
    expect(await listed('/voices')).toHaveLength(8);
    expect((await listed('/voices?accent=UK'))[0]).toMatchObject({
      speakers: ['woman', 'woman3'],
      about: { en: 'Calm and clear' },
    });
    expect((await ask('GET', '/voices?accent=AU')).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/v1/voices' })).statusCode).toBe(401);
  });

  it('gives a partner another voice, and the others keep theirs', async () => {
    const { choose, partnerVoices, ask } = await setup();
    expect(await partnerVoices()).toEqual({
      emma: 'woman',
      jack: 'man',
      grace: 'woman2',
      leo: 'man2',
    });
    expect((await choose({ emma: 'woman3' })).json().user.voices).toEqual({ emma: 'woman3' });
    await choose({ jack: 'man4', leo: 'woman4' }); // Leo is not a woman
    expect(await partnerVoices()).toEqual({
      emma: 'woman3',
      jack: 'man4',
      grace: 'woman2',
      leo: 'man2',
    });
    expect((await ask('PATCH', '/account/profile', { uiLang: 'ru' })).json().user).toMatchObject({
      uiLang: 'ru',
      voices: { emma: 'woman3', jack: 'man4' },
    });
    for (const wrong of [{ emma: 'robot' }, { nobody: 'man' }]) {
      expect((await choose(wrong)).statusCode).toBe(400);
    }
  });

  it('decides who reads words and sentences', async () => {
    const { ask, choose, spoken } = await setup();
    const read = (more: object = {}) => ask('POST', '/tts/speak', { text: 'think', ...more });
    await read();
    await choose({ reader: 'man3' });
    expect((await read()).statusCode).toBe(200);
    await read({ speaker: 'woman4' }); // somebody in particular
    expect(spoken).toEqual([DEFAULT_SPEAKER, 'man3', 'woman4']);
  });
});

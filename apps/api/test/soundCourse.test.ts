import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { UZBEK_L1_RULES } from '../src/domain/phonetics.js';
import {
  getSoundCourse,
  passedSteps,
  plainText,
  rateSound,
  trainedWords,
  withResult,
} from '../src/domain/soundCourse.js';
import { castOf, SPEAKERS } from '../src/domain/voices.js';
import type { MeasuredSounds } from '../src/integrations/accentAnalyzer.js';
import type { MeasuredWord } from '../src/integrations/azureF0.js';
import { audioProviderCooldown } from '../src/integrations/providerCooldown.js';
import { synthesizeWithFallback } from '../src/integrations/ttsRouter.js';
import type { GenerateOptions } from '../src/integrations/zeroBudgetRouter.js';
import { buildApp } from '../src/server.js';
import { getTashkentDateKey, QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

/** A 16 kHz clip with a tone, or silence with `loudness` 0. */
function clip(seconds = 3, loudness = 8_000): Buffer {
  const samples = seconds * 16_000;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16_000, 24);
  wav.writeUInt32LE(32_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i += 1) {
    wav.writeInt16LE(Math.round(Math.sin(i / 12) * loudness), 44 + i * 2);
  }
  return wav;
}

const heardWord = (
  word: string,
  sounds: Array<[ruleId: number | null, score: number, heard?: string]> = [],
  over: Partial<MeasuredWord> = {},
): MeasuredWord => ({
  word,
  score: 90,
  skipped: false,
  sounds: sounds.map(([ruleId, score, heard]) => ({
    sound: 'x',
    ruleId,
    score,
    heard: heard ?? null,
  })),
  ...over,
});

afterEach(() => {
  vi.unstubAllGlobals();
  audioProviderCooldown.clear();
});

describe('Sound courses', () => {
  it('exist for all twelve sounds, with everything the five steps need', () => {
    for (const { id } of UZBEK_L1_RULES) {
      const course = getSoundCourse(id)!;
      expect(course.pairs, `sound ${id}`).toHaveLength(10);
      expect(new Set(course.pairs.map(String)).size).toBe(10);
      for (const [a, b] of course.pairs) {
        expect(a.trim()).toBe(a);
        expect(a.toLowerCase()).not.toBe(b.toLowerCase());
      }
      expect(new Set(course.words).size).toBe(10);
      expect(course.sentences).toHaveLength(3);
      expect(course.questions).toHaveLength(3);
      for (const word of course.words) expect(trainedWords(word).size, word).toBe(1);
      for (const sentence of course.sentences) {
        expect(trainedWords(sentence).size, sentence).toBeGreaterThanOrEqual(3);
        expect(plainText(sentence)).toMatch(/^[A-Z][A-Za-z',. ?]+[.?]$/);
      }
      for (const marked of [...course.words, ...course.sentences]) {
        expect(marked.replace(/\{[a-zA-Z]{1,5}\}/g, ''), marked).not.toMatch(/[{}]/);
      }
    }
    expect(getSoundCourse(13)).toBeUndefined();
  });

  it('rate the practised sound and nothing else', () => {
    const { words, score } = rateSound(
      [
        heardWord('I'),
        heardWord('think', [[1, 40, 's'], [10, 20]]),
        heardWord('three', [[1, 90]]),
        heardWord('months', [], { score: 0, skipped: true }),
        heardWord('ago', [], { score: 0, skipped: true }),
      ],
      1,
      trainedWords('I {th}ink {th}ree mon{th}s ago'),
    ); // prettier-ignore
    expect(words.map((w) => w.score)).toEqual([null, 40, 90, 0, null]);
    expect(words[1].heard).toBe('s');
    expect(score).toBe(43);
  });

  it('rate stress by the whole word, and free speech by whatever has the sound', () => {
    const long = [heardWord('the', [[2, 30]]), heardWord('developer', [[12, 20]], { score: 66 })];
    expect(rateSound(long, 11, trainedWords('the de{vel}oper')).score).toBe(66);
    expect(rateSound(long, 11).score).toBe(66);
    expect(rateSound([heardWord('water', [[3, 71]]), heardWord('cold')], 3).score).toBe(71);
    expect(rateSound([heardWord('cold')], 3)).toMatchObject({ score: null });
    // A listener that names no sounds still rates the words
    expect(rateSound([heardWord('think', [], { score: 58 })], 1, new Set(['think'])).score).toBe(
      58,
    );
  });

  it('keep the best result and tell what is passed', () => {
    const best = withResult(withResult({ listen: 100 }, 'tell', 88), 'tell', 50);
    expect(best).toEqual({ listen: 100, tell: 88 });
    expect(passedSteps({ ...best, word: 74, sentence: 70, talk: 64 })).toEqual([
      'listen',
      'tell',
      'sentence',
    ]);
  });
});

async function setup(
  over: {
    measure?: () => Promise<MeasuredSounds>;
    transcript?: string;
    check?: object;
    voiceSec?: number;
    seconds?: number;
  } = {},
) {
  const store = new InMemoryTiloraStore();
  const measureSounds = vi.fn(
    over.measure ??
      (async () => ({
        words: [heardWord('think', [[1, 92]]), heardWord('three', [[1, 80]])],
        sounds: [
          { ruleId: 1, score: 92 },
          { ruleId: 1, score: 80 },
        ],
        provider: 'azure-f0',
      })),
  );
  const generate = vi.fn(async (_prompt: string, _task: string, options?: GenerateOptions) => {
    const data = JSON.stringify(
      over.check ?? {
        uses_word: true,
        correct: 'This bus is very reliable.',
        mistakes: [],
        natural: null,
        comment: 'So‘z o‘rnida.',
      },
    );
    if (options?.validateOutput && !options.validateOutput(data))
      throw new Error('no provider left');
    return {
      provider: 'groq-llama-3.3' as const,
      data,
      sessionUuid: 's',
      latencyMs: 1,
      attempts: [],
    };
  });
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeVoiceSec: over.voiceSec ?? 500 }),
    generateLlmFn: generate,
    analyzeMemoryFn: async () => null,
    measureAudioFn: async () => over.seconds ?? 7,
    transcribeFn: async () => ({
      provider: 'groq-whisper',
      transcript: over.transcript ?? 'I think about three things',
      latencyMs: 1,
      sessionUuid: 's',
    }),
    measureSoundsFn: measureSounds,
  });
  const joined = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username: 'learner', displayName: 'Dilnoza', password: 'test-password' },
  });
  const { token, user } = joined.json();
  const headers = { authorization: `Bearer ${token}` };
  const ask = (method: 'GET' | 'POST', url: string, payload?: object) =>
    app.inject({ method, url: `/api/v1${url}`, headers, payload });
  const send = (url: string, audio: Buffer, fields: Record<string, string> = {}) => {
    const boundary = 'tilora-test';
    const text = Object.entries(fields)
      .map(
        ([name, value]) =>
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      )
      .join('');
    const file = `--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n`;
    return app.inject({
      method: 'POST',
      url: `/api/v1${url}`,
      headers: { ...headers, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([
        Buffer.from(text + file),
        audio,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
  };
  const usage = () => store.getDailyQuota(user.id, getTashkentDateKey());
  return { app, store, userId: user.id as string, ask, send, usage, measureSounds, generate };
}

describe('Taking a course', () => {
  it('goes from the ear to free speech', async () => {
    const { ask, send, store, userId, usage, measureSounds } = await setup();
    const opened = (await ask('GET', '/sounds/1/course')).json();
    expect(opened.course.pairs[0]).toEqual(['think', 'sink']);
    expect(opened.progress).toEqual({ best: {}, passed: [] });

    await ask('POST', '/sounds/1/steps', { step: 'listen', score: 100 });
    const told = await ask('POST', '/sounds/1/steps', { step: 'tell', score: 88 });
    expect(told.json().progress.passed).toEqual(['listen', 'tell']);
    expect((await usage()).voiceSecUsed).toBe(0);

    const words = (await send('/sounds/1/say', clip(), { step: 'word', items: '0,1' })).json();
    expect(measureSounds).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: 'think. three', isTranscript: false }),
    );
    expect(words).toMatchObject({ score: 86, isPassed: true, heard: '' });
    expect(words.words).toHaveLength(2);
    expect(words.quota.voiceSecUsed).toBe(7);

    await send('/sounds/1/say', clip(), { step: 'sentence', items: '0' });
    expect(measureSounds).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: 'I think the third month was the warmest.' }),
    );
    const talk = (await send('/sounds/1/say', clip(), { step: 'talk', items: '2' })).json();
    expect(measureSounds).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: 'I think about three things', isTranscript: true }),
    );
    expect(talk).toMatchObject({ heard: 'I think about three things', isPassed: true });
    expect(talk.progress.passed).toEqual(['listen', 'tell', 'word', 'sentence', 'talk']);

    const rules = (await ask('GET', '/phonetics/rules')).json();
    expect(rules.courses).toEqual([{ ruleId: 1, passed: talk.progress.passed }]);
    expect(rules.stats[0]).toMatchObject({ ruleId: 1, attempts: 3 });
    expect((await store.getUserById(userId))?.currentStreak).toBe(1);
  });

  it('counts as the sound step of the day', async () => {
    const { ask } = await setup();
    const step = async () =>
      (await ask('GET', '/plan/today'))
        .json()
        .steps.find((s: { kind: string }) => s.kind === 'sound');
    expect(await step()).toMatchObject({ done: false });
    await ask('POST', '/sounds/3/steps', { step: 'listen', score: 100 });
    expect(await step()).toMatchObject({ done: true });
  });

  it('says so when the answer does not have the sound in it', async () => {
    const { send } = await setup({
      transcript: 'my job is good and easy',
      measure: async () => ({ words: [heardWord('job')], sounds: [], provider: 'azure-f0' }),
    });
    const res = (await send('/sounds/1/say', clip(), { step: 'talk', items: '0' })).json();
    expect(res).toMatchObject({ score: null, isPassed: false });
    expect(res.progress.passed).toEqual([]);
  });

  it('charges nothing for silence, a bad request or a listener that is away', async () => {
    const { send, ask, usage, measureSounds } = await setup({
      measure: async () => {
        throw Object.assign(new Error('away'), {
          statusCode: 503,
          publicCode: 'PRONUNCIATION_UNAVAILABLE',
        });
      },
    });
    const silent = await send('/sounds/1/say', clip(3, 0), { step: 'word', items: '0' });
    expect(silent.statusCode).toBe(422);
    expect((await send('/sounds/1/say', clip(), { step: 'word', items: '99' })).statusCode).toBe(
      400,
    );
    expect((await send('/sounds/1/say', clip(), { step: 'listen', items: '0' })).statusCode).toBe(
      400,
    );
    expect((await ask('GET', '/sounds/40/course')).statusCode).toBe(404);
    expect(measureSounds).not.toHaveBeenCalled();
    const away = await send('/sounds/1/say', clip(), { step: 'word', items: '0' });
    expect(away.json().error).toBe('PRONUNCIATION_UNAVAILABLE');
    expect((await usage()).voiceSecUsed).toBe(0);
  });

  it('refuses short answers, long clips, and more than the day allows', async () => {
    const short = await setup({ transcript: 'I think' });
    const res = await short.send('/sounds/1/say', clip(), { step: 'talk', items: '0' });
    expect([res.statusCode, res.json().error]).toEqual([422, 'ANSWER_TOO_SHORT']);
    expect((await short.usage()).voiceSecUsed).toBe(0);
    const long = await setup({ seconds: 25 });
    expect(
      (await long.send('/sounds/1/say', clip(), { step: 'word', items: '0' })).statusCode,
    ).toBe(413);
    const used = await setup({ voiceSec: 7 });
    expect(
      (await used.send('/sounds/1/say', clip(), { step: 'word', items: '0' })).statusCode,
    ).toBe(200);
    expect(
      (await used.send('/sounds/1/say', clip(), { step: 'word', items: '0' })).statusCode,
    ).toBe(429);
  });
});

describe('A sentence with an own word', () => {
  const addWord = async (ask: Awaited<ReturnType<typeof setup>>['ask']) =>
    (await ask('POST', '/vocab/words', { text: 'reliable', meaning: 'ishonchli' })).json().word;

  it('is checked, counted and kept', async () => {
    const { ask, store, userId, generate, usage } = await setup();
    const word = await addWord(ask);
    expect(word).toMatchObject({ source: 'own', ownSentence: null });
    const res = await ask('POST', `/vocab/words/${word.id}/sentence`, {
      text: 'This bus is very reliable.',
    });
    expect(res.json()).toMatchObject({
      said: 'This bus is very reliable.',
      check: { usesWord: true, isRight: true, mistakes: [], natural: null },
      word: { ownSentence: 'This bus is very reliable.', usageCountInChat: 1 },
    });
    expect(generate.mock.calls[0][0]).toContain('"""reliable""" (ishonchli)');
    expect((await usage()).textTurnsUsed).toBe(1);
    expect((await store.getVocabWordById(userId, word.id))?.examplesJson).toEqual(
      word.examplesJson,
    );
  });

  it('is put right, and the mistake goes into the notebook', async () => {
    const { ask, send, store, userId, usage } = await setup({
      transcript: 'My brother are very reliable person',
      check: {
        uses_word: true,
        correct: 'My brother is a very reliable person.',
        mistakes: [
          { said: 'brother are', correct: 'brother is', why: 'birlik', kind: 'grammar' },
          { said: 'never said', correct: 'x', why: '', kind: 'word' },
        ],
        natural: 'You can always rely on my brother.',
        comment: 'So‘z o‘rnida.',
      },
    });
    const word = await addWord(ask);
    const res = (await send(`/vocab/words/${word.id}/sentence`, clip())).json();
    expect(res.check).toMatchObject({
      isRight: false,
      correct: 'My brother is a very reliable person.',
      mistakes: [{ said: 'brother are' }],
      natural: 'You can always rely on my brother.',
    });
    expect(res.word.ownSentence).toBe('My brother is a very reliable person.');
    expect((await store.listMistakes(userId))[0]).toMatchObject({
      said: 'brother are',
      source: 'sentence',
    });
    expect((await usage()).voiceSecUsed).toBe(7);
  });

  it('is not counted when the word is missing or means something else', async () => {
    const { ask } = await setup({
      check: {
        uses_word: false,
        correct: 'I am a reliable friend.',
        mistakes: [],
        natural: null,
        comment: 'Boshqa ma’no.',
      },
    });
    const word = await addWord(ask);
    const res = (
      await ask('POST', `/vocab/words/${word.id}/sentence`, { text: 'I like this bus a lot' })
    ).json();
    expect(res.check).toMatchObject({ usesWord: false, isRight: false });
    expect(res.word).toMatchObject({ ownSentence: null, usageCountInChat: 0 });
  });

  it('must be a sentence about a word that exists', async () => {
    const { ask, usage } = await setup();
    const word = await addWord(ask);
    expect(
      (await ask('POST', `/vocab/words/${word.id}/sentence`, { text: 'reliable bus' })).statusCode,
    ).toBe(422);
    expect(
      (await ask('POST', '/vocab/words/nope/sentence', { text: 'I am here now' })).statusCode,
    ).toBe(404);
    expect((await usage()).textTurnsUsed).toBe(0);
  });
});

describe('Speakers', () => {
  it('are four different people at every service', () => {
    for (const accent of ['US', 'UK'] as const) {
      for (const service of ['kokoro', 'azure', 'deepgram', 'gemini'] as const) {
        expect(new Set(SPEAKERS.map((speaker) => castOf(accent, speaker)[service])).size).toBe(4);
      }
    }
  });

  it('are passed on and cached apart', async () => {
    const before = env.KOKORO_TTS_URL;
    env.KOKORO_TTS_URL = 'http://kokoro.test';
    const voices: string[] = [];
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
      voices.push(JSON.parse(String(init.body)).voice);
      return Promise.resolve(new Response('RIFF'));
    });
    const text = `ship ${Date.now()}`;
    await synthesizeWithFallback({ text });
    await synthesizeWithFallback({ text, speaker: 'man' });
    await synthesizeWithFallback({ text, speaker: 'man' });
    await synthesizeWithFallback({ text, speaker: 'woman2', targetAccent: 'UK' });
    env.KOKORO_TTS_URL = before;
    expect(voices).toEqual(['af_heart', 'am_michael', 'bf_isabella']);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { levelAbove, levelBelow } from '../src/domain/levelGuide.js';
import { LiveVoiceAnalysisSchema } from '../src/integrations/liveVoiceCoach.js';
import { audioProviderCooldown } from '../src/integrations/providerCooldown.js';
import { transcribeWithFallback, UZBEK_ORDER } from '../src/integrations/sttRouter.js';
import { ownLanguageOf } from '../src/integrations/talkHelper.js';
import type { GenerateOptions } from '../src/integrations/zeroBudgetRouter.js';
import { buildApp } from '../src/server.js';
import { getTashkentDateKey, QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const LINE = 'I had to put off my trip, unfortunately. Are you travelling anywhere this winter?';
const UZBEK = 'Men ertaga kela olmayman';
const PHRASES = ['I can’t come tomorrow.', 'I won’t be able to make it tomorrow.'];

const ANSWERS: Record<string, object> = {
  '# TALK OPENING': { opening: LINE, ideas: [] },
  '# TALK PARTNER': { reply: 'I see. That happens.', ideas: [] },
  '# HOW TO SAY': { phrases: [...PHRASES, 'A third one.'], note: 'can’t = cannot' },
  '# SAY IT SIMPLER': {
    simple: 'I cannot go on my trip now. Will you travel this winter?',
    meaning: 'Safarimni qoldirishga to‘g‘ri keldi. Bu qish biror joyga borasizmi?',
    words: [
      { english: 'put off', meaning: 'kechiktirmoq' },
      { english: 'postpone', meaning: 'not in the line' },
    ],
  },
};

async function setup(over: { helps?: number; heard?: () => string } = {}) {
  const store = new InMemoryTiloraStore();
  const answers: Record<string, object | null> = { ...ANSWERS };
  const llm = vi.fn(async (_prompt: string, _task: string, options?: GenerateOptions) => {
    const system = options?.systemInstruction ?? '';
    const answer = Object.entries(answers).find(([title]) => system.startsWith(title))?.[1];
    const data = JSON.stringify(answer ?? {});
    if (!options?.validateOutput?.(data)) throw new Error('no provider left');
    return { provider: 'groq-llama-3.3' as const, data, sessionUuid: 's', latencyMs: 1, attempts: [] };
  }); // prettier-ignore
  const transcribe = vi.fn(async (_params: Parameters<typeof transcribeWithFallback>[0]) => ({
    provider: 'gemini-transcribe' as const,
    transcript: over.heard ? over.heard() : UZBEK,
    latencyMs: 1,
    sessionUuid: 's',
  }));
  const clip = { seconds: 6 };
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeVocabAi: over.helps ?? 40 }),
    generateLlmFn: llm,
    transcribeFn: transcribe,
    measureAudioFn: async () => clip.seconds,
    analyzeMemoryFn: async () => null,
    runDualVoiceCoachFn: async ({ textInput = '' }) => ({
      analysis: LiveVoiceAnalysisSchema.parse({
        heard_transcript: textInput,
        estimated_cefr: 'C1',
        words: [],
        mistakes: [],
      }),
      uzbekFeedbackAudioBase64: '',
      uzbekFeedbackMimeType: 'audio/wav',
      englishDemoAudioBase64: '',
      englishDemoMimeType: 'audio/wav',
      providers: { analyzer: 'test', feedbackTts: 'none', englishDemoTts: 'none' },
      sessionUuid: 's',
      latencyMs: 1,
    }),
  });
  const join = async (username: string) => {
    const { token, user } = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { username, displayName: 'Dilnoza', password: 'test-password' },
      })
    ).json();
    const headers = { authorization: `Bearer ${token}` };
    return {
      id: user.id as string,
      headers,
      ask: (url: string, payload: object) =>
        app.inject({ method: 'POST', url: `/api/v1/coach${url}`, headers, payload }),
    };
  };
  const learner = await join('learner');
  const { thread, turnId } = (await learner.ask('/open', {})).json();
  const threadId = thread.id as string;
  const lastTurn = async () => (await store.getChatThread(learner.id, threadId))!.turnsJson.at(-1)!;
  const used = async () => {
    const day = await store.getDailyQuota(learner.id, getTashkentDateKey());
    return { helps: day.vocabAiUsed - 1, voice: day.voiceSecUsed, texts: day.textTurnsUsed };
  };
  /** Asks aloud, as a client that sends the clip with the request. */
  const askAloud = (sound: Buffer) => {
    const boundary = 'x-clip';
    const part = (head: string) =>
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; ${head}\r\n\r\n`);
    return app.inject({
      method: 'POST',
      url: '/api/v1/coach/how-to-say',
      headers: {
        ...learner.headers,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: Buffer.concat([
        part('name="threadId"'),
        Buffer.from(`${threadId}\r\n`),
        part('name="audio"; filename="clip.wav"\r\nContent-Type: audio/wav'),
        sound,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
  };
  const systemOf = (title: string) =>
    llm.mock.calls
      .map((call) => call[2]?.systemInstruction ?? '')
      .filter((it) => it.startsWith(title));
  return {
    app, store, answers, llm, transcribe, clip, learner, join, threadId, turnId: turnId as string,
    lastTurn, used, askAloud, systemOf,
  }; // prettier-ignore
}

describe('How do I say this?', () => {
  it('gives two ways to say what was asked aloud, and costs no talking time', async () => {
    const { askAloud, transcribe, used, lastTurn, llm, systemOf } = await setup();
    const res = await askAloud(Buffer.alloc(4_000, 1));
    expect(res.statusCode, res.payload).toBe(200);
    expect(res.json()).toEqual({
      heard: UZBEK,
      phrases: [
        { label_localized: 'Oson', english: PHRASES[0], level: 'A2' },
        { label_localized: 'Tabiiyroq', english: PHRASES[1], level: 'B1' },
      ],
      note: 'can’t = cannot',
    });
    expect(transcribe.mock.calls[0][0]).toMatchObject({ language: 'uz' });
    expect(transcribe.mock.calls[0][0].audioBuffer.every((byte) => byte === 0)).toBe(true); // wiped
    expect(await used()).toEqual({ helps: 1, voice: 0, texts: 0 });
    expect((await lastTurn()).givenPhrases).toEqual(PHRASES);
    const [prompt, , options] = llm.mock.calls.at(-1)!;
    expect(prompt).toContain(LINE);
    expect(prompt).toContain(UZBEK);
    expect(options?.systemInstruction).toContain('in Uzbek');
    expect(systemOf('# HOW TO SAY')[0]).toContain('CEFR A2');
  });

  it('counts a long question as more than one help', async () => {
    const { askAloud, clip, used } = await setup();
    clip.seconds = 45;
    await askAloud(Buffer.alloc(100, 1));
    expect((await used()).helps).toBe(3);
  });

  it('takes a typed question, also in Russian', async () => {
    const { learner, transcribe, threadId, systemOf } = await setup();
    const res = await learner.ask('/how-to-say', { threadId, text: ' Я не смогу ', uiLang: 'ru' });
    expect(res.json()).toMatchObject({
      heard: 'Я не смогу',
      phrases: [{ label_localized: 'Проще' }, {}],
    });
    expect(transcribe).not.toHaveBeenCalled();
    expect(systemOf('# HOW TO SAY')[0]).toContain('in Russian');
    expect((await learner.ask('/how-to-say', { threadId, text: '  ' })).statusCode).toBe(400);
    expect(ownLanguageOf('ru')).toBe('ru');
    expect(ownLanguageOf('en')).toBe('uz');
  });

  it('does not take a phrase it gave for the learner’s own English', async () => {
    const { learner, store, threadId } = await setup();
    const scoreOf = async () => (await store.getUserById(learner.id))!.cefrScore;
    const before = await scoreOf();
    await learner.ask('/how-to-say', { threadId, text: UZBEK });
    await learner.ask('/turn', { threadId, textInput: PHRASES[1] });
    expect(await scoreOf()).toBe(before);
    await learner.ask('/turn', {
      threadId,
      textInput: 'My uncle has invited all of us to his house',
    });
    expect(await scoreOf()).toBeGreaterThan(before);
  });

  it('says so when it cannot hear, hears nothing, or makes no sense of it, and takes nothing', async () => {
    let heard = '';
    const { askAloud, transcribe, answers, learner, threadId, used, lastTurn } = await setup({
      heard: () => heard,
    });
    expect((await askAloud(Buffer.alloc(100, 1))).statusCode).toBe(422);
    transcribe.mockRejectedValueOnce(new Error('nobody takes Uzbek'));
    const deaf = await askAloud(Buffer.alloc(100, 1));
    expect([deaf.statusCode, deaf.json().error]).toEqual([503, 'WRITE_INSTEAD']);
    heard = 'asdf';
    answers['# HOW TO SAY'] = { phrases: [], note: '' };
    const senseless = await learner.ask('/how-to-say', { threadId, text: 'asdf' });
    expect([senseless.statusCode, senseless.json().error]).toEqual([422, 'NOT_UNDERSTOOD']);
    expect(await used()).toEqual({ helps: 0, voice: 0, texts: 0 });
    expect((await lastTurn()).givenPhrases).toBeUndefined();
  });

  it('is refused when the helps of the day are used up, and to strangers', async () => {
    const { learner, threadId, join, app } = await setup({ helps: 2 });
    await learner.ask('/how-to-say', { threadId, text: UZBEK });
    expect((await learner.ask('/how-to-say', { threadId, text: UZBEK })).statusCode).toBe(429);
    // Another's talk is not looked into: the help is given without it
    const other = await join('other');
    expect((await other.ask('/how-to-say', { threadId, text: UZBEK })).statusCode).toBe(200);
    expect((await other.ask('/simpler', { threadId, turnId: 'x' })).statusCode).toBe(404);
    for (const url of ['how-to-say', 'simpler']) {
      const res = await app.inject({ method: 'POST', url: `/api/v1/coach/${url}`, payload: {} });
      expect(res.statusCode).toBe(401);
    }
  });
});

describe('I did not understand', () => {
  it('says the line again more simply, once for each line', async () => {
    const { learner, threadId, turnId, used, lastTurn, llm, systemOf } = await setup();
    const first = (await learner.ask('/simpler', { threadId, turnId })).json();
    expect(first).toEqual({
      text: 'I cannot go on my trip now. Will you travel this winter?',
      meaning: expect.stringContaining('Safarimni'),
      words: [{ english: 'put off', meaning: 'kechiktirmoq' }], // the other one is not in the line
    });
    expect(systemOf('# SAY IT SIMPLER')[0]).toContain('CEFR A1');
    const calls = llm.mock.calls.length;
    expect((await learner.ask('/simpler', { threadId, turnId })).json()).toEqual(first);
    expect(llm.mock.calls).toHaveLength(calls);
    expect(await used()).toEqual({ helps: 1, voice: 0, texts: 0 });
    expect((await lastTurn()).simpler).toEqual(first);
    expect((await learner.ask('/simpler', { threadId, turnId: 'gone' })).statusCode).toBe(404);
  });

  it('gives the help back when nobody could answer', async () => {
    const { learner, threadId, turnId, answers, used } = await setup();
    answers['# SAY IT SIMPLER'] = null;
    expect((await learner.ask('/simpler', { threadId, turnId })).statusCode).toBe(500);
    expect((await used()).helps).toBe(0);
  });

  it('makes the partner speak more simply, and for longer when it happens again', async () => {
    const { store, learner, threadId, turnId, systemOf } = await setup();
    const partner = () => systemOf('# TALK PARTNER').at(-1)!;
    await learner.ask('/simpler', { threadId, turnId });
    const events = (await learner.ask('/turn', { threadId, textInput: 'No, I stay at home' }))
      .payload;
    expect(partner()).toContain('said it again: "I cannot go on my trip now.');
    expect(partner()).toContain('Learner level: CEFR A2');
    const next = JSON.parse(events.split('\n').find((it) => it.includes('"reply"'))!);
    await learner.ask('/turn', { threadId, textInput: 'It is warm there' });
    expect(partner()).not.toContain('said it again');

    await learner.ask('/simpler', { threadId, turnId: next.turnId });
    const level = (await store.getUserById(learner.id))!.cefrLevel;
    await learner.ask('/turn', { threadId, textInput: 'Yes, I think so' });
    expect(partner()).toContain(`Learner level: CEFR ${levelBelow(level)}`);
    expect(levelBelow(level)).not.toBe(level);
  });

  it('has a level below every level but the first', () => {
    expect(['A1', 'A2', 'C2'].map(levelBelow)).toEqual(['A1', 'A1', 'C1']);
    expect(['A1', 'C2'].map(levelAbove)).toEqual(['A2', 'C2']);
  });
});

describe('Hearing Uzbek', () => {
  const KEYS = ['DEEPGRAM_API_KEY', 'GROQ_API_KEY', 'AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION', 'GEMINI_API_KEY', 'GEMINI_API_KEY_DEV'] as const; // prettier-ignore
  const saved = Object.fromEntries(KEYS.map((key) => [key, env[key]]));
  afterEach(() => {
    Object.assign(env, saved);
    vi.unstubAllGlobals();
    audioProviderCooldown.clearTransientFailures('stt:deepgram-nova');
  });

  it('is asked of the services that know it, never of Whisper', async () => {
    for (const key of KEYS) env[key] = '';
    env.DEEPGRAM_API_KEY = 'test';
    env.GROQ_API_KEY = 'test';
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const form = init.body instanceof FormData ? init.body.get('language') : null;
      asked.push(`${new URL(url).host} ${form ?? new URL(url).searchParams.get('language')}`);
      return url.includes('deepgram')
        ? Response.json({ results: { channels: [{ alternatives: [{ transcript: UZBEK }] }] } })
        : Response.json({ text: 'something' });
    });
    const clip = { audioBuffer: Buffer.alloc(100, 1), mimeType: 'audio/wav' };
    const heard = await transcribeWithFallback({ ...clip, language: 'uz' });
    expect(heard).toMatchObject({ provider: 'deepgram-nova', transcript: UZBEK });
    await transcribeWithFallback({ ...clip, language: 'ru', order: ['groq-whisper'] });
    await transcribeWithFallback(clip);
    expect(asked).toEqual(['api.deepgram.com uz', 'api.groq.com ru', 'api.deepgram.com en']);

    // Better no words than wrong ones
    env.DEEPGRAM_API_KEY = '';
    await expect(transcribeWithFallback({ ...clip, language: 'uz' })).rejects.toThrow();
    expect(asked).toHaveLength(3);
    expect(UZBEK_ORDER.some((name) => name.includes('whisper'))).toBe(false);
  });
});

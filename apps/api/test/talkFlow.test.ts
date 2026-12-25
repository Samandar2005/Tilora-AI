import { describe, expect, it, vi } from 'vitest';
import { buildCalibratedLiveVoiceCoachPrompt } from '../src/domain/uzbekAccentCalibration.js';
import {
  LiveVoiceAnalysisSchema,
  type runDualVoiceCoachTurn,
} from '../src/integrations/liveVoiceCoach.js';
import { describeContext } from '../src/integrations/talkPartner.js';
import type { GenerateOptions } from '../src/integrations/zeroBudgetRouter.js';
import { buildApp } from '../src/server.js';
import { getTashkentDateKey, QuotaGuard } from '../src/services/quotaGuard.js';
import { inThreadOrder } from '../src/services/talkThread.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const HEARD = 'Yesterday I go to the big market with my mother';
type Coach = typeof runDualVoiceCoachTurn;

const analysed = (over: object = {}): Awaited<ReturnType<Coach>> => ({
  analysis: LiveVoiceAnalysisSchema.parse({
    heard_transcript: HEARD,
    intended_english: 'Yesterday I went to the big market with my mother.',
    better_native_variant: 'I went to the market with my mum yesterday.',
    intelligibility_pct: 80,
    estimated_cefr: 'B1',
    words: [],
    turn_status: 'continue_chat',
    mistakes: [{ said: 'I go to', correct: 'I went to', why: 'o‘tgan zamon', kind: 'grammar' }],
    ...over,
  }),
  uzbekFeedbackAudioBase64: '',
  uzbekFeedbackMimeType: 'audio/wav',
  englishDemoAudioBase64: '',
  englishDemoMimeType: 'audio/wav',
  providers: { analyzer: 'test', feedbackTts: 'none', englishDemoTts: 'none' },
  sessionUuid: 's',
  latencyMs: 1,
});

const ANSWERS: Record<string, object> = {
  '# TALK PARTNER': {
    reply: 'Nice! What did you buy there?',
    ideas: [{ english: 'We bought some apples.' }, { english: 'We ended up buying far too much fruit.' }, { english: 'x' }],
  },
  '# TALK SUMMARY': {
    summary: 'Bozor haqida gapirdingiz.',
    mistakes: [
      { said: 'I go to the big market', correct: 'I went to the big market', why: 'zamon', kind: 'grammar' },
      { said: 'never said this', correct: 'x y', why: '', kind: 'word' },
    ],
    phrases: [{ english: 'run into someone', meaning: 'tasodifan uchratmoq' }],
    next_step: 'O‘tgan zamonda 3 ta gap ayting.',
  },
  '# WHY': { answer: 'Yesterday o‘tgan zamonni talab qiladi.', examples: [{ english: 'I saw him yesterday.', meaning: 'Uni kecha ko‘rdim.' }] },
  '# DICTIONARY': { meaning: 'orziqib kutmoq', ipa: '/lʊk/', part_of_speech: 'phrase', cefr: 'B1', example: { english: 'I look forward to it.', meaning: 'Kutyapman.' } },
}; // prettier-ignore

async function setup(
  over: {
    coach?: Coach;
    transcribe?: () => Promise<string>;
    answer?: (system: string) => object | null;
    voiceSec?: number;
  } = {},
) {
  const store = new InMemoryTiloraStore();
  const llm = vi.fn(async (_prompt: string, _task: string, options?: GenerateOptions) => {
    const system = options?.systemInstruction ?? '';
    const known = Object.entries(ANSWERS).find(([title]) => system.startsWith(title))?.[1];
    const data = JSON.stringify((over.answer ? over.answer(system) : undefined) ?? known ?? {});
    if (options?.validateOutput && !options.validateOutput(data)) throw new Error('no provider left');
    return { provider: 'groq-llama-3.3' as const, data, sessionUuid: 's', latencyMs: 1, attempts: [] };
  });
  const coach = vi.fn(over.coach ?? (async () => analysed()));
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeVoiceSec: over.voiceSec ?? 5000, freeTextTurns: 50 }),
    generateLlmFn: llm,
    analyzeMemoryFn: async () => null,
    measureAudioFn: async () => 12,
    transcribeFn: async () => ({
      provider: 'groq-whisper',
      transcript: over.transcribe ? await over.transcribe() : HEARD,
      latencyMs: 1,
      sessionUuid: 's',
    }),
    runDualVoiceCoachFn: coach,
  });
  const join = async (username: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username, displayName: 'Dilnoza', password: 'test-password' },
    });
    const { token, user } = res.json();
    const headers = { authorization: `Bearer ${token}` };
    return {
      id: user.id as string,
      ask: (method: 'GET' | 'POST', url: string, payload?: object) =>
        app.inject({ method, url: `/api/v1${url}`, headers, payload }),
    };
  };
  const learner = await join('learner');
  /** Sends a turn and returns the lines of the answer. */
  const turn = async (payload: object = { audioBase64: Buffer.alloc(64, 1).toString('base64') }) => {
    const res = await learner.ask('POST', '/coach/turn', payload);
    return res.payload
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
  };
  const voiceUsed = async () => (await store.getDailyQuota(learner.id, getTashkentDateKey())).voiceSecUsed;
  return { app, store, llm, coach, join, learner, turn, voiceUsed };
}

describe('What each AI is asked', () => {
  const prompt = (analysisOnly: boolean, repairTarget?: string) =>
    buildCalibratedLiveVoiceCoachPrompt({
      targetAccent: 'US',
      uiLang: 'uz_latn',
      cefrLevel: 'B1',
      analysisOnly,
      repairTarget,
    });

  it('takes the conversation out of the analysis', () => {
    for (const field of ['ai_partner_reply', 'next_reply_ideas', 'followup_question_en']) {
      expect(prompt(false)).toContain(`"${field}":`);
      expect(prompt(true)).not.toContain(`"${field}":`);
    }
    expect(prompt(true)).toContain('YOU ARE NOT IN THE TALK');
    expect(prompt(true)).toContain('"mistakes"');
    expect(prompt(true, 'I think so')).toContain('If the learner simply went on with the talk');
    // What is shown as the shape of the answer is itself valid JSON
    const shape = (text: string) => text.slice(text.lastIndexOf('compact JSON:\n') + 14);
    for (const text of [prompt(true), prompt(false)]) expect(() => JSON.parse(shape(text))).not.toThrow();
  });

  it('describes the situation in words', () => {
    expect(describeContext('daily_life')).toContain('Everyday');
    expect(describeContext('work_it: job interview at a bank')).toContain('"job interview at a bank"');
    expect(describeContext('')).toContain('Everyday');
  });
});

describe('A turn as a stream', () => {
  it('answers before the analysis is ready, and completes the saved turn later', async () => {
    const seen: number[] = [];
    let store!: InMemoryTiloraStore;
    let learnerId = '';
    const context = await setup({
      coach: async (params) => {
        // The analysis is slow: it ends only after the answer has been saved
        while (!(await store.listChatThreads(learnerId))[0]?.turnsJson.length) await Promise.resolve();
        seen.push((params.audioBuffer ?? Buffer.alloc(0)).reduce((sum, byte) => sum + byte, 0));
        expect(params).toMatchObject({ analysisOnly: true, skipTts: true });
        return analysed();
      },
    });
    ({ store } = context);
    learnerId = context.learner.id;

    const events = await context.turn();
    expect(events.map((event) => event.type)).toEqual(['heard', 'reply', 'analysis']);
    const [heard, reply, analysis] = events;
    expect(heard.text).toBe(HEARD);
    expect(reply).toMatchObject({ text: 'Nice! What did you buy there?', thread: { turnsCount: 1 } });
    expect(reply.ideas).toEqual([
      { label_localized: 'Oson', english: 'We bought some apples.', level: 'A2' },
      { label_localized: 'Tabiiyroq', english: 'We ended up buying far too much fruit.', level: 'B1' },
    ]);
    expect(analysis).toMatchObject({ turnId: reply.turnId, analysis: { intelligibility_pct: 80 } });
    expect(analysis.userProgress.sessionsCount).toBe(1);
    expect(seen).toEqual([64]); // the clip was still there while it was needed

    const [thread] = await store.listChatThreads(learnerId);
    expect(thread.turnsJson).toHaveLength(1);
    expect(thread.turnsJson[0]).toMatchObject({
      id: reply.turnId,
      aiReply: 'Nice! What did you buy there?',
      betterVariant: 'I went to the market with my mum yesterday.',
      intelligibilityPct: 80,
      mistakes: [{ said: 'I go to' }],
    });
    expect(thread.historyJson.map((line) => line.role)).toEqual(['user', 'ai']);
    expect(await store.listMistakes(learnerId)).toHaveLength(1);
  });

  it('gives the partner the talk, the level and the words, but no corrections to make', async () => {
    const { store, learner, llm, turn } = await setup();
    await store.upsertVocabWord({ userId: learner.id, assignedDate: '2026-12-25', word: 'bargain', meaningLocalized: 'arzon narsa', status: 'learning' });
    const [, first] = await turn({ textInput: 'I live in Tashkent with my family', conversationContext: 'daily_life: shopping' });
    await turn({ textInput: 'We go there every Sunday morning', threadId: first.thread.id });
    const [prompt, task, options] = llm.mock.calls.at(-1)!;
    expect(task).toBe('speaking_realtime');
    expect(prompt).toContain('Learner: I live in Tashkent with my family');
    expect(prompt).toContain('You: Nice! What did you buy there?');
    expect(prompt.trimEnd().endsWith('We go there every Sunday morning')).toBe(true);
    expect(options?.systemInstruction).toContain('"shopping"');
    expect(options?.systemInstruction).toContain('bargain');
    expect(options?.systemInstruction).toContain('CEFR A2');
    expect(options?.systemInstruction).toContain('never correct');
  });

  it('keeps every turn when the next one starts before the last is analysed', async () => {
    const waiting: Array<() => void> = [];
    const { store, learner, turn } = await setup({
      coach: () => new Promise((resolve) => waiting.push(() => resolve(analysed()))),
    });
    const [, first] = await (async () => {
      const running = turn({ textInput: 'My first message here today' });
      while (waiting.length < 1) await new Promise((r) => setTimeout(r, 1));
      waiting[0]();
      return running;
    })();
    const threadId = first.thread.id;
    const second = turn({ textInput: 'My second message here today', threadId });
    const third = turn({ textInput: 'My third message here today', threadId });
    while (waiting.length < 3) await new Promise((r) => setTimeout(r, 1));
    while ((await store.getChatThread(learner.id, threadId))!.turnsJson.length < 3) await new Promise((r) => setTimeout(r, 1));
    waiting[2]();
    waiting[1]();
    await Promise.all([second, third]);
    const thread = (await store.getChatThread(learner.id, threadId))!;
    expect(new Set(thread.turnsJson.map((t) => t.heardText)).size).toBe(3);
    expect(thread.turnsJson.every((t) => t.betterVariant !== '')).toBe(true);
    expect(thread.upgradesCount).toBe(3);
  });

  it('runs changes of one talk in order, also after a failure', async () => {
    const done: string[] = [];
    const work = (name: string, ms: number, fail = false) => () =>
      new Promise<void>((resolve, reject) =>
        setTimeout(() => {
          done.push(name);
          if (fail) reject(new Error(name));
          else resolve();
        }, ms),
      );
    const all = [inThreadOrder('t', work('slow', 8)), inThreadOrder('t', work('broken', 1, true)), inThreadOrder('t', work('last', 0))];
    const results = await Promise.allSettled(all);
    expect(done).toEqual(['slow', 'broken', 'last']);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });
});

describe('When something is down', () => {
  it('takes the words from the analysis if speech recognition fails', async () => {
    const { turn } = await setup({ transcribe: async () => Promise.reject(new Error('stt down')) });
    const events = await turn();
    expect(events.map((event) => event.type)).toEqual(['heard', 'reply', 'analysis']);
    expect(events[0].text).toBe(HEARD);
  });

  it('lets the coach answer if the quick partner fails', async () => {
    const { coach, turn } = await setup({
      answer: (system) => (system.startsWith('# TALK PARTNER') ? { nothing: true } : null),
      coach: async (params) => analysed(params.analysisOnly ? {} : { ai_partner_reply: 'So, what did you buy?' }),
    });
    const events = await turn();
    expect(events.map((event) => event.type)).toEqual(['heard', 'reply', 'analysis']);
    expect(events[1].text).toBe('So, what did you buy?');
    expect(coach).toHaveBeenCalledTimes(2);
  });

  it('keeps the conversation when only the analysis fails', async () => {
    const { store, learner, turn, voiceUsed } = await setup({ coach: async () => Promise.reject(new Error('busy')) });
    const events = await turn();
    expect(events.at(-1)).toMatchObject({ type: 'analysis', analysis: null, userProgress: { currentStreak: 1 } });
    const [thread] = await store.listChatThreads(learner.id);
    expect(thread.turnsJson[0]).toMatchObject({ aiReply: 'Nice! What did you buy there?', intelligibilityPct: null });
    expect(await voiceUsed()).toBe(12); // the partner did answer
  });

  it('says what went wrong and gives the seconds back when nobody could answer', async () => {
    const broken = await setup({
      transcribe: async () => Promise.reject(new Error('stt down')),
      coach: async () => Promise.reject(new Error('gemini down')),
    });
    const events = await broken.turn();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'error', status: 500 });
    expect(await broken.voiceUsed()).toBe(0);
    expect(await broken.store.listChatThreads(broken.learner.id)).toEqual([]);

    const silent = await setup({ transcribe: async () => '  ' });
    expect((await silent.turn())[0]).toMatchObject({ type: 'error', status: 422 });
    expect(await silent.voiceUsed()).toBe(0);
  });

  it('refuses before the stream starts when the day is used up', async () => {
    const { learner, turn } = await setup({ voiceSec: 10 });
    await turn();
    const res = await learner.ask('POST', '/coach/turn', { audioBase64: Buffer.alloc(64, 1).toString('base64') });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ error: 'QUOTA_EXCEEDED' });
    expect((await learner.ask('POST', '/coach/turn', {})).statusCode).toBe(400);
  });
});

describe('After the talk', () => {
  it('explains a correction in the learner’s language', async () => {
    const { learner, llm } = await setup();
    const res = await learner.ask('POST', '/coach/explain', { said: 'I go yesterday', better: 'I went yesterday', question: 'Nega went?' });
    expect(res.json()).toMatchObject({ answer: expect.stringContaining('zamon'), examples: [{ english: 'I saw him yesterday.' }] });
    const [prompt, , options] = llm.mock.calls.at(-1)!;
    expect(prompt).toContain('Nega went?');
    expect(options?.systemInstruction).toContain('Lotin');
    expect((await learner.ask('POST', '/coach/explain', { said: '', better: 'x' })).statusCode).toBe(400);
  });

  it('sums up a talk once, with real mistakes only', async () => {
    const { store, learner, llm, join, turn } = await setup();
    const [, first] = await turn({ textInput: 'Yesterday I go to the big market with my mother' });
    const path = `/coach/conversations/${first.thread.id}/summary`;
    expect((await learner.ask('POST', path)).json()).toMatchObject({ error: 'TALK_TOO_SHORT' });
    await turn({ textInput: 'We buyed many apples there', threadId: first.thread.id });

    const { summary } = (await learner.ask('POST', path)).json();
    expect(summary).toMatchObject({ summary: 'Bozor haqida gapirdingiz.', turnsCount: 2, phrases: [{ english: 'run into someone' }] });
    expect(summary.mistakes.map((m: { said: string }) => m.said)).toEqual(['I go to the big market']);
    expect((await store.listMistakes(learner.id)).some((m) => m.said === 'I go to the big market')).toBe(true);

    const calls = llm.mock.calls.length;
    await learner.ask('POST', path);
    expect(llm.mock.calls).toHaveLength(calls); // nothing new was said
    const saved = (await learner.ask('GET', `/coach/conversations/${first.thread.id}`)).json().thread;
    expect(saved.summary.nextStep).toContain('zamonda');
    await turn({ textInput: 'Then we cooked a big dinner', threadId: first.thread.id });
    await learner.ask('POST', path);
    expect(llm.mock.calls.length).toBeGreaterThan(calls + 1);

    const stranger = await join('stranger');
    expect((await stranger.ask('POST', path)).statusCode).toBe(404);
  });

  it('keeps a phrase as it is written, once, and still brings the words of the day', async () => {
    const { store, learner, llm } = await setup();
    const save = (payload: object) => learner.ask('POST', '/vocab/words', payload);
    const first = (await save({ text: ' “I look forward to it.” ', context: 'Thanks, I look forward to it.' })).json();
    expect(first).toMatchObject({
      added: true,
      word: { word: 'I look forward to it', meaningLocalized: 'orziqib kutmoq', source: 'own', status: 'new', examplesJson: [{ english: 'I look forward to it.' }] },
    });
    expect((await save({ text: 'i look forward to it' })).json()).toMatchObject({ added: false, word: { id: first.word.id } });

    const calls = llm.mock.calls.length;
    expect((await save({ text: 'Bargain', meaning: 'arzon narsa' })).json().word).toMatchObject({ word: 'bargain', meaningLocalized: 'arzon narsa' });
    expect(llm.mock.calls).toHaveLength(calls); // its meaning was known already
    expect((await save({ text: 'салом' })).statusCode).toBe(400);

    const daily = (await learner.ask('GET', '/vocab/daily')).json();
    expect(daily.todayWords.filter((w: { source: string }) => w.source === 'own')).toHaveLength(2);
    expect((await store.listVocabWords(learner.id)).filter((w) => w.source === 'daily').length).toBeGreaterThan(5);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { shiftDateKeyDays } from '../src/domain/cefrProgress.js';
import { GRAMMAR_RULES, RULE_FIELD, ruleOf } from '../src/domain/grammarRules.js';
import { MistakeListSchema, type SpottedMistake } from '../src/domain/mistakes.js';
import { practiceMove, ruleToPractise } from '../src/domain/rulePractice.js';
import { chooseMistake, closerHint, hintFor, judgeFix } from '../src/domain/selfCorrection.js';
import { nextMove } from '../src/domain/talkRhythm.js';
import { buildCalibratedLiveVoiceCoachPrompt } from '../src/domain/uzbekAccentCalibration.js';
import {
  LiveVoiceAnalysisSchema,
  type runDualVoiceCoachTurn,
} from '../src/integrations/liveVoiceCoach.js';
import type { GenerateOptions } from '../src/integrations/zeroBudgetRouter.js';
import { buildApp } from '../src/server.js';
import { getTashkentDateKey, QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const mistake = (over: Partial<SpottedMistake> = {}): SpottedMistake => ({
  said: 'I go to',
  correct: 'I went to',
  why: 'o‘tgan zamon',
  kind: 'grammar',
  rule: 'past_simple',
  ...over,
});

describe('The rules', () => {
  it('have a name in every language, and something to ask about', () => {
    expect(new Set(GRAMMAR_RULES.map((rule) => rule.id)).size).toBe(GRAMMAR_RULES.length);
    for (const rule of GRAMMAR_RULES) {
      for (const name of Object.values(rule.name)) expect(name.trim()).not.toBe('');
      expect(rule.en).not.toBe('');
      if (rule.id !== 'word_choice') expect(rule.ask).not.toBe('');
      expect(RULE_FIELD).toContain(rule.id);
    }
    expect(ruleOf('nonsense')).toBeUndefined();
  });

  it('are taken from the AI only when they exist', () => {
    const [known, unknown, bare] = MistakeListSchema.parse([
      { ...mistake(), hint: 'Qachon bo‘lgan?' },
      mistake({ rule: 'made_up' }),
      { said: 'a b', correct: 'a c' },
    ]);
    expect(known).toMatchObject({ rule: 'past_simple', hint: 'Qachon bo‘lgan?' });
    expect(unknown).not.toHaveProperty('rule');
    expect(bare).toEqual({ said: 'a b', correct: 'a c', why: '', kind: 'grammar' });
  });
});

describe('One mistake at a time', () => {
  const [past, article] = [mistake(), mistake({ said: 'big market', correct: 'a big market', rule: 'articles' })]; // prettier-ignore
  const entry = (rule: string, seenCount: number, status = 'learning') => ({
    rule,
    seenCount,
    status,
  });

  it('is the one the learner keeps making, or else the first', () => {
    expect(chooseMistake([], [])).toBeNull();
    expect(chooseMistake([past, article], [])).toBe(past);
    expect(chooseMistake([past, article], [entry('articles', 2)])).toBe(article);
    expect(chooseMistake([past, article], [entry('articles', 9, 'mastered')])).toBe(past);
    const noRule = mistake({ rule: undefined });
    expect(chooseMistake([noRule, article], [entry('articles', 1)])).toBe(article);
  });

  it('comes with a hint that does not tell the answer', () => {
    expect(hintFor({ ...past, hint: 'Bu qachon bo‘lgan?' }, 'uz_latn')).toBe('Bu qachon bo‘lgan?');
    expect(hintFor({ ...past, hint: '“went” deyish kerak' }, 'uz_latn')).toBe('O‘tgan zamon');
    expect(hintFor({ ...past, hint: '' }, 'ru')).toBe('Прошедшее время');
    expect(hintFor(mistake({ rule: undefined, kind: 'word' }), 'en')).toBe(
      'Another word is used here',
    );
    expect(closerHint(past, 'uz_latn')).toBe('O‘tgan zamon: I w… to');
    expect(closerHint(article, 'uz_latn')).toBe('a/an va the: … big market');
    expect(closerHint(mistake({ rule: undefined }), 'uz_latn')).toBe('I w… to');
  });

  it('is put right in more ways than one', () => {
    for (const attempt of ['I went to', 'Yesterday I went to the market.', 'i went to']) {
      expect(judgeFix(past, attempt)).toBe('right');
    }
    expect(judgeFix(past, 'Yesterday I go to the market')).toBe('same');
    expect(judgeFix(past, 'I walked over to the market')).toBe('unsure');
    const missing = mistake({ said: 'I tired', correct: 'I am tired' });
    expect(judgeFix(missing, 'I’m tired today')).toBe('right');
    const negative = mistake({ said: 'he not like', correct: 'he doesn’t like' });
    expect(judgeFix(negative, 'he does not like it')).toBe('right');
    // The right version may contain the wrong one
    const longer = mistake({ said: 'have car', correct: 'have a car' });
    expect(judgeFix(longer, 'I have a car')).toBe('right');
    expect(judgeFix(longer, 'I have car')).toBe('same');
  });
});

describe('Bringing a rule back', () => {
  const TODAY = '2026-12-25';
  const turn = (over: object = {}) => ({ heardText: 'something', ...over });
  const wrong = turn({ mistakes: [mistake()] });
  const old = (rule: string, over: object = {}) => ({
    ...mistake({ rule }), due: true, seenCount: 1, createdAt: '2026-12-20T10:00:00.000Z', ...over,
  }); // prettier-ignore
  const pick = (turns: object[], notebook: object[] = []) =>
    ruleToPractise({
      turns: turns as Parameters<typeof ruleToPractise>[0]['turns'],
      notebook: notebook as Parameters<typeof ruleToPractise>[0]['notebook'],
      today: TODAY,
    })?.rule.id ?? null;

  it('waits for another answer in between, and does not turn the talk into a drill', () => {
    expect(pick([])).toBeNull();
    expect(pick([wrong])).toBeNull();
    expect(pick([wrong, turn()])).toBe('past_simple');
    const asked = turn({ practises: 'past_simple' });
    expect(pick([wrong, turn(), asked])).toBeNull();
    expect(pick([wrong, turn(), asked, turn(), turn(), turn()])).toBeNull(); // done in this talk
    const again = [wrong, turn(), asked, wrong, turn(), turn()];
    expect(pick(again)).toBe('past_simple'); // wrong once more
    const twice = [...again, asked, wrong, turn(), turn(), turn()];
    expect(pick(twice)).toBeNull(); // often enough for one talk
    expect(pick([wrong, turn({ simpler: { text: 'x' } })])).toBeNull();
    expect(pick([turn({ mistakes: [mistake({ rule: undefined })] }), turn()])).toBeNull();
  });

  it('then takes what is due from earlier days', () => {
    const warm = [turn(), turn()];
    expect(pick(warm, [old('articles')])).toBe('articles');
    expect(pick([turn()], [old('articles')])).toBeNull();
    expect(pick([turn({ heardText: '' }), turn()], [old('articles')])).toBeNull();
    expect(pick(warm, [old('articles', { due: false }), old('')])).toBeNull();
    expect(pick(warm, [old('articles', { createdAt: `${TODAY}T05:00:00.000Z` })])).toBeNull();
    expect(pick(warm, [old('articles'), old('be', { seenCount: 4 })])).toBe('be');
    // Just made again: not at once
    const justNow = [turn(), turn({ mistakes: [mistake({ rule: 'articles' })] })];
    expect(pick(justNow, [old('articles')])).toBeNull();
  });

  it('makes the partner ask for it without saying so, even after many questions', () => {
    const practice = { rule: ruleOf('past_simple')!, said: 'I go', correct: 'I went' };
    const ask = { role: 'ai' as const, text: 'And you?' };
    const move = nextMove({ history: [ask, ask, ask], heard: 'Do you like it?', cefrLevel: 'B1', practice }); // prettier-ignore
    expect(move).toMatch(/^The learner asks you something: answer it first/);
    expect(move).toContain('yesterday, last weekend or as a child');
    expect(move).toContain('never mention the rule');
    expect(move).not.toContain('do NOT ask');
    const word = { rule: ruleOf('word_choice')!, said: 'do a photo', correct: 'take a photo' };
    expect(practiceMove(word)).toContain('where "take a photo" is the natural thing to say');
  });

  it('is asked about in the analysis only when there was something to use', () => {
    const base = {
      targetAccent: 'US',
      uiLang: 'uz_latn',
      cefrLevel: 'B1',
      analysisOnly: true,
    } as const;
    expect(buildCalibratedLiveVoiceCoachPrompt(base)).not.toContain('"practised"');
    const text = buildCalibratedLiveVoiceCoachPrompt({ ...base, practised: 'the past simple' });
    expect(text).toContain('a reason to use the past simple');
    for (const prompt of [text, buildCalibratedLiveVoiceCoachPrompt(base)]) {
      expect(prompt).toContain('past_simple');
      expect(() =>
        JSON.parse(prompt.slice(prompt.lastIndexOf('compact JSON:\n') + 14)),
      ).not.toThrow();
    }
  });
});

type Coach = Parameters<typeof runDualVoiceCoachTurn>[0];

async function setup(over: { helps?: number } = {}) {
  const store = new InMemoryTiloraStore();
  const state = {
    found: [mistake({ hint: 'Bu qachon bo‘lgan?' })] as SpottedMistake[],
    analysis: {} as object,
    fix: { right: true } as object | null,
    heard: 'I went to the market',
  };
  const partner: string[] = [];
  const generate = vi.fn(async (_prompt: string, _task: string, options?: GenerateOptions) => {
    const system = options?.systemInstruction ?? '';
    if (system.startsWith('# TALK PARTNER')) partner.push(system);
    const isFix = system.startsWith('# CHECK THE FIX');
    if (isFix && !state.fix) throw new Error('no provider left');
    const data = JSON.stringify(isFix ? state.fix : { reply: 'I see. And then?', ideas: [] });
    return { provider: 'groq-llama-3.3' as const, data, sessionUuid: 's', latencyMs: 1, attempts: [] };
  }); // prettier-ignore
  const coach = vi.fn(async ({ textInput = '' }: Coach) => ({
    analysis: LiveVoiceAnalysisSchema.parse({
      heard_transcript: textInput,
      words: [],
      mistakes: state.found,
      ...state.analysis,
    }),
    uzbekFeedbackAudioBase64: '',
    uzbekFeedbackMimeType: 'audio/wav',
    englishDemoAudioBase64: '',
    englishDemoMimeType: 'audio/wav',
    providers: { analyzer: 'test', feedbackTts: 'none', englishDemoTts: 'none' },
    sessionUuid: 's',
    latencyMs: 1,
  }));
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeTextTurns: 100, freeVocabAi: over.helps ?? 40 }),
    generateLlmFn: generate,
    analyzeMemoryFn: async () => null,
    measureAudioFn: async () => 4,
    transcribeFn: async () => ({
      provider: 'groq-whisper',
      transcript: state.heard,
      latencyMs: 1,
      sessionUuid: 's',
    }),
    runDualVoiceCoachFn: coach,
  });
  const { token, user } = (
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'learner', displayName: 'Dilnoza', password: 'test-password' },
    })
  ).json();
  const id = user.id as string;
  const headers = { authorization: `Bearer ${token}` };
  const ask = (url: string, payload: object) =>
    app.inject({ method: 'POST', url: `/api/v1/coach${url}`, headers, payload });
  let threadId: string | undefined;
  const say = async (textInput: string) => {
    const res = await ask('/turn', { textInput, threadId });
    const events = res.payload
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    const reply = events.find((it) => it.type === 'reply');
    threadId = reply.thread.id;
    return { turnId: reply.turnId as string, ...events.find((it) => it.type === 'analysis') };
  };
  const fix = async (turnId: string, payload: object) =>
    (await ask('/fix', { threadId, turnId, ...payload })).json();
  const turns = async () => (await store.getChatThread(id, threadId!))!.turnsJson;
  const usage = () => store.getDailyQuota(id, getTashkentDateKey());
  return {
    app, store, state, partner, generate, coach, id, headers, ask, say, fix, turns, usage,
    threadId: () => threadId!,
  }; // prettier-ignore
}

const MARKET = 'Yesterday I go to the big market with my mother';

describe('A mistake in a talk', () => {
  it('is shown alone, with a hint; the second one waits in the notebook', async () => {
    const { say, state, store, id } = await setup();
    const second = mistake({ said: 'big market', correct: 'a big market', rule: 'articles' });
    state.found = [mistake({ hint: '“went” deyiladi' }), second];
    state.analysis = { turn_status: 'needs_repair', retry_target: 'I went to the market' };
    const { analysis } = await say(MARKET);
    expect(analysis.mistakes).toEqual([mistake({ hint: 'O‘tgan zamon' })]);
    // The phrase to repeat would have been the answer
    expect(analysis).toMatchObject({ turn_status: 'continue_chat', retry_target: '' });
    const notebook = await store.listMistakes(id);
    expect(notebook.map((item) => item.rule).sort()).toEqual(['articles', 'past_simple']);
    expect(notebook[0]).not.toHaveProperty('hint');
  });

  it('is put right by the learner: a hint, a closer one, and then the answer', async () => {
    const { say, fix, turns, generate } = await setup();
    const { turnId } = await say(MARKET);
    const calls = generate.mock.calls.length;
    expect(await fix(turnId, { text: 'Yesterday I go to the market' })).toEqual({
      heard: 'Yesterday I go to the market',
      by: null,
      tries: 1,
      hint: 'O‘tgan zamon: I w… to',
    });
    expect(await fix(turnId, { text: 'I went to the market' })).toMatchObject({
      by: 'self',
      tries: 2,
    });
    expect(generate.mock.calls).toHaveLength(calls); // comparing words needs no AI
    expect((await turns())[0].fix).toEqual({ by: 'self', tries: 2 });
    // Settled: a late try from another device changes nothing
    expect(await fix(turnId, { giveUp: true })).toMatchObject({ by: 'self' });

    const other = await say(MARKET);
    await fix(other.turnId, { text: 'I go to' });
    expect(await fix(other.turnId, { text: 'I go to' })).toMatchObject({ by: 'shown', hint: '' });
    const third = await say(MARKET);
    expect(await fix(third.turnId, { giveUp: true })).toMatchObject({ by: 'shown', tries: 0 });
  });

  it('may be put right in other words, which the AI judges', async () => {
    const { say, fix, state, turns } = await setup();
    const first = await say(MARKET);
    expect(await fix(first.turnId, { text: 'I walked to the market' })).toMatchObject({
      by: 'self',
    });
    state.fix = { right: false };
    const second = await say(MARKET);
    expect(await fix(second.turnId, { text: 'I have go to' })).toMatchObject({
      by: null,
      tries: 1,
    });
    state.fix = null; // nobody can judge: the learner compares
    expect(await fix(second.turnId, { text: 'I was going to' })).toMatchObject({ by: 'shown' });
    expect((await turns()).map((turn) => turn.fix?.by)).toEqual(['self', 'shown']);
  });

  it('is put right aloud, which counts as speaking', async () => {
    const { app, say, headers, threadId, state, usage, turns } = await setup();
    const { turnId } = await say(MARKET);
    const boundary = 'x-clip';
    const part = (head: string, body: string) =>
      `--${boundary}\r\nContent-Disposition: form-data; ${head}\r\n\r\n${body}\r\n`;
    const sayIt = () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/coach/fix',
        headers: { ...headers, 'content-type': `multipart/form-data; boundary=${boundary}` },
        payload:
          part('name="threadId"', threadId()) +
          part('name="turnId"', turnId) +
          part('name="audio"; filename="clip.wav"\r\nContent-Type: audio/wav', 'soundsoundsound') +
          `--${boundary}--\r\n`,
      });
    state.heard = '';
    expect((await sayIt()).statusCode).toBe(422);
    expect((await usage()).voiceSecUsed).toBe(0);
    expect((await turns())[0].fix).toBeUndefined(); // silence is no try
    state.heard = 'I went to the market';
    expect((await sayIt()).json()).toMatchObject({ by: 'self', heard: 'I went to the market' });
    expect((await usage()).voiceSecUsed).toBe(4);
  });

  it('can only be put right by its owner, where there is one', async () => {
    const { app, say, ask, state, threadId } = await setup();
    state.found = [];
    const { turnId } = await say('I like football very much indeed');
    expect((await ask('/fix', { threadId: threadId(), turnId, text: 'x' })).statusCode).toBe(404);
    expect((await ask('/fix', { threadId: threadId(), turnId })).statusCode).toBe(400);
    const res = await app.inject({ method: 'POST', url: '/api/v1/coach/fix', payload: {} });
    expect(res.statusCode).toBe(401);
  });
});

describe('The rule comes back', () => {
  it('in a question of its own, and a right answer is noticed', async () => {
    const { say, state, partner, coach, turns, store, id } = await setup();
    await say(MARKET);
    state.found = [];
    await say('We bought some apples and bread there');
    expect(partner.at(-1)).not.toContain('so that the answer needs');
    await say('My mother likes that place very much');
    expect(partner.at(-1)).toContain('so that the answer needs the past simple');
    expect(partner.at(-1)).toContain('"I go to" for "I went to"');
    expect((await turns()).map((turn) => turn.practises)).toEqual([
      undefined,
      undefined,
      'past_simple',
    ]);

    state.analysis = { practised: 'right' };
    const { practisedRule } = await say('Last weekend I visited my aunt in Bukhara');
    expect(coach.mock.calls.at(-1)![0].practised).toContain('the past simple');
    expect(practisedRule).toBe('O‘tgan zamon');
    // As good as a card that was known: it is due later now
    expect((await store.listMistakes(id))[0]).toMatchObject({
      intervalDays: 2,
      lastUsedAt: expect.any(String),
    });
    expect((await say('It was very nice to see her again')).practisedRule).toBeNull();
  });

  it('is not credited when it went wrong again, or when nothing was asked for', async () => {
    const { say, state, store, id } = await setup();
    state.analysis = { practised: 'right' };
    expect((await say(MARKET)).practisedRule).toBeNull();
    state.found = [];
    await say('We bought some apples and bread there');
    await say('My mother likes that place very much');
    state.found = [mistake({ said: 'I visit my aunt', correct: 'I visited my aunt' })];
    expect((await say('Last weekend I visit my aunt in Bukhara')).practisedRule).toBeNull();
    expect((await store.listMistakes(id)).every((item) => item.lastUsedAt === null)).toBe(true);
  });

  it('also on another day, from the notebook', async () => {
    const { say, state, store, id, partner } = await setup();
    const saved = await store.noteMistake(id, { ...mistake({ rule: 'articles' }), source: 'exam' });
    const yesterday = shiftDateKeyDays(getTashkentDateKey(), -1);
    const all = (store as unknown as { mistakes: Map<string, { createdAt: string }> }).mistakes;
    all.get(saved.id)!.createdAt = `${yesterday}T08:00:00.000Z`;
    state.found = [];
    await say('I like walking in the old town');
    await say('There are many small shops there');
    expect(partner.at(-1)).not.toContain('so that the answer needs');
    await say('My favourite one sells old books');
    expect(partner.at(-1)).toContain('so that the answer needs the articles');
  });
});

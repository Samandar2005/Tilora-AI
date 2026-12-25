import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  describeEvents,
  eventToAskAbout,
  mergeEvents,
  questionAbout,
  whenIs,
  type LearnerEvent,
} from '../src/domain/learnerEvents.js';
import {
  describePartner,
  PARTNERS,
  partnerOf,
  withoutIntroduction,
} from '../src/domain/partners.js';
import { nextMove } from '../src/domain/talkRhythm.js';
import {
  analyzeAndUpdateLearnerMemory,
  triggerBackgroundMemoryAnalysis,
} from '../src/integrations/learnerMemoryAi.js';
import { LiveVoiceAnalysisSchema } from '../src/integrations/liveVoiceCoach.js';
import { prepareSpeechText } from '../src/integrations/ttsRouter.js';
import type { GenerateOptions } from '../src/integrations/zeroBudgetRouter.js';
import {
  registerPiiIdentity,
  runWithPiiVault,
  sanitizeTextForFreeAi,
} from '../src/security/piiFilter.js';
import { buildApp } from '../src/server.js';
import { getTashkentDateKey, QuotaGuard } from '../src/services/quotaGuard.js';
import { shiftDateKeyDays } from '../src/domain/cefrProgress.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const TODAY = '2026-12-25'; // a Friday
const event = (what: string, date: string, askedOn: string | null = null): LearnerEvent => ({
  what,
  date,
  askedOn,
});

afterEach(() => {
  vi.useRealTimers();
});

describe('The partners', () => {
  it('are four different people, each with a voice, a thing and something to say', () => {
    const things = readFileSync(
      new URL('../../tma-web/src/lib/solidNames.ts', import.meta.url),
      'utf8',
    );
    for (const key of ['id', 'name', 'speaker', 'thing'] as const) {
      expect(new Set(PARTNERS.map((partner) => partner[key])).size).toBe(4);
    }
    for (const partner of PARTNERS) {
      expect(things).toContain(`'${partner.thing}'`);
      expect(new Set(Object.values(partner.about)).size).toBe(4);
      expect(partner.about.uz_cyrl).toMatch(/^[^a-z]+$/i);
      expect(partner.about.ru).toMatch(/^[^a-z]+$/i);
      for (const { tell, ask, ideas } of partner.starters) {
        expect(tell).toMatch(/[.!]$/);
        expect(ask).toMatch(/\?$/);
        expect(new Set(ideas).size).toBe(2);
      }
      expect(describePartner(partner, 'UK')).toContain(partner.home.UK);
      expect(describePartner(partner, 'US')).toContain('you are an AI');
    }
    expect(partnerOf('').id).toBe('emma');
    expect(partnerOf('nobody').id).toBe('emma');
    expect(partnerOf('leo').speaker).toBe('man2');
  });

  it('may say their own name, but never the learner’s', () => {
    runWithPiiVault(() => {
      registerPiiIdentity({ displayName: 'Dilnoza Karimova', username: null });
      expect(prepareSpeechText('Hi! I’m Emma. How are you?')).toBe('Hi! I’m Emma. How are you?');
      expect(prepareSpeechText('Nice to meet you, Dilnoza. My name is Leo.')).toBe(
        'Nice to meet you. My name is Leo.',
      );
      expect(prepareSpeechText('My name is Rustam. I am happy.')).not.toContain('Rustam');

      // What they said about themselves must not hide who they are in the next prompt
      const leo = partnerOf('leo');
      const said = withoutIntroduction('Hi! I’m Leo. My name is Leo, really.', leo);
      expect(said).toBe('Hi! Leo here. Leo here, really.');
      const prompt = `You: ${said}\nLearner: My name is Rustam. Nice to meet you, Leo.`;
      const { sanitizedText } = sanitizeTextForFreeAi(prompt);
      expect(sanitizedText).toContain('Nice to meet you, Leo.');
      expect(sanitizedText).not.toContain('Rustam');
    });
  });
});

describe('The rhythm of a talk', () => {
  const ai = (text: string) => ({ role: 'ai' as const, text });
  const me = (text: string) => ({ role: 'user' as const, text });
  const asked = [
    ai('What did you do?'),
    me('I went to the market with my mum'),
    ai('Was it busy?'),
  ];
  const heard = 'Yes, there were a lot of people there';

  it('does not let the partner ask after every sentence', () => {
    expect(nextMove({ history: [], heard, cefrLevel: 'B1' })).toContain('End with one question');
    expect(nextMove({ history: asked, heard, cefrLevel: 'B1' })).toContain('do NOT ask');
    expect(nextMove({ history: asked, heard, cefrLevel: 'A2' })).toContain('End with one question');
    const told = [...asked, me(heard), ai('I love markets like that.')];
    expect(nextMove({ history: told, heard, cefrLevel: 'B1' })).toContain('End with one question');
  });

  it('answers questions first, also without a question mark', () => {
    for (const question of [
      'Do you have a dog?',
      'and what do you think about it',
      'I like tea. What about you',
      'where do you live',
    ]) {
      expect(nextMove({ history: [], heard: question, cefrLevel: 'B1' })).toMatch(
        /answer it first/,
      );
    }
    for (const statement of ['I know what you mean', 'When I was a child I lived in Bukhara']) {
      const move = nextMove({ history: [], heard: statement, cefrLevel: 'B1' });
      if (statement.startsWith('I know')) expect(move).not.toMatch(/answer it first/);
    }
  });

  it('makes it easier for somebody who answers in a word or two', () => {
    const history = [ai('How was your day?'), me('It was good.'), ai('What did you do?')];
    expect(nextMove({ history, heard: 'I worked.', cefrLevel: 'B1' })).toContain('simple choice');
    expect(nextMove({ history, heard, cefrLevel: 'B1' })).not.toContain('simple choice');
  });
});

describe('Events in the learner’s life', () => {
  const merge = (over: Partial<Parameters<typeof mergeEvents>[0]>) =>
    mergeEvents({ known: [], found: [], lines: [], forgotten: [], today: TODAY, ...over });
  const lines = ['I have a job interview at a bank on Monday', 'My brother gets married soon'];

  it('are kept when the learner spoke of them, and only with a real day', () => {
    const found = [
      { what: 'My job interview at a bank.', date: '2026-12-28', told: false },
      { what: 'chess tournament', date: '2026-12-29', told: false }, // never said
      { what: 'brother’s wedding', date: '2027-02-31', told: false }, // no such day
      { what: 'interview practice', date: '2024-01-01', told: false }, // long over
    ];
    expect(merge({ found, lines })).toEqual([event('job interview at a bank', '2026-12-28')]);
  });

  it('move, end, and are not repeated in other words', () => {
    const known = [event('job interview at a bank', '2026-12-28', TODAY)];
    const moved = [{ what: 'job interview', date: '2026-12-30', told: false }];
    expect(merge({ known, found: moved })).toEqual([
      event('job interview at a bank', '2026-12-30'), // may be asked about again
    ]);
    const past = [event('driving test', '2026-12-23')];
    const told = [{ what: 'driving test', date: '2026-12-23', told: true }];
    expect(merge({ known: past, found: told })).toEqual([
      event('driving test', '2026-12-23', TODAY),
    ]);
    expect(merge({ known: [event('exam', '2026-12-10')] })).toEqual([]);
  });

  it('stay away when they were deleted, but a later one of the same kind may come', () => {
    const forgotten = ['job interview at a bank (2026-12-28)'];
    const found = [{ what: 'job interview', date: '2026-12-28', told: false }];
    expect(merge({ found, lines, forgotten })).toEqual([]);
    expect(merge({ found: [{ ...found[0], date: '2027-02-01' }], lines, forgotten })).toHaveLength(
      1,
    );
  });

  it('are asked about once before and once after', () => {
    expect(eventToAskAbout([event('exam', '2026-12-28')], TODAY)).toBeNull(); // too early
    expect(eventToAskAbout([event('exam', '2026-12-26')], TODAY)?.what).toBe('exam');
    expect(eventToAskAbout([event('exam', '2026-12-26', TODAY)], TODAY)).toBeNull();
    expect(eventToAskAbout([event('exam', '2026-12-24', '2026-12-23')], TODAY)?.what).toBe('exam');
    expect(eventToAskAbout([event('exam', '2026-12-24', TODAY)], TODAY)).toBeNull();
    // What is over comes before what is coming
    const both = [event('trip', '2026-12-20'), event('test', '2026-12-24'), event('exam', TODAY)];
    expect(eventToAskAbout(both, TODAY)?.what).toBe('test');
  });

  it('are put into words', () => {
    expect(['2026-12-24', TODAY, '2026-12-26', '2026-12-28', '2027-01-10'].map((d) => whenIs(d, TODAY))).toEqual([
      'yesterday', 'today', 'tomorrow', 'in 3 days, on Monday', 'in 16 days',
    ]); // prettier-ignore
    expect(describeEvents([event('exam', '2026-12-23', '2026-12-24')], TODAY)).toEqual([
      'exam (2 days ago, already talked about)',
    ]);
    expect(questionAbout(event('trip to Samarkand', '2026-12-20'), TODAY).text).toContain(
      'How was your trip to Samarkand?',
    );
    expect(questionAbout(event('exam', TODAY), TODAY).text).toContain('Today is the day');
    expect(questionAbout(event('exam', '2026-12-26'), TODAY).text).toContain('tomorrow');
  });
});

const llmAnswer = (data: object) => ({
  provider: 'groq-llama-3.3' as const,
  data: JSON.stringify(data),
  sessionUuid: 's',
  latencyMs: 1,
  attempts: [],
});

async function setup(over: { aiHelps?: number; aiIsDown?: boolean } = {}) {
  const store = new InMemoryTiloraStore();
  const state = {
    aiIsDown: over.aiIsDown ?? false,
    opening: 'Hi! My dog ate my breakfast today. What did you have?',
  };
  /** Who the AI is, as it leaves the server. */
  const sent: string[] = [];
  const llm = vi.fn(async (_prompt: string, _task: string, options?: GenerateOptions) => {
    sent.push(sanitizeTextForFreeAi(options?.systemInstruction ?? '').sanitizedText);
    if (state.aiIsDown) throw new Error('no provider left');
    return llmAnswer(
      options?.systemInstruction?.startsWith('# TALK OPENING')
        ? {
            opening: state.opening,
            ideas: [{ english: 'I had tea and bread.' }, { english: 'I skipped it.' }],
          }
        : { reply: 'I see. I had the same last year.', ideas: [] },
    );
  });
  const speak = vi.fn(async (params: { text: string; speaker?: string }) => ({
    provider: 'kokoro-82m' as const,
    audioBuffer: Buffer.from(params.text),
    mimeType: 'audio/wav',
    latencyMs: 1,
  }));
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeVocabAi: over.aiHelps ?? 50 }),
    generateLlmFn: llm,
    synthesizeFn: speak,
    analyzeMemoryFn: async () => null,
    runDualVoiceCoachFn: async ({ history = [] }) => {
      for (const line of history) sanitizeTextForFreeAi(line.text); // as the real one does
      return {
        analysis: LiveVoiceAnalysisSchema.parse({ heard_transcript: 'x', words: [], mistakes: [] }),
        uzbekFeedbackAudioBase64: '',
        uzbekFeedbackMimeType: 'audio/wav',
        englishDemoAudioBase64: '',
        englishDemoMimeType: 'audio/wav',
        providers: { analyzer: 'test', feedbackTts: 'none', englishDemoTts: 'none' },
        sessionUuid: 's',
        latencyMs: 1,
      };
    },
  });
  const { token, user } = (
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'learner', displayName: 'Dilnoza', password: 'test-password' },
    })
  ).json();
  const id = user.id as string;
  const ask = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      headers: { authorization: `Bearer ${token}` },
      payload,
    });
  const open = async (payload: object = {}) => {
    const res = await ask('POST', '/coach/open', payload);
    expect(res.statusCode, res.payload).toBe(200);
    return res.json();
  };
  const say = async (textInput: string, more: object = {}) => {
    const res = await ask('POST', '/coach/turn', { textInput, ...more });
    const events = res.payload
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    return events.find((it) => it.type === 'reply');
  };
  const remember = (events: LearnerEvent[]) =>
    store.upsertLearnerMemoryProfile({
      userId: id, personaSummary: 'Works in a bank.', knownFacts: ['Has two cats'], strengths: [],
      weaknesses: [], recurringInterests: [], recommendedFocus: [], coachDirective: '',
      summaryLocalized: '', analyzedTurnsCount: 1, events,
    }); // prettier-ignore
  const systemOf = (call = -1) => llm.mock.calls.at(call)?.[2]?.systemInstruction ?? '';
  return { app, store, state, sent, llm, speak, id, ask, open, say, remember, systemOf };
}

describe('A talk the partner begins', () => {
  it('starts with a line that is saved, and goes on with the same person', async () => {
    const { open, say, store, id, systemOf, llm, ask } = await setup();
    const opening = await open({ partner: 'jack', conversationContext: 'work_it' });
    expect(opening).toMatchObject({
      text: 'Hi! My dog ate my breakfast today. What did you have?',
      ideas: [{ english: 'I had tea and bread.', level: 'A2' }, { level: 'B1' }],
      thread: { partner: 'jack', turnsCount: 1 },
    });
    const usage = () => store.getDailyQuota(id, getTashkentDateKey());
    // Not a message of the learner: hearing an opening is not practice yet
    expect(await usage()).toMatchObject({ vocabAiUsed: 1, textTurnsUsed: 0, voiceSecUsed: 0 });
    expect(systemOf()).toContain('You are Jack');
    expect(systemOf()).toContain('never talked before');
    expect((await store.getUserById(id))?.partner).toBe('jack');

    const threadId = opening.thread.id;
    // Another choice does not change who a running talk is with
    const reply = await say('I had some eggs with my family', { threadId, partner: 'leo' });
    expect(reply.thread).toMatchObject({ id: threadId, partner: 'jack', turnsCount: 2 });
    expect(systemOf()).toMatch(/^# TALK PARTNER\nYou are Jack/);
    expect(llm.mock.calls.at(-1)?.[0]).toContain('You: Hi! My dog ate my breakfast');
    const thread = (await store.getChatThread(id, threadId))!;
    expect(thread.title).toContain('I had some eggs');
    expect(thread.turnsJson.map((turn) => turn.heardText)).toEqual([
      '',
      'I had some eggs with my family',
    ]);

    const listed = (await ask('GET', '/coach/conversations?kind=live_coach')).json().threads;
    expect(listed).toMatchObject([{ id: threadId, partner: 'jack' }]);
    expect((await ask('GET', '/account/me')).json().user.partner).toBe('jack');

    // They know each other now, and the partner does not begin the same way twice
    await open({});
    expect(systemOf()).toContain('You are Jack');
    expect(systemOf()).toContain('do not introduce yourself');
    const prompt = llm.mock.calls.at(-1)![0];
    expect(prompt).toContain('You last talked today');
    expect(prompt).toContain('- I had some eggs with my family');
    expect(prompt).toContain('- Hi! My dog ate my breakfast');
  });

  it('does not begin twice the same way, even when the AI repeats itself', async () => {
    const { open, say, state } = await setup();
    state.opening = 'I went for a very cold run this morning before work. What did you do yesterday?';
    const first = await open({ partner: 'jack' });
    expect(first.text).toBe(state.opening);
    await say('I went to the cinema with my friends', { threadId: first.thread.id });
    const second = await open({ partner: 'jack' });
    expect(second.text).toMatch(/^Hi again! /);
    expect(partnerOf('jack').starters.some(({ tell }) => second.text.includes(tell))).toBe(true);
    // Somebody else may say it for the first time
    expect((await open({ partner: 'grace' })).text).toBe(state.opening);
  });

  it('is still itself after it has said its name', async () => {
    const { open, say, state, sent } = await setup();
    state.opening = 'Hi, I’m Leo! It rained all the way from Kansas.';
    const { thread } = await open({ partner: 'leo' });
    await say('It is cold here today and I like it', { threadId: thread.id });
    expect(sent.at(-1)).toContain('You are Leo from');
  });

  it('keeps one unanswered opening at most, and never a talk that was answered', async () => {
    const { open, say, store, id } = await setup();
    await open();
    const second = await open({ partner: 'grace' });
    expect((await store.listChatThreads(id)).map((it) => it.id)).toEqual([second.thread.id]);
    await say('I am fine and happy today', { threadId: second.thread.id });
    await open();
    expect(await store.listChatThreads(id)).toHaveLength(2);
  });

  it('begins with a prepared line when no AI answers, and gives the turn back', async () => {
    const { open, store, id } = await setup({ aiIsDown: true });
    const emma = partnerOf('emma');
    const first = await open();
    expect(first.text).toMatch(/^Hi! I’m Emma\. /);
    expect(emma.starters.some(({ tell, ask }) => first.text.endsWith(`${tell} ${ask}`))).toBe(true);
    expect(first.ideas).toHaveLength(2);
    expect((await store.getDailyQuota(id, getTashkentDateKey())).vocabAiUsed).toBe(0);
    // Another line next time
    const seen = new Set([first.text]);
    for (let i = 0; i < 3; i += 1) seen.add((await open()).text);
    expect(seen.size).toBeGreaterThan(1);
    const topic = await open({ conversationContext: 'dispatch' });
    expect(topic.text).toContain('dispatcher');
    const own = await open({ conversationContext: 'daily_life: my new flat' });
    expect(own.text).toContain('something on your mind');
  });

  it('begins also when the AI has nothing left for today', async () => {
    const { open, llm } = await setup({ aiHelps: 1 });
    await open();
    const calls = llm.mock.calls.length;
    const second = await open();
    expect(llm.mock.calls).toHaveLength(calls);
    expect(second.text).toContain('Emma');
    expect(second.ideas).toHaveLength(2);
  });

  it('asks about what matters in the learner’s life, once', async () => {
    const { open, remember, store, id, systemOf, state } = await setup();
    const yesterday = shiftDateKeyDays(getTashkentDateKey(), -1);
    await remember([event('job interview', yesterday)]);
    await open({ conversationContext: 'ielts_dtm' }); // somebody who picked a topic gets it
    expect(systemOf()).not.toContain('ask how it went');
    expect(systemOf()).toContain('job interview (yesterday)');
    await open();
    expect(systemOf()).toContain('their job interview (yesterday): ask how it went');
    expect((await store.getLearnerMemoryProfile(id))?.events).toEqual([
      event('job interview', yesterday, getTashkentDateKey()),
    ]);
    await open();
    expect(systemOf()).not.toContain('ask how it went');

    state.aiIsDown = true;
    await remember([event('driving test', yesterday)]);
    expect((await open()).text).toContain('How was your driving test?');
  });

  it('lists the partners, and refuses somebody who does not exist', async () => {
    const { ask, app } = await setup();
    const { partners } = (await ask('GET', '/partners')).json();
    expect(partners.map((it: { name: string }) => it.name)).toEqual([
      'Emma',
      'Jack',
      'Grace',
      'Leo',
    ]);
    expect(partners[0]).not.toHaveProperty('life');
    expect((await ask('POST', '/coach/open', { partner: 'nobody' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/v1/partners' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/v1/coach/open' })).statusCode).toBe(401);
  });
});

describe('What the AI remembers of events', () => {
  const inDays = (days: number) => shiftDateKeyDays(getTashkentDateKey(), days);

  it('finds them in talks, but not in role-plays', async () => {
    const { store, id, say } = await setup();
    await say('I have a job interview at a bank tomorrow');
    await store.upsertChatThread({
      userId: id,
      kind: 'roleplay',
      title: 'VISA',
      historyJson: [{ role: 'user', text: 'My flight to Boston is on Sunday' }],
    });
    let prompt = '';
    const generateFn = vi.fn(async (asked: string) => {
      prompt = asked;
      return llmAnswer({
        known_facts: ['Has a cat'],
        events: [
          { what: 'job interview at a bank', date: inDays(1), already_told: false },
          { what: 'flight to Boston', date: inDays(2) },
          { what: 42, date: 'soon' },
        ],
      });
    });
    const memory = await analyzeAndUpdateLearnerMemory(store, id, { generateFn });
    expect(memory?.events).toEqual([event('job interview at a bank', inDays(1))]);
    expect(prompt).toContain(`"saidOn":"${getTashkentDateKey()} (`);
    expect(prompt).toContain('"inRolePlay":true');
    // An analysis that finds nothing new keeps what there is
    generateFn.mockImplementation(async () => llmAnswer({ known_facts: [] }));
    expect((await analyzeAndUpdateLearnerMemory(store, id, { generateFn }))?.events).toHaveLength(
      1,
    );
  });

  it('does not write back what was deleted while it was thinking', async () => {
    const { store, id, say, ask, remember } = await setup();
    await say('I have a job interview at a bank tomorrow');
    await remember([event('job interview', inDays(1)), event('dentist', inDays(3))]);
    const generateFn = vi.fn(async () => {
      const res = await ask('PATCH', '/memory/profile', {
        forgetEvent: { what: 'job interview', date: inDays(1) },
      });
      expect(res.json().memory.events).toEqual([event('dentist', inDays(3))]);
      await ask('PATCH', '/memory/profile', { forget: 'Has two cats' });
      return llmAnswer({
        known_facts: ['Has two cats', 'Works in a bank'],
        events: [{ what: 'job interview at a bank', date: inDays(1) }],
      });
    });
    const memory = await analyzeAndUpdateLearnerMemory(store, id, { generateFn });
    expect(memory?.events).toEqual([event('dentist', inDays(3))]);
    expect(memory?.knownFacts).toEqual(['Works in a bank']);
    const cleared = (await ask('PATCH', '/memory/profile', { clear: true })).json().memory;
    expect(cleared.events).toEqual([]);
    expect(cleared.forgotten).toContain(`dentist (${inDays(3)})`);
  });

  it('looks at the end of a talk too, when the pause between two analyses is over', async () => {
    const { store, id, say } = await setup();
    await say('I have a job interview at a bank tomorrow');
    const generateFn = vi.fn(async () => llmAnswer({}));
    await analyzeAndUpdateLearnerMemory(store, id, { generateFn });
    expect(generateFn).toHaveBeenCalledTimes(1);
    vi.useFakeTimers({ now: Date.now() });
    for (let i = 0; i < 3; i += 1) {
      triggerBackgroundMemoryAnalysis(store, id, { generateFn });
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(generateFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await vi.waitFor(() => expect(generateFn).toHaveBeenCalledTimes(2));
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(generateFn).toHaveBeenCalledTimes(2); // nobody asked again
  });
});

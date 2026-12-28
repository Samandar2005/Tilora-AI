import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { env } from '../src/config/env.js';
import { Exchanges } from '../src/domain/liveExchanges.js';
import type { AccentAnalysisResult } from '../src/integrations/accentAnalyzer.js';
import type { LiveVoiceEvents, OpenLiveVoice } from '../src/integrations/geminiLive.js';
import { openGeminiLive } from '../src/integrations/geminiLive.js';
import type { GenerateOptions } from '../src/integrations/zeroBudgetRouter.js';
import { partnerOf } from '../src/domain/partners.js';
import { buildLivePrompt } from '../src/prompts/livePrompt.js';
import { buildApp } from '../src/server.js';
import { LearnerClips } from '../src/services/learnerClips.js';
import { voicedSeconds, type LiveMessage } from '../src/services/liveTalk.js';
import { getTashkentDateKey, QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

/** A tenth of a second of 16 kHz PCM. */
const sound = (loudness = 9_000) => {
  const pcm = Buffer.alloc(3_200);
  for (let i = 0; i < 1_600; i += 1)
    pcm.writeInt16LE(Math.round(Math.sin(i / 9) * loudness), i * 2);
  return pcm;
};
/** Words with the little gaps that every speech has. */
const speech = (seconds: number) =>
  Array.from({ length: seconds * 10 }, (_, i) => sound(i % 5 === 4 ? 40 : 9_000));

/** Messages of the line itself, which are not counted. */
type LineMessage =
  | { type: 'beat'; got: number }
  | { type: 'back'; got: number; from: number }
  | { type: 'error'; error: string };
type Told = LiveMessage | LineMessage;
const isCounted = ({ type }: Told) => !['beat', 'back', 'error'].includes(type);

const closers: Array<() => unknown> = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const close of closers.splice(0)) await close();
});
/** Only the seconds of a call are played fast; connections need the real time. */
const fastSeconds = () => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
const pass = async (seconds: number) => {
  for (let i = 0; i < seconds; i += 1) {
    vi.advanceTimersByTime(1_000);
    await new Promise((resolve) => setTimeout(resolve, 3));
  }
};

const rated = (over: Partial<AccentAnalysisResult> = {}): AccentAnalysisResult => ({
  intelligibility_pct: 71.4,
  accent_influence: "O'rta",
  estimated_cefr: 'B1',
  words: ['I', 'think', 'we', 'went', 'by', 'train'].map((word) => ({
    word,
    score: word === 'think' ? 41 : 92,
    color: word === 'think' ? ('red' as const) : ('green' as const),
    uz_rule_id: word === 'think' ? 1 : null,
    tip_localized: word === 'think' ? 'Tilni tishlar orasiga qo‘ying.' : '',
    ...(word === 'think' ? { sound: { expected: 'θ', heard: 's' } } : {}),
  })),
  summary_localized: '',
  sounds: [{ ruleId: 1, score: 41 }],
  accentProvider: 'azure-f0',
  sessionUuid: 's',
  latencyMs: 1,
  ...over,
});

async function setup(
  over: {
    proLiveSec?: number;
    trialSec?: number;
    open?: OpenLiveVoice;
    pro?: boolean;
    transcript?: string;
    rate?: () => Promise<AccentAnalysisResult>;
  } = {},
) {
  const store = new InMemoryTiloraStore();
  let events!: LiveVoiceEvents;
  const voice = { sendAudio: vi.fn(), sendText: vi.fn(), close: vi.fn() };
  const openVoice = vi.fn<OpenLiveVoice>(
    over.open ??
      (async (_params, given) => {
        events = given;
        return voice;
      }),
  );
  const generate = vi.fn(async (_prompt: string, _task: string, options?: GenerateOptions) => ({
    provider: 'groq-llama-3.3' as const,
    data: options?.systemInstruction?.startsWith('# GOAL CHECK')
      ? '{"goals_done":["g1","g9"]}'
      : options?.systemInstruction?.startsWith('# NOTES AFTER A CALL')
        ? '{"remember":[{"text":"Shifokor bo‘lib ishlaydi","date":null,"replaces":[1]}]}'
        : '{}',
    sessionUuid: 's',
    latencyMs: 1,
    attempts: [],
  }));
  const transcribe = vi.fn(async (_params: { audioBuffer: Buffer }) => ({
    provider: 'groq-whisper' as const,
    transcript: over.transcript ?? 'I think we went by train.',
    sessionUuid: 's',
    latencyMs: 1,
  }));
  const rate = vi.fn(async (_params: { audioBuffer: Buffer }) =>
    (over.rate ?? (async () => rated()))(),
  );
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, {
      proLiveSec: over.proLiveSec ?? 60,
      freeLiveSec: 0,
      freeLiveTrialSec: over.trialSec ?? 60,
    }),
    openLiveVoiceFn: openVoice,
    generateLlmFn: generate,
    transcribeFn: transcribe as never,
    analyzeAccentFn: rate as never,
    analyzeMemoryFn: async () => null,
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  closers.push(() => app.close());
  const { port } = app.server.address() as AddressInfo;
  const register = async (username: string) =>
    (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { username, displayName: 'Dilnoza Karimova', password: 'test-password' },
      })
    ).json() as { token: string; user: { id: string } };
  const { token, user } = await register('learner');
  if (over.pro !== false) store.setUserPro(user.id, true);

  /** Sends a first message and collects what comes back. */
  const connect = async (
    first: object,
    url = `ws://127.0.0.1:${port}/api/v1/live`,
    options = {},
  ) => {
    const ws = new WebSocket(url, options);
    const told: Told[] = [];
    const played: Buffer[] = [];
    ws.on('message', (data, isBinary) => {
      if (isBinary) played.push(data as Buffer);
      else told.push(JSON.parse(String(data)));
    });
    const closed = new Promise<number>((resolve) => ws.on('close', resolve));
    await new Promise((resolve, reject) => {
      ws.on('open', resolve);
      ws.on('error', reject);
    });
    ws.send(JSON.stringify(first));
    const hear = <T extends Told['type']>(type: T) =>
      vi.waitFor(
        () => {
          const found = told.find((message) => message.type === type);
          expect(found, `${type} in ${JSON.stringify(told)}`).toBeDefined();
          return found as Extract<Told, { type: T }>;
        },
        { timeout: 3_000 },
      );
    const counted = () => told.filter(isCounted).length + played.length;
    return { ws, told, played, closed, hear, counted };
  };
  const call = (start: object = {}, url?: string, options?: object) =>
    connect({ type: 'start', token, ...start }, url, options);
  const comeBack = (id: string, got: number, as = token) =>
    connect({ type: 'back', token: as, call: id, got });
  const usage = () => store.getDailyQuota(user.id, getTashkentDateKey());
  const read = async (threadId: string | null) =>
    (
      await app.inject({
        url: `/api/v1/coach/conversations/${threadId}?rated=1`,
        headers: { authorization: `Bearer ${token}` },
      })
    ).json().thread;
  return {
    app,
    store,
    port,
    register,
    call,
    comeBack,
    usage,
    read,
    openVoice,
    voice,
    generate,
    transcribe,
    rate,
    userId: user.id,
    events: () => events,
  };
}

describe('A call with the Uzbek companion', () => {
  const mate = { person: 'jahongir', mode: 'free', uiLang: 'uz_latn', isOpen: true };

  it('speaks Uzbek with a voice of its own, and stays apart from the English talks', async () => {
    const { call, openVoice, voice, events, store, userId, usage, rate } = await setup();
    await store.addMateFacts(userId, [{ text: 'Bankda ishlaydi', date: null }]);
    const line = await call({ mate });
    await line.hear('ready');
    const wanted = openVoice.mock.calls[0][0];
    expect(wanted).toMatchObject({ uzbekVoice: 'ru-ru-concierge-1' });
    expect(wanted.system).toContain('only in Uzbek');
    expect(wanted.system).toContain('Bankda ishlaydi');
    expect(wanted.system).toContain('No subject is closed');
    expect(wanted.system).not.toMatch(/undefined|\[object/);
    expect(voice.sendText.mock.calls[0][0]).toContain('Jahongir');

    events().onSaid('Assalomu alaykum!');
    events().onTurnEnd();
    for (const piece of speech(4)) line.ws.send(piece);
    events().onHeard("Men endi shifokorman, siyosat haqida gaplashsak bo'ladimi?");
    events().onSaid("Bo'ladi-da!");
    events().onTurnEnd();
    line.ws.send(JSON.stringify({ type: 'stop' }));
    const end = await line.hear('end');
    expect(end).toMatchObject({ reason: 'stop', turnsCount: 1, isRating: false });
    expect(end.learned.map((fact) => fact.text)).toEqual(['Shifokor bo‘lib ishlaydi']);
    expect((await store.listMateFacts(userId)).map((fact) => fact.text)).toEqual([
      'Shifokor bo‘lib ishlaydi', // instead of the bank
    ]);
    const [thread] = await store.listChatThreads(userId, 'mate');
    expect(thread).toMatchObject({ id: end.threadId, partner: 'jahongir', contextPreset: 'free' });
    expect(thread.historyJson).toEqual([
      { role: 'ai', text: 'Assalomu alaykum!' },
      { role: 'user', text: 'Men endi shifokorman, siyosat haqida gaplashsak bo‘ladimi?' },
      { role: 'ai', text: 'Bo‘ladi-da!' },
    ]);
    expect(await store.listChatThreads(userId, 'live_coach')).toEqual([]);
    expect(rate).not.toHaveBeenCalled(); // nobody judges how Uzbek is pronounced
    expect((await usage()).liveSecUsed).toBe(5);
  });

  it('goes on with a talk that was held in writing', async () => {
    const { call, openVoice, voice, events, store, userId } = await setup();
    const before = await store.upsertChatThread({
      userId,
      kind: 'mate',
      title: 'Soliqlar',
      contextPreset: 'debate_against',
      customContext: 'Boylar ko‘proq soliq to‘lashi kerak',
      partner: 'malika',
      turnsJson: [],
      historyJson: [{ role: 'user', text: 'Bu adolatsizlik' }],
    });
    const line = await call({ mate: { ...mate, threadId: before.id } });
    await line.hear('ready');
    const wanted = openVoice.mock.calls[0][0];
    expect(wanted).toMatchObject({ uzbekVoice: 'pl-pl-podcaster-3' });
    expect(wanted.system).toContain('They: Bu adolatsizlik');
    expect(wanted.system).toContain('The learner is AGAINST it');
    expect(voice.sendText.mock.calls[0][0]).toContain('without greeting');
    events().onHeard('Davom etamiz');
    line.ws.send(JSON.stringify({ type: 'stop' }));
    expect((await line.hear('end')).threadId).toBe(before.id);
    const after = await store.getChatThread(userId, before.id);
    expect(after).toMatchObject({ title: 'Soliqlar', contextPreset: 'debate_against' });
    expect(after?.historyJson).toHaveLength(2);
  });

  it('leaves nothing behind when it is private', async () => {
    const { call, events, store, userId, generate } = await setup();
    const line = await call({ mate: { ...mate, isPrivate: true } });
    await line.hear('ready');
    events().onHeard('Men shifokorman');
    line.ws.send(JSON.stringify({ type: 'stop' }));
    expect(await line.hear('end')).toMatchObject({ threadId: null, turnsCount: 1, learned: [] });
    expect(await store.listChatThreads(userId, 'mate')).toEqual([]);
    expect(await store.listMateFacts(userId)).toEqual([]);
    expect(generate).not.toHaveBeenCalled();
  });

  it('shows the words in Cyrillic to those who read it, however they are cut', async () => {
    const { call, events, store, userId } = await setup();
    const line = await call({ mate: { ...mate, uiLang: 'uz_cyrl' } });
    await line.hear('ready');
    for (const piece of ['Yax', 's', "hi, o'", 'zingiz', ' eshit', 'ing']) events().onSaid(piece);
    events().onTurnEnd();
    await line.hear('turn');
    const said = line.told.flatMap((it) => (it.type === 'said' ? [it.text] : [])).join('');
    expect(said).toBe('Яхши, ўзингиз эшитинг');
    events().onHeard('Rahmat');
    line.ws.send(JSON.stringify({ type: 'stop' }));
    await line.hear('end');
    const [thread] = await store.listChatThreads(userId, 'mate');
    expect(thread.historyJson.map(({ text }) => text)).toEqual(['Яхши, ўзингиз эшитинг', 'Раҳмат']);
  });
});

describe('Putting a live talk together', () => {
  it('pairs what was said with what was answered, also when one interrupts', () => {
    const talk = new Exchanges();
    talk.said('Hi! How are');
    talk.said(' you?');
    talk.heard(' I am');
    talk.heard(' fine.');
    talk.said('Good. And what did you');
    talk.endAnswer(); // interrupted
    talk.heard('Wait, I have a question.');
    talk.said('Sure!');
    talk.close();
    talk.close(); // nothing is open any more
    expect(talk.list).toMatchObject([
      { heard: '', said: 'Hi! How are you?' },
      { heard: 'I am fine.', said: 'Good. And what did you' },
      { heard: 'Wait, I have a question.', said: 'Sure!' },
    ]);
    expect(new Set(talk.list.map((it) => it.id)).size).toBe(3);
  });

  it('puts words that are recognised late to the answer they were given', () => {
    const talk = new Exchanges();
    talk.said('How are you?');
    talk.endAnswer();
    talk.beginAnswer(); // the answer comes before the words
    talk.said('Glad to');
    talk.heard('I am');
    talk.heard(' fine.');
    talk.said(' hear it!');
    talk.endAnswer();
    talk.said(' Tell me more.'); // and its own last words after it
    talk.heard('Well,');
    talk.close();
    expect(talk.list).toMatchObject([
      { heard: '', said: 'How are you?' },
      { heard: 'I am fine.', said: 'Glad to hear it! Tell me more.' },
      { heard: 'Well,', said: '' },
    ]);
  });

  it('tells speaking from silence', () => {
    expect(voicedSeconds(sound())).toBeCloseTo(0.1);
    expect(voicedSeconds(sound(60))).toBe(0);
    expect(voicedSeconds(Buffer.alloc(0))).toBe(0);
  });

  it('keeps an answer without its pauses, and nothing the partner may have said into it', () => {
    const clips = new LearnerClips();
    const early = speech(3);
    for (const piece of early) clips.add(piece, true); // the partner is still speaking
    for (const piece of speech(2)) clips.add(piece, false);
    for (let i = 0; i < 20; i += 1) clips.add(sound(20), false); // thinks for two seconds
    for (const piece of speech(1)) clips.add(piece, false);
    const clip = clips.cut()!;
    expect(clip.voicedSec).toBeGreaterThan(3.5); // the last second before and three more
    expect(clip.voicedSec).toBeLessThan(4.2);
    expect(clip.pcm.byteLength / 32_000).toBeLessThan(5);
    expect(early[0].every((byte) => byte === 0)).toBe(true);
    expect(clips.cut()).toBeNull(); // nothing new
    for (const piece of speech(1)) clips.add(piece, false);
    expect(clips.cut()).toBeNull(); // too short to tell anything
    for (const piece of speech(3)) clips.add(piece, false);
    clips.mix();
    expect(clips.cut()).toBeNull(); // both spoke at once
    for (const piece of speech(2)) clips.add(piece, false);
    clips.mix();
    for (let i = 0; i < 5; i += 1) clips.add(sound(20), false);
    for (const piece of speech(3)) clips.add(piece, false);
    // After the first pause it was the learner alone
    expect(clips.cut()?.voicedSec).toBeCloseTo(2.9, 0);
    for (const piece of speech(3)) clips.add(piece, false);
    expect(clips.cut()?.voicedSec).toBeCloseTo(2.9, 0); // and the next answer is whole
  });

  it('asks the voice to behave like somebody on the phone', () => {
    const build = (over: object = {}) =>
      buildLivePrompt({
        cefrLevel: 'A2', targetAccent: 'UK', topic: 'Everyday life. Call me at +998 90 123 45 67.',
        scene: null, partner: partnerOf('grace'), memory: null, targetWords: ['reliable'], ...over,
      }); // prettier-ignore
    const { system, begin } = build();
    expect(system).toContain('interrupts you');
    expect(system).toContain('British');
    expect(system).toContain('reliable');
    expect(system).not.toContain('123 45 67');
    expect(system).not.toMatch(/undefined|null|\[REDACTED|SO FAR/);
    expect(system).toContain('You are Grace from Edinburgh');
    expect(begin).toContain('Greet the learner');
    expect(build({ question: 'How was your exam?' }).begin).toContain('How was your exam?');
  });
});

describe('A live talk', () => {
  it('runs from the first ring to a saved conversation', async () => {
    const { call, openVoice, voice, events, store, userId, usage } = await setup();
    const { ws, hear, told, played, closed } = await call({ context: 'work_it: my new job' });
    expect((await hear('ready')).secondsLeft).toBe(60);
    expect(openVoice.mock.calls[0][0]).toMatchObject({ targetAccent: 'US', speaker: 'woman' });
    expect(openVoice.mock.calls[0][0].system).toContain('my new job');
    expect(voice.sendText).toHaveBeenCalledWith(expect.stringContaining('Greet the learner'));
    // Five seconds are paid for, and all sixty are still to come
    expect((await hear('time')).secondsLeft).toBe(60);
    expect((await usage()).liveSecUsed).toBe(5);

    events().onSaid('Hi! How is the new job?');
    events().onAudio(Buffer.from([1, 2, 3, 4]));
    events().onTurnEnd();
    ws.send(sound());
    ws.send(sound());
    await vi.waitFor(() => expect(voice.sendAudio).toHaveBeenCalledTimes(2));
    events().onHeard('It is going');
    events().onHeard(' really well.');
    events().onSaid('That is great to');
    events().onInterrupted();
    await hear('interrupted');
    expect(played.map((pcm) => [...pcm])).toEqual([[1, 2, 3, 4]]);

    ws.send(JSON.stringify({ type: 'stop' }));
    const end = await hear('end');
    expect(end).toMatchObject({ reason: 'stop', turnsCount: 1, goalsDone: [], isRating: false });
    expect(end.quota?.liveSecRemaining).toBe(55);
    expect(await closed).toBe(1000);
    expect(voice.close).toHaveBeenCalledTimes(1);
    expect(told.map((m) => m.type)).toContain('turn');
    expect(told.map((m) => m.type)).not.toContain('beat'); // this client knows nothing of it

    const thread = (await store.getChatThread(userId, end.threadId!))!;
    expect(thread).toMatchObject({
      kind: 'live_coach',
      contextPreset: 'work_it',
      customContext: 'my new job',
    });
    expect(thread.turnsJson.map((turn) => [turn.heardText, turn.aiReply])).toEqual([
      ['', 'Hi! How is the new job?'],
      ['It is going really well.', 'That is great to'],
    ]);
    expect(thread.turnsJson.every((turn) => turn.live)).toBe(true);
    expect(thread.historyJson).toEqual([
      { role: 'ai', text: 'Hi! How is the new job?' },
      { role: 'user', text: 'It is going really well.' },
      { role: 'ai', text: 'That is great to' },
    ]);
    expect((await usage()).liveSecUsed).toBe(5);
    expect((await store.getUserById(userId))?.currentStreak).toBe(1);
  });

  it('is held with the partner the learner chose, who asks about their life once', async () => {
    const { call, openVoice, voice, events, store, userId } = await setup();
    const today = getTashkentDateKey();
    await store.upsertLearnerMemoryProfile({
      userId, personaSummary: '', knownFacts: [], strengths: [], weaknesses: [],
      recurringInterests: [], recommendedFocus: [], coachDirective: '', summaryLocalized: '',
      analyzedTurnsCount: 1, events: [{ what: 'math exam', date: today, askedOn: null }],
    }); // prettier-ignore
    const { ws, hear } = await call({ partner: 'leo' });
    await hear('ready');
    expect(openVoice.mock.calls[0][0]).toMatchObject({ speaker: 'man2' });
    expect(openVoice.mock.calls[0][0].system).toContain('You are Leo');
    expect(voice.sendText.mock.calls[0][0]).toContain('your math exam');
    events().onSaid('Hey! Ready for the exam?');
    events().onHeard('Yes, I think so.');
    ws.send('{"type":"stop"}');
    const end = await hear('end');
    expect(await store.getChatThread(userId, end.threadId!)).toMatchObject({ partner: 'leo' });
    expect((await store.getUserById(userId))?.partner).toBe('leo');
    await store.updateUserProfile(userId, { voices: { leo: 'man4' } });
    const second = await call();
    await second.hear('ready');
    expect(openVoice.mock.calls[1][0].system).toContain('You are Leo');
    expect(openVoice.mock.calls[1][0].speaker).toBe('man4'); // the voice the learner gave him
    expect(voice.sendText.mock.calls[1][0]).not.toContain('math exam');
    second.ws.close();
  });

  it('plays a role and checks the goals afterwards', async () => {
    const { call, openVoice, voice, events, store, userId } = await setup();
    const { ws, hear } = await call({ scenarioSlug: 'visa-us-f1-student', targetAccent: 'UK' });
    await hear('ready');
    expect(openVoice.mock.calls[0][0]).toMatchObject({ speaker: 'man3', targetAccent: 'UK' });
    expect(openVoice.mock.calls[0][0].system).toContain('Consular Officer');
    expect(voice.sendText.mock.calls[0][0]).toContain('Your passport, please');
    await hear('time');
    events().onSaid('Why do you want to study there?');
    events().onHeard('Because the program is strong.');
    ws.close(); // an earlier client hangs up like that: what was said is kept all the same
    const thread = await vi.waitFor(async () => {
      const [found] = await store.listChatThreads(userId, 'roleplay');
      expect(found).toBeDefined();
      return found;
    });
    expect(thread.contextPreset).toBe('visa-us-f1-student');
    expect(thread.historyJson).toEqual([
      { role: 'ai', text: 'Why do you want to study there?' },
      { role: 'user', text: 'Because the program is strong.' },
    ]);
    expect(thread.turnsJson.at(-1)?.goalsDone).toEqual(['g1']);
  });

  it('has no end for Pro where none is set, and still notices that nobody is there', async () => {
    fastSeconds();
    const { call, events, usage, voice } = await setup({ proLiveSec: -1 });
    const { hear, told } = await call();
    expect((await hear('ready')).secondsLeft).toBeNull();
    for (let minute = 0; minute < 40; minute += 1) {
      events().onHeard('And then'); // more than any limit there was before
      vi.advanceTimersByTime(40_000);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(told.some((m) => m.type === 'end')).toBe(false);
    expect(told.flatMap((m) => (m.type === 'time' ? [m.secondsLeft] : []))).not.toContain(0);
    expect(voice.sendText.mock.calls.flat().join()).not.toContain('Say goodbye');
    expect((await usage()).liveSecUsed).toBeGreaterThan(1_500); // it is still counted
    await pass(46);
    const end = await hear('end');
    expect(end.reason).toBe('silence');
    expect(end.quota?.liveSecRemaining).toBe(999_999);
  });

  it('ends when the seconds are used up, or when nobody speaks', async () => {
    fastSeconds();
    const short = await setup({ proLiveSec: 25 });
    const { hear, told } = await short.call();
    await hear('ready');
    await hear('time');
    await pass(25);
    expect(await hear('end')).toMatchObject({ reason: 'limit', seconds: 25, threadId: null });
    expect(told.flatMap((m) => (m.type === 'time' ? [m.secondsLeft] : []))).toEqual([
      25, 20, 15, 10, 5,
    ]);
    expect((await short.usage()).liveSecUsed).toBe(25);
    // The rest of the day there is nothing left to begin with
    expect(await (await short.call()).hear('end')).toMatchObject({ reason: 'limit' });
    expect(short.openVoice).toHaveBeenCalledTimes(1);

    const quiet = await setup({ proLiveSec: 600 });
    const silent = await quiet.call();
    await silent.hear('time');
    for (let i = 0; i < 30; i += 1) vi.advanceTimersByTime(1_000);
    quiet.events().onHeard('Hm'); // somebody is still there
    for (let i = 0; i < 46; i += 1) vi.advanceTimersByTime(1_000);
    expect(await silent.hear('end')).toMatchObject({ reason: 'silence', turnsCount: 1 });
  });

  it('helps somebody who is stuck, and says goodbye before the time is up', async () => {
    fastSeconds();
    const { call, voice, events } = await setup({ proLiveSec: 60 });
    const { hear } = await call();
    await hear('time');
    const cues = () => voice.sendText.mock.calls.slice(1).map(([text]) => String(text));
    await pass(11);
    expect(cues()).toEqual([]);
    await pass(1);
    expect(cues()).toEqual([expect.stringContaining('may be stuck')]);
    events().onAudio(Buffer.alloc(480));
    events().onSaid('Take your time. Is it warm or cold?');
    events().onTurnEnd();
    await pass(10);
    expect(cues()).toHaveLength(1); // once is enough until the learner speaks
    events().onHeard('It is cold.');
    events().onAudio(Buffer.alloc(480));
    events().onSaid('Oh, wear a hat!');
    events().onTurnEnd();
    await pass(11);
    expect(cues()).toHaveLength(1);
    events().onHeard('I will.');
    events().onAudio(Buffer.alloc(480)); // in the middle of an answer nobody is cut short
    await pass(19); // 52 seconds
    expect(cues()).toHaveLength(1);
    await pass(1); // unless there is no time left
    expect(cues().at(-1)).toContain('Say goodbye now');
    await pass(6);
    expect(cues()).toHaveLength(2);
    await pass(1);
    expect(await hear('end')).toMatchObject({ reason: 'limit', seconds: 60 });
  });

  it('says so when the voice cannot be opened, and charges nothing for it', async () => {
    const down = await setup({
      open: async () => {
        throw new Error('429');
      },
    });
    expect(await (await down.call()).hear('end')).toMatchObject({ reason: 'unavailable' });
    expect((await down.usage()).liveSecUsed).toBe(0);
  });

  it('hangs up the voice when the learner leaves while it rings', async () => {
    let answer!: () => void;
    const voice = { sendAudio: vi.fn(), sendText: vi.fn(), close: vi.fn() };
    const { call, usage } = await setup({
      open: () =>
        new Promise((resolve) => {
          answer = () => resolve(voice);
        }),
    });
    const { ws, closed } = await call({ canComeBack: true });
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
    ws.close();
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 30));
    answer();
    await vi.waitFor(() => expect(voice.close).toHaveBeenCalled());
    expect((await usage()).liveSecUsed).toBeLessThanOrEqual(5);
  });

  it('shows that it is there while the talk is being saved', async () => {
    fastSeconds();
    const { call, events, generate } = await setup();
    const { ws, hear, told } = await call({
      scenarioSlug: 'visa-us-f1-student',
      canComeBack: true,
    });
    await hear('time');
    events().onHeard('Because the program is strong.');
    let judge!: () => void;
    const judged = generate.getMockImplementation()!;
    generate.mockImplementationOnce(async (...asked) => {
      await new Promise<void>((resolve) => {
        judge = resolve;
      });
      return judged(...asked);
    });
    ws.send('{"type":"stop"}');
    await vi.waitFor(() => expect(judge).toBeTypeOf('function'));
    await pass(4);
    await vi.waitFor(() => expect(told.filter((m) => m.type === 'beat')).toHaveLength(2));
    judge();
    expect(await hear('end')).toMatchObject({ reason: 'stop', goalsDone: ['g1'] });
  });

  it('is one at a time for each learner', async () => {
    const { call } = await setup();
    const first = await call();
    await first.hear('ready');
    const second = await call();
    expect(await first.hear('end')).toMatchObject({ reason: 'elsewhere' });
    await second.hear('ready');
  });

  it('takes nothing that is not a call', async () => {
    const { call, port, openVoice } = await setup();
    const stranger = await call({ token: 'not-a-real-token' });
    expect(await stranger.hear('error')).toMatchObject({ error: 'SESSION_ENDED' });
    expect(await stranger.closed).toBe(1008);
    const odd = await call({ type: 'hello' });
    expect(await odd.hear('error')).toMatchObject({ error: 'START_EXPECTED' });
    await expect(call({}, `ws://127.0.0.1:${port}/elsewhere`)).rejects.toThrow('404');
    const before = env.TMA_ALLOWED_ORIGIN;
    env.TMA_ALLOWED_ORIGIN = 'https://app.example';
    await expect(call({}, undefined, { origin: 'https://evil.example' })).rejects.toThrow('403');
    env.TMA_ALLOWED_ORIGIN = before;
    expect(openVoice).not.toHaveBeenCalled();
  });

  it('takes no more sound than a microphone can make', async () => {
    const { call, voice } = await setup();
    const { ws, hear } = await call();
    await hear('ready');
    for (let i = 0; i < 60; i += 1) ws.send(sound()); // six seconds at once
    ws.send('{"type":"stop"}');
    await hear('end');
    expect(voice.sendAudio.mock.calls.length).toBeLessThanOrEqual(24);
    expect(voice.sendAudio.mock.calls.length).toBeGreaterThan(10);
  });

  it('is saved when the server stops in the middle of it', async () => {
    const { app, call, events, store, userId } = await setup();
    const { hear } = await call({ canComeBack: true });
    await hear('time');
    events().onHeard('I was just telling you something.');
    closers.length = 0;
    await app.close();
    expect(await hear('end')).toMatchObject({ reason: 'unavailable', turnsCount: 1 });
    const [thread] = await store.listChatThreads(userId, 'live_coach');
    expect(thread.turnsJson[0].heardText).toBe('I was just telling you something.');
  });
});

describe('The first minute without Pro', () => {
  it('is free once, and not every day', async () => {
    fastSeconds();
    const { call, openVoice, store, userId, events } = await setup({ pro: false });
    const first = await call();
    expect((await first.hear('ready')).secondsLeft).toBe(60);
    events().onHeard('Hello!');
    await pass(20);
    first.ws.send('{"type":"stop"}');
    const { quota } = await first.hear('end');
    expect(quota).toMatchObject({ isPro: false, liveSecRemaining: 35 }); // 25 are paid for
    const second = await call(); // what is left can be used later
    expect((await second.hear('ready')).secondsLeft).toBe(35);
    await second.hear('time');
    events().onHeard('Hello again!');
    await pass(35);
    expect(await second.hear('end')).toMatchObject({ reason: 'limit', seconds: 35 });
    expect(await (await call()).hear('end')).toMatchObject({ reason: 'pro', threadId: null });
    expect(openVoice).toHaveBeenCalledTimes(2);

    const guard = new QuotaGuard(store, null, {
      freeLiveTrialSec: 60,
      freeLiveSec: 0,
      proLiveSec: 90,
    });
    const tomorrow = new Date(Date.now() + 24 * 3_600_000);
    expect((await guard.getQuotaState(userId, false, tomorrow)).liveSecRemaining).toBe(0);
    expect((await guard.getQuotaState(userId, true, tomorrow)).liveSecRemaining).toBe(90);
  });

  it('can be switched off, and opens no scene of Pro', async () => {
    const off = await setup({ pro: false, trialSec: 0 });
    expect(await (await off.call()).hear('end')).toMatchObject({ reason: 'pro' });
    expect(off.openVoice).not.toHaveBeenCalled();
    const on = await setup({ pro: false });
    const locked = (await on.store.listScenarios()).find((scene) => !scene.isFreeTier)!;
    const refused = await on.call({ scenarioSlug: locked.slug });
    expect(await refused.hear('end')).toMatchObject({ reason: 'pro' });
    expect(on.openVoice).not.toHaveBeenCalled();
  });
});

describe('A lost connection', () => {
  it('is taken up again, and nothing that was said gets lost', async () => {
    fastSeconds();
    const { call, comeBack, events, voice, store, userId, usage } = await setup();
    const first = await call({ canComeBack: true });
    const { call: id } = await first.hear('ready');
    await first.hear('time');
    events().onSaid('How was');
    events().onAudio(Buffer.from([1, 2]));
    await vi.waitFor(() => expect(first.counted()).toBe(5));
    first.ws.send(sound());
    await vi.waitFor(() => expect(voice.sendAudio).toHaveBeenCalledTimes(1));
    first.ws.terminate();
    await first.closed;
    events().onSaid(' your day?'); // goes on speaking to nobody
    events().onAudio(Buffer.from([3, 4]));
    await pass(20);
    expect((await usage()).liveSecUsed).toBe(5); // the time stands still meanwhile

    const second = await comeBack(id, 4); // the last piece of sound had not arrived
    expect(await second.hear('back')).toEqual({ type: 'back', got: 1, from: 4 });
    await vi.waitFor(() => expect(second.counted()).toBe(3));
    expect(second.told.at(-1)).toEqual({ type: 'said', text: ' your day?' });
    expect(second.played.map((pcm) => [...pcm])).toEqual([
      [1, 2],
      [3, 4],
    ]);
    for (const piece of speech(5)) second.ws.send(piece); // what was said meanwhile, all at once
    await vi.waitFor(() => expect(voice.sendAudio).toHaveBeenCalledTimes(51));
    events().onTurnEnd();
    events().onHeard('It was great.');
    second.ws.send('{"type":"stop"}');
    const end = await second.hear('end');
    expect(end).toMatchObject({ reason: 'stop', turnsCount: 1 });
    const thread = await store.getChatThread(userId, end.threadId!);
    expect(thread?.turnsJson.map((turn) => turn.aiReply || turn.heardText)).toEqual([
      'How was your day?',
      'It was great.',
    ]);
  });

  it('ends the call when nobody comes back, who is told so later', async () => {
    fastSeconds();
    const { call, comeBack, events, usage, register } = await setup();
    const { ws, hear, closed } = await call({ canComeBack: true });
    const { call: id } = await hear('ready');
    await hear('time');
    events().onHeard('Can you hear me?');
    ws.terminate();
    await closed;
    await pass(31);
    const late = await comeBack(id, 3);
    const end = await late.hear('end');
    expect(end).toMatchObject({ reason: 'lost', turnsCount: 1, seconds: 2 });
    expect(end.threadId).toBeTruthy();
    expect(await late.closed).toBe(1000);
    expect((await usage()).liveSecUsed).toBe(5);

    const { token: other } = await register('somebody');
    const nosy = await comeBack(id, 0, other);
    expect(await nosy.hear('error')).toMatchObject({ error: 'CALL_ENDED' });
    const unknown = await comeBack('no-such-call', 0);
    expect(await unknown.hear('error')).toMatchObject({ error: 'CALL_ENDED' });
  });

  it('is noticed when the line goes quiet, and forgets what has arrived', async () => {
    fastSeconds();
    const { call, comeBack, events } = await setup();
    const { ws, hear, told, counted } = await call({ canComeBack: true });
    const { call: id } = await hear('ready');
    await hear('time');
    events().onAudio(Buffer.from([1, 2]));
    await vi.waitFor(() => expect(counted()).toBe(4));
    ws.send(sound());
    ws.send(JSON.stringify({ type: 'beat', got: 4 }));
    await pass(2);
    await vi.waitFor(() => expect(told.at(-1)).toEqual({ type: 'beat', got: 1 }));
    await pass(12); // nothing comes any more, although the connection looks open
    const times = told.filter((message) => message.type === 'time');
    expect(times).toHaveLength(1);
    const next = await comeBack(id, 4);
    expect(await next.hear('back')).toMatchObject({ from: 4 });
    expect(next.played).toHaveLength(0);
    ws.send('{"type":"stop"}'); // the old connection has nothing to say
    events().onSaid('Go on.');
    await next.hear('said');
    expect(next.told.map((message) => message.type)).not.toContain('end');
  });
});

describe('A voice that is cut', () => {
  it('is replaced by one that knows what was said', async () => {
    const { call, events, openVoice, voice, read } = await setup();
    const { ws, hear, told } = await call();
    await hear('time');
    events().onAudio(Buffer.alloc(48));
    events().onSaid('Hi, I’m Emma! How is the new job?');
    events().onTurnEnd();
    events().onHeard('My name is Dilnoza and I like my job.');
    events().onAudio(Buffer.alloc(48));
    events().onSaid('That is great to');
    const old = events();
    old.onClosed('1011');
    await vi.waitFor(() =>
      expect(told.flatMap((m) => (m.type === 'line' ? [m.isUp] : []))).toEqual([false, true]),
    );
    const { system, speaker } = openVoice.mock.calls[1][0];
    expect(speaker).toBe('woman');
    expect(system).toContain('THE CALL SO FAR');
    expect(system).toContain('You: Hi, Emma here! How is the new job?');
    expect(system).toMatch(/Learner: .*I like my job\./);
    expect(system).not.toContain('Dilnoza');
    expect(voice.sendText.mock.calls.at(-1)?.[0]).toContain('"That is great to"');
    old.onSaid(' something from the past'); // means nothing any more
    events().onAudio(Buffer.alloc(48));
    events().onSaid('hear it!'); // another voice begins without a space
    events().onTurnEnd();
    expect(told.filter((message) => message.type === 'answer')).toHaveLength(2);
    ws.send('{"type":"stop"}');
    const { threadId } = await hear('end');
    expect((await read(threadId)).turnsJson.at(-1).aiReply).toBe('That is great to hear it!');
  });

  it('is told what still has to be answered', async () => {
    const { call, events, voice } = await setup();
    const { ws, hear, told } = await call();
    await hear('time');
    const lines = () => told.filter((m) => m.type === 'line').length;
    const cue = () => voice.sendText.mock.calls.at(-1)?.[0];
    events().onClosed('at the very beginning');
    await vi.waitFor(() => expect(lines()).toBe(2));
    expect(cue()).toContain('Greet the learner');

    events().onAudio(Buffer.alloc(48));
    events().onSaid('Hello! What is new?');
    events().onTurnEnd();
    events().onClosed('while nobody speaks');
    await vi.waitFor(() => expect(lines()).toBe(4));
    expect(voice.sendText).toHaveBeenCalledTimes(2); // it waits for the learner

    for (const piece of speech(1)) ws.send(piece);
    await vi.waitFor(() => expect(voice.sendAudio).toHaveBeenCalledTimes(10));
    events().onClosed('before anybody understood the words');
    await vi.waitFor(() => expect(lines()).toBe(6));
    expect(voice.sendAudio).toHaveBeenCalledTimes(20); // the new voice hears them again
    expect(voice.sendText).toHaveBeenCalledTimes(2);

    events().onClosed('again and again');
    expect(await hear('end')).toMatchObject({ reason: 'unavailable', threadId: null });
  });

  it('is given up after some tries, and the talk is kept', async () => {
    let opened = 0;
    let events!: LiveVoiceEvents;
    const { call, openVoice, usage } = await setup({
      open: async (_params, given) => {
        opened += 1;
        if (opened > 1) throw new Error('503');
        events = given;
        return { sendAudio: vi.fn(), sendText: vi.fn(), close: vi.fn() };
      },
    });
    const { hear } = await call();
    await hear('time');
    events.onHeard('Hello?');
    events.onClosed('gone');
    const end = await vi.waitFor(() => hear('end'), { timeout: 6_000 });
    expect(end).toMatchObject({ reason: 'unavailable', turnsCount: 1 });
    expect(end.threadId).toBeTruthy();
    expect(openVoice).toHaveBeenCalledTimes(4);
    expect((await usage()).liveSecUsed).toBe(5);
  });
});

describe('How the learner sounded in a call', () => {
  const talkTo = async (kit: Awaited<ReturnType<typeof setup>>, start: object = {}) => {
    const { events, voice } = kit;
    const line = await kit.call(start);
    await line.hear('time');
    await pass(6); // a microphone cannot send more than time allows
    const say = async (seconds: number, words: string, answer: string) => {
      const before = voice.sendAudio.mock.calls.length;
      for (const piece of speech(seconds)) line.ws.send(piece);
      await vi.waitFor(() => expect(voice.sendAudio.mock.calls.length - before).toBe(seconds * 10));
      events().onHeard(words);
      events().onAudio(Buffer.alloc(48));
      events().onSaid(answer);
      events().onTurnEnd();
      await pass(seconds);
    };
    events().onAudio(Buffer.alloc(48));
    events().onSaid('How did you travel?');
    events().onTurnEnd();
    return { ...line, say };
  };

  it('is written into the conversation a little later', async () => {
    fastSeconds();
    const kit = await setup({ proLiveSec: 300 });
    const { say, ws, hear } = await talkTo(kit);
    await say(1, 'By train.', 'Nice!');
    await say(3, 'I think we went by train, and it was fast.', 'Lovely!');
    ws.send('{"type":"stop"}');
    const end = await hear('end');
    expect(end).toMatchObject({ isRating: true, turnsCount: 2 });
    const thread = await kit.read(end.threadId);
    expect(kit.rate).toHaveBeenCalledTimes(1); // two words tell nothing
    expect(kit.rate.mock.calls[0][0]).toMatchObject({
      expectedTextOrPrompt: 'I think we went by train.',
      isTranscript: true,
      targetAccent: 'US',
    });
    const heard = kit.rate.mock.calls[0][0].audioBuffer;
    expect(heard.byteLength / 32_000).toBeGreaterThan(2.5);
    expect(heard.every((byte) => byte === 0)).toBe(true); // the sound is gone
    expect(
      thread.turnsJson.map(
        (turn: { intelligibilityPct: number | null }) => turn.intelligibilityPct,
      ),
    ).toEqual([null, null, 71]);
    expect(thread.turnsJson[2]).toMatchObject({
      heardText: 'I think we went by train, and it was fast.',
      pinpointFixes: [
        {
          word: 'think',
          wrong_part: '/θ/ → /s/',
          how_to_fix_uz: 'Tilni tishlar orasiga qo‘ying.',
        },
      ],
    });
    expect(thread.turnsJson[2].words[1]).toMatchObject({
      word: 'think',
      color: 'red',
      uz_rule_id: 1,
    });
    expect(thread.avgIntelligibility).toBe(71);
    expect(await kit.store.listPhonemeStats(kit.userId)).toMatchObject([
      { ruleId: 1, avgScore: 41 },
    ]);
    expect((await kit.store.getUserById(kit.userId))!.avgIntelligibility).toBe(71);
    const [activity] = await kit.store.listActivity(kit.userId, new Date(0));
    expect(activity).toMatchObject({ clarityPct: 71 });
  });

  it('is told of the three longest answers, in a scene as well', async () => {
    fastSeconds();
    const kit = await setup({ proLiveSec: 300 });
    const { say, ws, hear } = await talkTo(kit, { scenarioSlug: 'visa-us-f1-student' });
    const words = 'I think we went by train';
    await say(3, `First ${words}`, 'One.');
    await say(5, `Second ${words}`, 'Two.');
    await say(4, `Third ${words}`, 'Three.');
    await say(6, `Fourth ${words}`, 'Four.');
    ws.send('{"type":"stop"}');
    const thread = await kit.read((await hear('end')).threadId);
    expect(
      thread.turnsJson
        .filter((turn: { intelligibilityPct: number | null }) => turn.intelligibilityPct !== null)
        .map((turn: { heardText: string }) => turn.heardText.split(' ')[0]),
    ).toEqual(['Second', 'Third', 'Fourth']);
    expect(thread.turnsJson.at(-1).goalsDone).toEqual(['g1']);
  });

  it('is left out when nobody can listen, or two services heard something different', async () => {
    fastSeconds();
    const deaf = await setup({
      proLiveSec: 300,
      rate: async () => Promise.reject(new Error('503')),
    });
    const first = await talkTo(deaf);
    await first.say(3, 'I think we went by train.', 'Lovely!');
    first.ws.send('{"type":"stop"}');
    const thread = await deaf.read((await first.hear('end')).threadId);
    expect(thread.turnsJson.at(-1).intelligibilityPct).toBeNull();
    // The practice counts all the same
    await vi.waitFor(async () =>
      expect((await deaf.store.getUserById(deaf.userId))?.currentStreak).toBe(1),
    );

    const unsure = await setup({ proLiveSec: 300 });
    const second = await talkTo(unsure);
    await second.say(3, 'I think we went home later.', 'Really?'); // four words of six
    second.ws.send('{"type":"stop"}');
    const other = await unsure.read((await second.hear('end')).threadId);
    expect(unsure.rate).toHaveBeenCalledTimes(1);
    expect(other.turnsJson.at(-1).intelligibilityPct).toBeNull();
    expect(await unsure.store.listPhonemeStats(unsure.userId)).toEqual([]);
  });

  it('is counted before the server stops', async () => {
    fastSeconds();
    let answer!: () => void;
    const kit = await setup({
      proLiveSec: 300,
      rate: () =>
        new Promise((resolve) => {
          answer = () => resolve(rated());
        }),
    });
    const { say, ws, hear } = await talkTo(kit);
    await say(3, 'I think we went by train.', 'Lovely!');
    ws.send('{"type":"stop"}');
    await hear('end');
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
    expect((await kit.store.getUserById(kit.userId))?.currentStreak).toBe(0);
    closers.length = 0;
    const closing = kit.app.close();
    answer();
    await closing;
    expect(await kit.store.getUserById(kit.userId)).toMatchObject({
      currentStreak: 1,
      avgIntelligibility: 71,
    });
  });

  it('is not judged by an answer in which both spoke', async () => {
    fastSeconds();
    const kit = await setup({ proLiveSec: 300 });
    const { say, ws, hear } = await talkTo(kit);
    kit.events().onAudio(Buffer.alloc(48_000)); // a second that is still being played
    kit.events().onSaid('And then I went to');
    kit.events().onInterrupted();
    await say(3, 'Wait, I think we went by train.', 'Sorry!');
    ws.send('{"type":"stop"}');
    expect(await hear('end')).toMatchObject({ isRating: false, turnsCount: 1 });
    expect(kit.rate).not.toHaveBeenCalled();
  });
});

describe('Google’s live model', () => {
  it('is asked for speech with transcripts, and its messages are understood', async () => {
    const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    await new Promise((resolve) => server.on('listening', resolve));
    closers.push(() => new Promise((resolve) => server.close(resolve)));
    const got: Array<Record<string, any>> = [];
    server.on('connection', (ws) => {
      ws.on('message', (raw) => {
        const message = JSON.parse(String(raw));
        got.push(message);
        if (message.setup) ws.send(JSON.stringify({ setupComplete: {} }));
        if (message.realtimeInput?.text) {
          for (const serverContent of [
            { outputTranscription: { text: 'Hello!' } },
            {
              modelTurn: {
                parts: [
                  {
                    inlineData: {
                      data: Buffer.from('pcm').toString('base64'),
                      mimeType: 'audio/pcm;rate=24000',
                    },
                  },
                ],
              },
            },
            { inputTranscription: { text: 'Hi' } },
            { interrupted: true },
            { turnComplete: true },
          ]) {
            ws.send(JSON.stringify({ serverContent }));
          }
        }
      });
    });
    const { port } = server.address() as AddressInfo;
    const before = { base: process.env.GOOGLE_GEMINI_BASE_URL, key: env.GEMINI_API_KEY_DEV };
    process.env.GOOGLE_GEMINI_BASE_URL = `http://127.0.0.1:${port}`;
    env.GEMINI_API_KEY_DEV = 'stand-in';
    const seen: string[] = [];
    const voice = await openGeminiLive(
      { system: 'Be kind.', targetAccent: 'UK', speaker: 'man' },
      {
        onAudio: (pcm) => seen.push(`audio ${pcm}`),
        onInterrupted: () => seen.push('interrupted'),
        onHeard: (text) => seen.push(`heard ${text}`),
        onSaid: (text) => seen.push(`said ${text}`),
        onTurnEnd: () => seen.push('turn'),
        onClosed: (reason) => seen.push(`closed ${reason}`),
      },
    );
    voice.sendText('Begin.');
    voice.sendAudio(Buffer.from([1, 2]));
    await vi.waitFor(() =>
      expect(seen).toEqual(['said Hello!', 'audio pcm', 'heard Hi', 'interrupted', 'turn']),
    );
    await vi.waitFor(() => expect(got).toHaveLength(3));
    const { setup } = got[0];
    expect(setup.model).toBe(`models/${env.GEMINI_LIVE_MODEL}`);
    expect(JSON.stringify(setup)).toContain('"voiceName":"Charon"');
    expect(setup).toMatchObject({ inputAudioTranscription: {}, outputAudioTranscription: {} });
    expect(JSON.stringify(setup.systemInstruction)).toContain('Be kind.');
    expect(got[2].realtimeInput.audio).toEqual({ data: 'AQI=', mimeType: 'audio/pcm;rate=16000' });
    voice.close();
    voice.sendAudio(Buffer.from([1, 2])); // after the end nothing is sent
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(got).toHaveLength(3);
    expect(seen.at(-1)).toBe('turn'); // hanging up oneself is not a loss
    env.GEMINI_API_KEY_DEV = before.key;
    if (before.base === undefined) delete process.env.GOOGLE_GEMINI_BASE_URL;
    else process.env.GOOGLE_GEMINI_BASE_URL = before.base;
  });

  it('says at once when it does not want to talk', async () => {
    const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    await new Promise((resolve) => server.on('listening', resolve));
    closers.push(() => new Promise((resolve) => server.close(resolve)));
    server.on('connection', (ws) => ws.on('message', () => ws.close(1011, 'quota exceeded')));
    const before = { base: process.env.GOOGLE_GEMINI_BASE_URL, key: env.GEMINI_API_KEY_DEV };
    process.env.GOOGLE_GEMINI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    env.GEMINI_API_KEY_DEV = 'stand-in';
    const onClosed = vi.fn();
    const nothing = () => undefined;
    await expect(
      openGeminiLive(
        { system: 'Be kind.', targetAccent: 'US', speaker: 'man' },
        {
          onAudio: nothing,
          onInterrupted: nothing,
          onHeard: nothing,
          onSaid: nothing,
          onTurnEnd: nothing,
          onClosed,
        },
      ),
    ).rejects.toThrow('quota exceeded');
    expect(onClosed).not.toHaveBeenCalled(); // there was no talk to be cut
    env.GEMINI_API_KEY_DEV = before.key;
    if (before.base === undefined) delete process.env.GOOGLE_GEMINI_BASE_URL;
    else process.env.GOOGLE_GEMINI_BASE_URL = before.base;
  });
});

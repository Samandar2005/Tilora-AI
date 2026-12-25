import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { env } from '../src/config/env.js';
import type { LiveVoiceEvents, OpenLiveVoice } from '../src/integrations/geminiLive.js';
import { openGeminiLive } from '../src/integrations/geminiLive.js';
import type { GenerateOptions } from '../src/integrations/zeroBudgetRouter.js';
import { partnerOf } from '../src/domain/partners.js';
import { buildLivePrompt } from '../src/prompts/livePrompt.js';
import { buildApp } from '../src/server.js';
import { Exchanges, voicedSeconds, type LiveMessage } from '../src/services/liveTalk.js';
import { getTashkentDateKey, QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

/** A tenth of a second of 16 kHz PCM. */
const sound = (loudness = 9_000) => {
  const pcm = Buffer.alloc(3_200);
  for (let i = 0; i < 1_600; i += 1)
    pcm.writeInt16LE(Math.round(Math.sin(i / 9) * loudness), i * 2);
  return pcm;
};

const closers: Array<() => unknown> = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const close of closers.splice(0)) await close();
});

async function setup(over: { proLiveSec?: number; open?: OpenLiveVoice; pro?: boolean } = {}) {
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
      : '{}',
    sessionUuid: 's',
    latencyMs: 1,
    attempts: [],
  }));
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { proLiveSec: over.proLiveSec ?? 60 }),
    openLiveVoiceFn: openVoice,
    generateLlmFn: generate,
    analyzeMemoryFn: async () => null,
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  closers.push(() => app.close());
  const { port } = app.server.address() as AddressInfo;
  const { token, user } = (
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'learner', displayName: 'Dilnoza Karimova', password: 'test-password' },
    })
  ).json();
  if (over.pro !== false) store.setUserPro(user.id, true);

  /** Rings and collects what comes back. */
  const call = async (
    start: object = {},
    url = `ws://127.0.0.1:${port}/api/v1/live`,
    options = {},
  ) => {
    const ws = new WebSocket(url, options);
    const told: LiveMessage[] = [];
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
    ws.send(JSON.stringify({ type: 'start', token, ...start }));
    const hear = <T extends LiveMessage['type'] | 'error'>(type: T) =>
      vi.waitFor(
        () => {
          const found = told.find((message) => (message.type as string) === type);
          expect(found, `${type} in ${JSON.stringify(told)}`).toBeDefined();
          return found as Extract<LiveMessage, { type: T }>;
        },
        { timeout: 3_000 },
      );
    return { ws, told, played, closed, hear };
  };
  const usage = () => store.getDailyQuota(user.id, getTashkentDateKey());
  return {
    app,
    store,
    port,
    call,
    usage,
    openVoice,
    voice,
    generate,
    userId: user.id as string,
    events: () => events,
  };
}

describe('Putting a live talk together', () => {
  it('pairs what was said with what was answered, also when one interrupts', () => {
    const talk = new Exchanges();
    talk.said('Hi! How are');
    talk.said(' you?');
    talk.heard(' I am');
    talk.heard(' fine.');
    talk.said('Good. And what did you');
    talk.heard('Wait, I have a question.');
    talk.said('Sure!');
    talk.close();
    talk.close(); // nothing is open any more
    expect(talk.list).toEqual([
      { heard: '', said: 'Hi! How are you?' },
      { heard: 'I am fine.', said: 'Good. And what did you' },
      { heard: 'Wait, I have a question.', said: 'Sure!' },
    ]);
  });

  it('tells speaking from silence', () => {
    expect(voicedSeconds(sound())).toBeCloseTo(0.1);
    expect(voicedSeconds(sound(60))).toBe(0);
    expect(voicedSeconds(Buffer.alloc(0))).toBe(0);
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
    expect(system).not.toMatch(/undefined|null|\[REDACTED/);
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
    expect((await hear('time')).secondsLeft).toBe(55);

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
    expect(end).toMatchObject({ reason: 'stop', turnsCount: 1, goalsDone: [] });
    expect(end.quota?.liveSecRemaining).toBe(55);
    expect(await closed).toBe(1000);
    expect(voice.close).toHaveBeenCalledTimes(1);
    expect(told.map((m) => m.type)).toContain('turn');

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
    expect(thread.historyJson).toHaveLength(3);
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
    const second = await call();
    await second.hear('ready');
    expect(openVoice.mock.calls[1][0].system).toContain('You are Leo');
    expect(voice.sendText.mock.calls[1][0]).not.toContain('math exam');
    second.ws.close();
  });

  it('plays a role and checks the goals afterwards', async () => {
    const { call, openVoice, voice, events, store, userId } = await setup();
    const { ws, hear } = await call({ scenarioSlug: 'visa-us-f1-student', targetAccent: 'UK' });
    await hear('ready');
    expect(openVoice.mock.calls[0][0]).toMatchObject({ speaker: 'man2', targetAccent: 'UK' });
    expect(openVoice.mock.calls[0][0].system).toContain('Consular Officer');
    expect(voice.sendText.mock.calls[0][0]).toContain('Your passport, please');
    events().onSaid('Why do you want to study there?');
    events().onHeard('Because the program is strong.');
    ws.close(); // the line went dead: what was said is kept all the same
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

  it('is only for Pro, and also there not without end', async () => {
    const free = await setup({ pro: false });
    const refused = await free.call();
    expect(await refused.hear('end')).toMatchObject({ reason: 'pro', threadId: null });
    expect(free.openVoice).not.toHaveBeenCalled();

    const used = await setup({ proLiveSec: 5 });
    const first = await used.call();
    await first.hear('ready');
    first.ws.send('{"type":"stop"}');
    await first.hear('end');
    expect(await (await used.call()).hear('end')).toMatchObject({ reason: 'limit' });
    expect(used.openVoice).toHaveBeenCalledTimes(1);
  });

  it('ends when the seconds are used up, or when nobody speaks', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const short = await setup({ proLiveSec: 15 });
    const { hear, told } = await short.call();
    await hear('ready');
    await hear('time');
    for (let i = 0; i < 15; i += 1) {
      vi.advanceTimersByTime(1_000);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(await hear('end')).toMatchObject({ reason: 'limit', seconds: 15, threadId: null });
    expect(told.flatMap((m) => (m.type === 'time' ? [m.secondsLeft] : []))).toEqual([10, 5, 0]);
    expect((await short.usage()).liveSecUsed).toBe(15);

    const quiet = await setup({ proLiveSec: 600 });
    const silent = await quiet.call();
    await silent.hear('time');
    for (let i = 0; i < 30; i += 1) vi.advanceTimersByTime(1_000);
    quiet.events().onHeard('Hm'); // somebody is still there
    for (let i = 0; i < 46; i += 1) vi.advanceTimersByTime(1_000);
    expect(await silent.hear('end')).toMatchObject({ reason: 'silence', turnsCount: 1 });
  });

  it('says so when the voice cannot be opened or is lost, and charges nothing for the first', async () => {
    const down = await setup({
      open: async () => {
        throw new Error('429');
      },
    });
    expect(await (await down.call()).hear('end')).toMatchObject({ reason: 'unavailable' });
    expect((await down.usage()).liveSecUsed).toBe(0);

    const lost = await setup();
    const { hear } = await lost.call();
    await hear('ready');
    lost.events().onHeard('Hello?');
    lost.events().onClosed('gone');
    expect(await hear('end')).toMatchObject({ reason: 'unavailable', turnsCount: 1 });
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
    const { ws, closed } = await call();
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
    ws.close();
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 30));
    answer();
    await vi.waitFor(() => expect(voice.close).toHaveBeenCalled());
    expect((await usage()).liveSecUsed).toBeLessThanOrEqual(5);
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
});

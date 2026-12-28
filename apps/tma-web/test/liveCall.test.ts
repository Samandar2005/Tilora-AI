import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addSpoken } from '../src/components/LiveCallView.tsx';
import { LiveInvite } from '../src/components/LiveInvite.tsx';
import { TalkSounds } from '../src/components/TalkSounds.tsx';
import { TRANSLATIONS } from '../src/i18n/translations.ts';
import { withRatings } from '../src/lib/apiClient.ts';
import { unclearIn } from '../src/lib/clarity.ts';
import { LiveCall, toFloats, toPcm, type LiveCallEvents } from '../src/lib/liveCall.ts';
import type { ChatTurnItem, LiveCallEnd, WordAssessment } from '../src/types.ts';

/** Stand-ins for what a browser has: a microphone, a loudspeaker and a connection. */
function browser() {
  const clock = { now: 0 };
  const sources: Array<{ start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }> = [];
  const volumes: number[] = [];
  const contexts: Array<{ closed: number }> = [];
  let hear: ((event: { inputBuffer: { getChannelData: () => Float32Array } }) => void) | null =
    null;
  class FakeContext {
    sampleRate: number;
    closed = 0;
    destination = {};
    constructor({ sampleRate = 48_000 } = {}) {
      this.sampleRate = sampleRate;
      contexts.push(this);
    }
    get currentTime() {
      return clock.now;
    }
    resume = async () => undefined;
    close = async () => {
      this.closed += 1;
    };
    createGain = () => ({
      gain: { setTargetAtTime: (value: number) => volumes.push(value) },
      connect: () => undefined,
    });
    createAnalyser = () => ({
      fftSize: 0,
      connect: () => undefined,
      getFloatTimeDomainData: (out: Float32Array) => out.fill(0.1),
    });
    createBuffer = (_channels: number, length: number, rate: number) => ({
      duration: length / rate,
      copyToChannel: () => undefined,
    });
    createBufferSource = () => {
      const source = {
        connect: () => undefined,
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
        buffer: null,
      };
      sources.push(source);
      return source;
    };
    createMediaStreamSource = () => ({ connect: () => undefined, disconnect: () => undefined });
    createScriptProcessor = () => {
      const processor = {
        connect: () => undefined,
        disconnect: () => undefined,
        set onaudioprocess(handler: typeof hear) {
          hear = handler;
        },
      };
      return processor;
    };
  }
  const sockets: FakeSocket[] = [];
  class FakeSocket {
    static OPEN = 1;
    readyState = 0;
    bufferedAmount = 0;
    binaryType = '';
    sent: Array<string | ArrayBuffer> = [];
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((event: { data: string | ArrayBuffer }) => void) | null = null;
    constructor(readonly url: string) {
      sockets.push(this);
    }
    send(data: string | ArrayBuffer) {
      this.sent.push(data);
    }
    close() {
      this.readyState = 3;
      this.onclose?.();
    }
    /** What the tests do to it. */
    open() {
      this.readyState = 1;
      this.onopen?.();
    }
    tell(message: object) {
      this.onmessage?.({ data: JSON.stringify(message) });
    }
    play(bytes: number) {
      this.onmessage?.({ data: new ArrayBuffer(bytes) });
    }
    get told() {
      return this.sent.flatMap((data) => (typeof data === 'string' ? [JSON.parse(data)] : []));
    }
    get heard() {
      return this.sent.filter((data) => typeof data !== 'string');
    }
  }
  const stopTrack = vi.fn();
  const listeners = new Map<string, () => void>();
  vi.stubGlobal('window', {
    location: { href: 'https://app.tilora.uz/' },
    addEventListener: (name: string, run: () => void) => listeners.set(name, run),
    removeEventListener: (name: string) => listeners.delete(name),
  });
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('navigator', {
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: stopTrack }] }) },
  });
  /** One piece of microphone sound. */
  const micHears = (loudness: number) =>
    hear?.({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(loudness) } });
  return { clock, sources, volumes, contexts, sockets, stopTrack, micHears, listeners };
}

const events = () =>
  ({
    onReady: vi.fn(),
    onTime: vi.fn(),
    onSpoken: vi.fn(),
    onLevel: vi.fn(),
    onLine: vi.fn(),
    onEnd: vi.fn(),
  }) satisfies LiveCallEvents;
const start = { token: 't', context: 'daily_life', targetAccent: 'US' as const };

/** A call that has been answered. */
async function answered(call = 'c1') {
  const fake = browser();
  const told = events();
  const live = await LiveCall.start(start, told);
  const [socket] = fake.sockets;
  socket.open();
  socket.tell({ type: 'ready', secondsLeft: 300, ...(call ? { call } : {}) });
  return { ...fake, told, live, socket };
}

beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Sound on the line', () => {
  it('is turned into 16-bit samples and back', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1, 3]);
    const back = toFloats(toPcm(samples));
    expect([...back].map((v) => Math.round(v * 100) / 100)).toEqual([0, 0.5, -0.5, 1, -1, 1]);
    expect(toFloats(new ArrayBuffer(3))).toHaveLength(1); // half a sample is left out
  });
});

describe('A live talk', () => {
  it('sends the microphone and plays the voice without gaps', async () => {
    const { sockets, sources, micHears, clock } = browser();
    const told = events();
    await LiveCall.start(start, told);
    const [socket] = sockets;
    expect(socket.url).toBe('wss://app.tilora.uz/api/v1/live');
    socket.open();
    expect(socket.told).toEqual([{ type: 'start', ...start, canComeBack: true }]);
    micHears(0.1);
    expect(socket.heard).toHaveLength(0); // it is still ringing
    socket.tell({ type: 'ready', call: 'c1', secondsLeft: 300 });
    expect(told.onReady).toHaveBeenCalledWith(300);
    micHears(0.1);
    expect((socket.heard[0] as ArrayBuffer).byteLength).toBe(4096);

    socket.play(48_000); // one second
    socket.play(48_000);
    expect(sources.map((s) => s.start.mock.calls[0][0])).toEqual([0.05, 1.05]);
    vi.advanceTimersByTime(60);
    expect(told.onLevel).toHaveBeenLastCalledWith(expect.any(Number), true);
    clock.now = 3;
    vi.advanceTimersByTime(60);
    expect(told.onLevel).toHaveBeenLastCalledWith(expect.any(Number), false);
    socket.tell({ type: 'heard', text: ' hello' });
    expect(told.onSpoken).toHaveBeenCalledWith('user', ' hello', false);
    socket.tell({ type: 'answer' });
    socket.tell({ type: 'said', text: 'Hi' });
    socket.tell({ type: 'said', text: ' there' });
    expect(told.onSpoken.mock.calls.slice(1)).toEqual([
      ['ai', 'Hi', true],
      ['ai', ' there', false],
    ]);
  });

  it('gets quieter when the learner speaks, and falls silent when it is interrupted', async () => {
    const { socket, sources, volumes, micHears } = await answered();
    socket.play(48_000);
    micHears(0.1);
    vi.advanceTimersByTime(60);
    micHears(0.1);
    expect(volumes).toEqual([]); // it may be a click
    vi.advanceTimersByTime(100);
    micHears(0.1);
    expect(volumes.at(-1)).toBeLessThan(0.3);
    vi.advanceTimersByTime(800);
    expect(volumes.at(-1)).toBe(1); // only a cough
    socket.tell({ type: 'interrupted' });
    expect(sources[0].stop).toHaveBeenCalled();
  });

  it('sends silence while muted, and nothing over a line that is full', async () => {
    const { socket, live, micHears } = await answered();
    live.mute(true);
    micHears(0.1);
    const loudest = (sound: unknown) =>
      Math.max(...new Int16Array(sound as ArrayBuffer).map((sample) => Math.abs(sample)));
    expect(loudest(socket.heard[0])).toBe(0);
    live.mute(false);
    socket.bufferedAmount = 100_000;
    micHears(0.1);
    expect(socket.heard).toHaveLength(1);
    socket.bufferedAmount = 0;
    micHears(0.1);
    expect(loudest(socket.heard[1])).toBeGreaterThan(3000);
  });

  it('ends once, with what the server says, and lets go of everything', async () => {
    const { socket, live, told, stopTrack, contexts, listeners } = await answered();
    live.hangUp();
    expect(socket.sent.at(-1)).toBe('{"type":"stop"}');
    const end: Partial<LiveCallEnd> = { reason: 'stop', threadId: 't1', turnsCount: 2 };
    socket.tell({ type: 'end', ...end });
    live.drop();
    expect(told.onEnd).toHaveBeenCalledTimes(1);
    expect(told.onEnd).toHaveBeenCalledWith(expect.objectContaining(end));
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(contexts.map((context) => context.closed)).toEqual([1, 1]);
    expect(listeners.size).toBe(0);
  });

  it('plays the goodbye to its end when the time is up', async () => {
    const { socket, told, clock, stopTrack } = await answered();
    socket.play(48_000 * 3);
    socket.tell({ type: 'end', reason: 'limit', threadId: 't1' });
    socket.close(); // the server has nothing more to say
    vi.advanceTimersByTime(2_000);
    expect(told.onEnd).not.toHaveBeenCalled();
    clock.now = 3.1;
    vi.advanceTimersByTime(60);
    expect(told.onEnd).toHaveBeenCalledWith(expect.objectContaining({ reason: 'limit' }));
    expect(told.onLine).not.toHaveBeenCalled();
    expect(stopTrack).toHaveBeenCalled();
  });

  it('tells the server when the learner just leaves', async () => {
    const { socket, live, told } = await answered();
    live.drop();
    expect(socket.sent.at(-1)).toBe('{"type":"stop"}');
    expect(socket.readyState).toBe(3);
    expect(told.onEnd).not.toHaveBeenCalled();
  });

  it('says so when it cannot begin', async () => {
    const { sockets } = browser();
    const told = events();
    await LiveCall.start(start, told);
    sockets[0].close();
    expect(told.onEnd).toHaveBeenCalledWith(expect.objectContaining({ reason: 'lost' }));
  });
});

describe('A lost connection', () => {
  it('is opened again, and both sides get what they have missed', async () => {
    const { socket, sockets, told, micHears, sources } = await answered();
    socket.tell({ type: 'time', secondsLeft: 300 });
    for (let i = 0; i < 4; i += 1) micHears(0.1);
    socket.tell({ type: 'beat', got: 3 }); // one piece is still on its way
    expect(socket.told.at(-1)).toEqual({ type: 'beat', got: 2 });

    socket.close();
    expect(told.onLine).toHaveBeenLastCalledWith(false);
    micHears(0.1);
    micHears(0.1); // goes on speaking
    vi.advanceTimersByTime(60);
    const [, second] = sockets;
    expect(second.sent).toEqual([]);
    second.open();
    expect(second.told).toEqual([{ type: 'back', token: 't', call: 'c1', got: 2 }]);
    expect(second.heard).toHaveLength(0); // not before the server knows who it is
    second.tell({ type: 'back', got: 4, from: 2 });
    expect(second.heard).toHaveLength(2);
    expect(told.onLine).toHaveBeenLastCalledWith(true);
    second.play(4_800);
    expect(sources).toHaveLength(1);
    micHears(0.1);
    expect(second.heard).toHaveLength(3);
    second.tell({ type: 'beat', got: 7 });
    expect(second.told.at(-1)).toEqual({ type: 'beat', got: 3 }); // the voice counts as well
    expect(told.onEnd).not.toHaveBeenCalled();
  });

  it('is noticed when nothing comes any more, and tried again and again', async () => {
    const { socket, sockets, told, live, listeners } = await answered();
    vi.advanceTimersByTime(5_000);
    socket.tell({ type: 'beat', got: 0 });
    vi.advanceTimersByTime(5_000);
    expect(told.onLine).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_100);
    expect(told.onLine).toHaveBeenLastCalledWith(false);
    expect(socket.readyState).toBe(3); // the dead one is left
    expect(sockets).toHaveLength(2);
    sockets[1].close(); // no network yet
    vi.advanceTimersByTime(900);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(200);
    expect(sockets).toHaveLength(3);
    vi.advanceTimersByTime(5_100); // one that never opens is given up
    expect(sockets).toHaveLength(4);
    listeners.get('online')?.(); // the phone has found a network
    vi.advanceTimersByTime(60);
    expect(sockets).toHaveLength(5);
    sockets[4].open();
    sockets[4].tell({ type: 'back', got: 0, from: 1 });
    expect(told.onLine).toHaveBeenLastCalledWith(true);
    live.hangUp();
    expect(sockets[4].sent.at(-1)).toBe('{"type":"stop"}');
  });

  it('ends the call after half a minute, or with what the server tells later', async () => {
    const { socket, told } = await answered();
    socket.close();
    vi.advanceTimersByTime(30_000);
    expect(told.onEnd).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(told.onEnd).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'lost', threadId: null }),
    );

    vi.unstubAllGlobals();
    const other = await answered();
    other.socket.close();
    vi.advanceTimersByTime(29_000);
    const late = other.sockets.at(-1)!;
    late.open();
    late.tell({ type: 'end', reason: 'lost', threadId: 't7', turnsCount: 3 });
    expect(other.told.onEnd).toHaveBeenCalledWith(expect.objectContaining({ threadId: 't7' }));
  });

  it('keeps only so much of what is said meanwhile', async () => {
    const { socket, sockets, micHears } = await answered();
    socket.close();
    for (let i = 0; i < 300; i += 1) micHears(0.1); // 38 seconds
    vi.advanceTimersByTime(60);
    sockets[1].open();
    sockets[1].tell({ type: 'back', got: 0, from: 1 });
    expect(sockets[1].heard.length * 0.128).toBeCloseTo(15, 0);
  });

  it('is asked to end when the learner hung up while it was gone', async () => {
    const { socket, sockets, live, told } = await answered();
    live.hangUp();
    socket.close(); // before the server could answer
    vi.advanceTimersByTime(60);
    sockets[1].open();
    sockets[1].tell({ type: 'back', got: 0, from: 1 });
    expect(sockets[1].told.at(-1)).toEqual({ type: 'stop' });
    sockets[1].tell({ type: 'end', reason: 'stop', threadId: 't1' });
    expect(told.onEnd).toHaveBeenCalledWith(expect.objectContaining({ threadId: 't1' }));
  });

  it('is the end with a server that keeps no calls', async () => {
    const { socket, sockets, told, micHears } = await answered('');
    micHears(0.1);
    expect(socket.heard).toHaveLength(1);
    vi.advanceTimersByTime(20_000); // it sends no beats, and that means nothing
    expect(told.onLine).not.toHaveBeenCalled();
    socket.close();
    expect(sockets).toHaveLength(1);
    expect(told.onEnd).toHaveBeenCalledWith(expect.objectContaining({ reason: 'lost' }));
  });
});

describe('The screen of a call', () => {
  it('writes the words down as they are spoken', () => {
    let lines = addSpoken([], 'ai', ' Hello');
    lines = addSpoken(lines, 'ai', ' there!');
    lines = addSpoken(lines, 'user', ' Hi.');
    expect(lines).toEqual([
      { who: 'ai', text: 'Hello there!' },
      { who: 'user', text: 'Hi.' },
    ]);
    // Two answers in a row are two lines: nobody spoke between them
    const twice = addSpoken(addSpoken([], 'ai', 'How are you?', true), 'ai', 'Still there?', true);
    expect(twice.map((line) => line.text)).toEqual(['How are you?', 'Still there?']);
    for (let i = 0; i < 9; i += 1) lines = addSpoken(lines, i % 2 ? 'user' : 'ai', `${i}`);
    expect(lines).toHaveLength(4);
  });

  it('is offered to everybody, and tells who can have it', () => {
    const t = TRANSLATIONS.uz_latn;
    const invite = (isPro: boolean, secondsLeft: number) =>
      renderToStaticMarkup(
        createElement(LiveInvite, { t, isPro, secondsLeft, onCall: () => undefined }),
      );
    expect(invite(false, 0)).toContain(t.liveOnlyPro);
    expect(invite(false, 60)).toContain('1 daqiqa bepul sinab ko‘ring');
    expect(invite(false, 35)).toContain('35 soniya qoldi');
    expect(invite(true, 360)).toContain(t.liveCall(6));
    expect(invite(true, 999_999)).toContain(t.liveEndless);
    expect(invite(true, 0)).toContain(t.liveLimit);
  });
});

describe('How a call sounded', () => {
  const word = (
    text: string,
    score: number,
    ruleId: number | null = null,
    sound?: WordAssessment['sound'],
  ): WordAssessment => ({
    word: text,
    score,
    color: score >= 80 ? 'green' : score >= 60 ? 'yellow' : 'red',
    uz_rule_id: ruleId,
    tip_localized: ruleId ? `Maslahat ${ruleId}` : '',
    sound,
  });
  const turn = (id: string, words?: WordAssessment[]) =>
    ({
      id,
      heardText: 'x',
      live: true,
      intelligibilityPct: words ? 70 : null,
      words,
    }) as ChatTurnItem;
  const talk = [
    turn('t1', [
      word('We', 42, 3, { expected: 'w', heard: 'v' }),
      word('went', 90),
      word('there', 55, 2, { expected: 'ð', heard: 'z' }),
    ]),
    turn('t2'),
    turn('t3', [
      word('Think', 30, 1, { expected: 'θ', heard: 's' }),
      word('there', 48, 2, { expected: 'ð', heard: 'z' }),
      word('weather', 61, 2),
      word('comfortable', 70),
      word('we', 60, 3),
    ]),
  ];

  it('tells which sounds slipped, the most frequent first', () => {
    const { slips, others } = unclearIn(talk);
    expect(slips).toEqual([
      { ruleId: 2, sound: 'ð', tip: 'Maslahat 2', words: ['there', 'weather'] },
      { ruleId: 1, sound: 'θ', tip: 'Maslahat 1', words: ['Think'] },
      { ruleId: 3, sound: 'w', tip: 'Maslahat 3', words: ['We'] },
    ]);
    expect(others).toEqual(['comfortable']);
    expect(unclearIn([turn('t2')])).toEqual({ slips: [], others: [] });
  });

  it('is shown when it is known, and nothing is made up when it is not', () => {
    const t = TRANSLATIONS.uz_latn;
    const show = (turns: ChatTurnItem[], isRating = false) =>
      renderToStaticMarkup(
        createElement(TalkSounds, {
          t,
          turns,
          isRating,
          say: { say: async () => undefined, isSaying: () => false },
          onPractise: () => undefined,
        }),
      );
    expect(show([turn('t2')], true)).toContain(t.voiceChecking);
    expect(show([turn('t2')])).toContain(t.voiceNotRated);
    expect(show([turn('t1', [word('went', 95)])])).toContain(t.voiceClear);
    const html = show(talk);
    expect(html).toContain('/ð/');
    expect(html).toContain('Maslahat 1');
    expect(html).toContain(t.voiceUnclear);
    expect(html.match(new RegExp(t.practiseSound, 'g'))).toHaveLength(3);
  });

  it('finds its place in the conversation on the screen', () => {
    const before = [turn('t1'), turn('t2'), turn('other')];
    const after = withRatings(before, talk);
    expect(after[0]).toMatchObject({ intelligibilityPct: 70, words: talk[0].words });
    expect(after[1]).toBe(before[1]);
    expect(after[2]).toBe(before[2]);
  });
});

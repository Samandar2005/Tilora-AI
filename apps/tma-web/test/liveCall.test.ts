import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addSpoken } from '../src/components/LiveCallView.tsx';
import { LiveInvite } from '../src/components/LiveInvite.tsx';
import { TRANSLATIONS } from '../src/i18n/translations.ts';
import { LiveCall, toFloats, toPcm, type LiveCallEvents } from '../src/lib/liveCall.ts';
import type { LiveCallEnd } from '../src/types.ts';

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
    readyState = 1;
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
  }
  const stopTrack = vi.fn();
  vi.stubGlobal('window', { location: { href: 'https://app.tilora.uz/' } });
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('navigator', {
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: stopTrack }] }) },
  });
  /** One piece of microphone sound. */
  const micHears = (loudness: number) =>
    hear?.({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(loudness) } });
  return { clock, sources, volumes, contexts, sockets, stopTrack, micHears };
}

const events = () =>
  ({
    onReady: vi.fn(),
    onTime: vi.fn(),
    onSpoken: vi.fn(),
    onLevel: vi.fn(),
    onEnd: vi.fn(),
  }) satisfies LiveCallEvents;
const start = { token: 't', context: 'daily_life', targetAccent: 'US' as const };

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
    socket.onopen?.();
    expect(JSON.parse(socket.sent[0] as string)).toMatchObject({ type: 'start', token: 't' });
    micHears(0.1);
    expect((socket.sent[1] as ArrayBuffer).byteLength).toBe(4096);

    socket.onmessage?.({ data: '{"type":"ready","secondsLeft":300}' });
    expect(told.onReady).toHaveBeenCalledWith(300);
    socket.onmessage?.({ data: new ArrayBuffer(48_000) }); // one second
    socket.onmessage?.({ data: new ArrayBuffer(48_000) });
    expect(sources.map((s) => s.start.mock.calls[0][0])).toEqual([0.05, 1.05]);
    vi.advanceTimersByTime(60);
    expect(told.onLevel).toHaveBeenLastCalledWith(expect.any(Number), true);
    clock.now = 3;
    vi.advanceTimersByTime(60);
    expect(told.onLevel).toHaveBeenLastCalledWith(expect.any(Number), false);
    socket.onmessage?.({ data: '{"type":"heard","text":" hello"}' });
    expect(told.onSpoken).toHaveBeenCalledWith('user', ' hello');
  });

  it('gets quieter when the learner speaks, and falls silent when it is interrupted', async () => {
    const { sockets, sources, volumes, micHears } = browser();
    await LiveCall.start(start, events());
    const [socket] = sockets;
    socket.onmessage?.({ data: new ArrayBuffer(48_000) });
    micHears(0.1);
    micHears(0.1);
    expect(volumes.at(-1)).toBeLessThan(0.3);
    vi.advanceTimersByTime(800);
    expect(volumes.at(-1)).toBe(1); // only a cough
    socket.onmessage?.({ data: '{"type":"interrupted"}' });
    expect(sources[0].stop).toHaveBeenCalled();
  });

  it('sends nothing while muted, or over a line that is full', async () => {
    const { sockets, micHears } = browser();
    const call = await LiveCall.start(start, events());
    const [socket] = sockets;
    call.mute(true);
    micHears(0.1);
    call.mute(false);
    socket.bufferedAmount = 100_000;
    micHears(0.1);
    expect(socket.sent).toHaveLength(0);
    socket.bufferedAmount = 0;
    micHears(0.1);
    expect(socket.sent).toHaveLength(1);
  });

  it('ends once, with what the server says, and lets go of everything', async () => {
    const { sockets, stopTrack, contexts } = browser();
    const told = events();
    const call = await LiveCall.start(start, told);
    const [socket] = sockets;
    call.hangUp();
    expect(socket.sent.at(-1)).toBe('{"type":"stop"}');
    const end: Partial<LiveCallEnd> = { reason: 'stop', threadId: 't1', turnsCount: 2 };
    socket.onmessage?.({ data: JSON.stringify({ type: 'end', ...end }) });
    call.drop();
    expect(told.onEnd).toHaveBeenCalledTimes(1);
    expect(told.onEnd).toHaveBeenCalledWith(expect.objectContaining(end));
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(contexts.map((context) => context.closed)).toEqual([1, 1]);
  });

  it('says when the line went dead', async () => {
    const { sockets } = browser();
    const told = events();
    await LiveCall.start(start, told);
    sockets[0].close();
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
    expect(invite(true, 360)).toContain(t.liveCall(6));
    expect(invite(true, 0)).toContain(t.liveLimit);
  });
});

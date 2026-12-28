import { describe, expect, it, vi } from 'vitest';
import type { LiveVoice, LiveVoiceEvents, OpenLiveVoice } from '../src/integrations/geminiLive.js';
import type { StreamSpeech } from '../src/integrations/ttsRouter.js';
import { callWithReader, type OpenEars } from '../src/services/readingCall.js';

const nap = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** So many milliseconds of sound. */
const sound = (ms: number) => Buffer.alloc(ms * 48, 1);

async function setup(over: { isResting?: boolean; read?: StreamSpeech; replies?: string[] } = {}) {
  const log: string[] = [];
  const asked: Array<{ system: string; user: string }> = [];
  const nativeCalls: Array<{ system: string; told: string[]; sound: number }> = [];
  const replies = [...(over.replies ?? [])];
  let ears!: Parameters<OpenEars>[0];
  let earsClosed = 0;
  const native: OpenLiveVoice = async (params) => {
    const call = { system: params.system, told: [] as string[], sound: 0 };
    nativeCalls.push(call);
    return {
      sendAudio: (pcm) => void (call.sound += pcm.length),
      sendText: (text) => void call.told.push(text),
      close: () => undefined,
    } satisfies LiveVoice;
  };
  const read = vi.fn<StreamSpeech>(over.read ?? (async (_line, onSound) => onSound(sound(150))));
  const open = callWithReader({
    native,
    ears: async (events) => {
      ears = events;
      return {
        sendAudio: () => undefined,
        sendText: () => undefined,
        close: () => void (earsClosed += 1),
      };
    },
    generate: (async (user: string, _task: string, options: { systemInstruction: string }) => {
      asked.push({ system: options.systemInstruction, user });
      const reply = replies.shift() ?? 'Ha, tushunaman sizni.';
      return { data: JSON.stringify({ tone: 'caring', reply }), provider: 'gemini-flash-free' };
    }) as never,
    read,
    mannerOf: () => 'warm',
    isResting: () => over.isResting ?? false,
  });
  let said = '';
  const events: LiveVoiceEvents = {
    onAudio: () => log.push('sound'),
    onInterrupted: () => log.push('interrupted'),
    onHeard: (text) => log.push(`heard:${text}`),
    onSaid: (text) => void (said += text),
    onTurnEnd: () => log.push('end'),
    onClosed: (reason) => log.push(`closed:${reason}`),
  };
  const call = await open({ system: 'You are Malika.', uzbekVoice: 'v' }, events);
  /** A whole line of the learner, as the ears tell it. */
  const speak = (text: string) => {
    ears.onActivity(true);
    ears.onHeard(text);
    ears.onActivity(false);
  };
  return {
    call, log, asked, nativeCalls, read, speak,
    ears: () => ears, said: () => said, earsClosed: () => earsClosed,
  }; // prettier-ignore
}

describe('A call with the voice that knows Uzbek', () => {
  it('listens, thinks and speaks, and remembers what was said', async () => {
    const it = await setup({ replies: ['Salom! Qalaysiz?', 'Dam oling.'] });
    it.call.sendText('[Begin.]');
    await nap(400);
    expect(it.said()).toBe('Salom! Qalaysiz?');
    expect(it.log).toEqual(['sound', 'end']);
    expect(it.read.mock.calls[0][0]).toMatchObject({ text: 'Salom! Qalaysiz?', voice: 'v' });
    expect(it.read.mock.calls[0][0].style).toContain('now caring');
    it.speak('Bugun charchadim');
    await nap(400);
    expect(it.log.slice(2)).toEqual(['heard:Bugun charchadim', 'sound', 'end']);
    expect(it.asked[1].system).toContain('You are Malika.');
    expect(it.asked[1].user).toContain('You: Salom! Qalaysiz?');
    expect(it.asked[1].user).toContain('They now say:\nBugun charchadim');
    expect(it.nativeCalls).toEqual([]);
  });

  it('stops when the learner speaks over it, and knows how far it came', async () => {
    const long = 'Bu juda uzun gap va uni hech kim oxirigacha eshitmaydi albatta.';
    const it = await setup({ read: async (_l, onSound) => onSound(sound(3_000)), replies: [long] });
    it.speak('Gapirib bering');
    await nap(700);
    it.ears().onActivity(true);
    expect(it.log.at(-1)).toBe('interrupted');
    const heard = it.said();
    expect(heard.length).toBeGreaterThan(0);
    expect(heard.length).toBeLessThan(long.length);
    await nap(300);
    expect(it.said()).toBe(heard);
    it.ears().onHeard('To‘xtang');
    it.ears().onActivity(false);
    await nap(50);
    expect(it.asked[1].user).toContain(`You: ${heard.trim()}—`);
    it.call.close();
  });

  it('waits for the rest when somebody only took a breath', async () => {
    let isLate = true;
    const it = await setup({
      read: async (_line, onSound, signal) => {
        if (isLate) await nap(120);
        isLate = false;
        if (!signal?.aborted) onSound(sound(100));
      },
    });
    it.speak('Men kecha');
    await nap(20);
    it.speak('bozorga bordim');
    await nap(400);
    expect(it.asked.at(-1)?.user).toContain('Men kecha bozorga bordim');
    expect(it.log.filter((entry) => entry === 'sound')).toHaveLength(1);
    expect(it.log).not.toContain('interrupted');
  });

  it('goes on with the other voice when the limit is reached, and nothing is lost', async () => {
    const read = vi
      .fn<StreamSpeech>()
      .mockImplementationOnce(async (_line, onSound) => onSound(sound(100)))
      .mockRejectedValue(new Error('10 requests per day'));
    const it = await setup({ read, replies: ['Salom!', 'Xo‘sh?'] });
    it.call.sendText('[Begin.]');
    await nap(300);
    it.speak('Ishdan ketdim');
    it.call.sendAudio(sound(1));
    await nap(100);
    expect(it.earsClosed()).toBe(1);
    expect(it.nativeCalls).toHaveLength(1);
    const [voice] = it.nativeCalls;
    expect(voice.system).toContain('You: Salom!');
    expect(voice.system).not.toContain('was cut'); // nobody has noticed anything
    expect(voice.system).toContain('They: Ishdan ketdim');
    expect(voice.told).toEqual(['[Answer what they said last.]']);
    it.call.sendAudio(sound(1));
    expect(voice.sound).toBeGreaterThan(0);
    expect(it.log).not.toContain('closed:');
  });

  it('is held by the other voice from the start while the limit lasts', async () => {
    const it = await setup({ isResting: true });
    it.call.sendText('[Begin.]');
    expect(it.nativeCalls[0]).toMatchObject({ system: 'You are Malika.', told: ['[Begin.]'] });
    expect(it.asked).toEqual([]);
  });

  it('tells when the ears are gone, so that the call can be opened again', async () => {
    const it = await setup();
    it.ears().onClosed('code 1006');
    expect(it.log).toEqual(['closed:code 1006']);
  });
});

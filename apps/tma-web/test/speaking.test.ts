import { afterEach, describe, expect, it, vi } from 'vitest';
import { newClipUpload, sendRoleplayVoiceTurn, sendTalkTurn } from '../src/lib/apiClient.ts';
import { ClipUpload, pcm16, type SentClip } from '../src/lib/clipUpload.ts';
import { speechParts } from '../src/lib/sentences.ts';
import { playSpeech, stopActiveAudioPlayback } from '../src/lib/speechFallback.ts';
import { pauseFor, UtteranceFinder } from '../src/lib/utterance.ts';

afterEach(() => vi.unstubAllGlobals());

const RATE = 16_000;
/** A tone as loud as `level` (RMS). */
const tone = (ms: number, level: number) =>
  Float32Array.from(
    { length: (RATE * ms) / 1000 },
    (_, i) => level * Math.SQRT2 * Math.sin((2 * Math.PI * 200 * i) / RATE),
  );
const VOICE = 0.1;
const HUSH = 0.001;

function listen(pauseMs = 1_000) {
  const heard: Float32Array[] = [];
  const told: string[] = [];
  let sent = 0;
  const finder = new UtteranceFinder(pauseMs, {
    onStart: () => told.push('start'),
    onSound: (samples) => (sent += samples.length),
    onPause: () => told.push('pause'),
    onEnd: (sound) => {
      told.push('end');
      heard.push(Float32Array.from(sound.flatMap((part) => [...part])));
    },
  });
  /** In pieces as a browser hands them over, which do not fit the frames. */
  const say = (...parts: Array<[ms: number, level: number]>) => {
    const all = Float32Array.from(parts.flatMap(([ms, level]) => [...tone(ms, level)]));
    for (let i = 0; i < all.length; i += 1024) finder.add(all.slice(i, i + 1024));
  };
  const msOf = (sound: Float32Array) => (sound.length / RATE) * 1000;
  return { finder, heard, told, say, msOf, sentMs: () => (sent / RATE) * 1000 };
}

describe('What somebody says', () => {
  it('begins with the quiet sound before the first vowel', () => {
    const { say, heard, msOf } = listen();
    say([2_000, HUSH], [120, 0.008], [800, VOICE], [1_200, HUSH]); // "th" is 120 ms long
    expect(heard).toHaveLength(1);
    expect(msOf(heard[0])).toBeGreaterThan(120 + 800 + 280);
    expect(msOf(heard[0])).toBeLessThan(800 + 400 + 340); // and no long silence around it
  });

  it('is not over when somebody looks for a word', () => {
    expect([pauseFor('A1'), pauseFor('A2'), pauseFor('B1'), pauseFor('C1')]).toEqual([
      1_500, 1_500, 1_250, 1_000,
    ]);
    const { say, heard, told } = listen(pauseFor('A2'));
    say([700, VOICE], [1_200, HUSH], [700, VOICE]);
    expect(heard).toHaveLength(0);
    say([1_600, HUSH]);
    expect(heard).toHaveLength(1);
    expect(told).toEqual(['start', 'pause', 'pause', 'end']);
  });

  it('keeps the pause between two words, but does not send it before the second one', () => {
    const { say, heard, msOf, sentMs } = listen();
    say([600, VOICE], [900, HUSH]);
    expect(sentMs()).toBeLessThan(600 + 320 + 20);
    say([600, VOICE], [1_100, HUSH]);
    expect(msOf(heard[0])).toBeGreaterThan(600 + 900 + 600);
    expect(sentMs()).toBe(msOf(heard[0]));
  });

  it('is more than a click, and ends in a noisy place too', () => {
    const quiet = listen();
    quiet.say([500, HUSH], [60, VOICE], [2_000, HUSH], [80, VOICE], [2_000, HUSH]);
    expect(quiet.told).toEqual([]);

    const street = listen();
    street.say([1_500, 0.027], [900, 0.12], [1_200, 0.027]);
    expect(street.told).toEqual(['start', 'pause', 'end']);
  });

  it('is sent after a minute, or at once when the learner wants it', () => {
    const { say, heard, finder, told } = listen();
    say([61_000, VOICE]);
    expect(heard).toHaveLength(1);
    say([500, VOICE]);
    expect(finder.finish()).toBe(true);
    expect(heard).toHaveLength(2);
    expect(finder.finish()).toBe(false);
    say([500, VOICE]);
    finder.reset(); // the partner is speaking now
    say([2_000, HUSH]);
    expect(told.filter((it) => it === 'end')).toHaveLength(2);
  });
});

describe('A clip on its way while it is spoken', () => {
  const sender = (fails: (index: number, tries: number) => boolean = () => false) => {
    const got = new Map<number, ArrayBuffer>();
    let calls = 0;
    const upload = new ClipUpload(async (_id, index, sound) => {
      calls += 1;
      if (fails(index, calls)) throw new Error('lost');
      got.set(index, sound);
    });
    return { upload, got, calls: () => calls };
  };

  it('goes in seconds, and the last bit as soon as there is a pause', async () => {
    const { upload, got } = sender();
    for (let i = 0; i < 125; i += 1) upload.add(tone(20, VOICE)); // 2.5 s
    expect(got.size).toBe(2);
    upload.flush();
    expect(got.size).toBe(3);
    expect(await upload.finish()).toMatchObject({ pieces: 3 });
    const bytes = [...got.values()].reduce((sum, piece) => sum + piece.byteLength, 0);
    expect(bytes).toBe(2.5 * RATE * 2);
    expect(new Int16Array(pcm16(Float32Array.of(0, 1, -1, 2)))).toEqual(
      Int16Array.of(0, 32_767, -32_768, 32_767),
    );
  });

  it('tells the server about a pause, so that Uzbek is written down at once', async () => {
    const pauses: Array<string | null> = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      pauses.push(new Headers(init.headers).get('X-Clip-Pause'));
      return new Response(null, { status: 204 });
    });
    const uzbek = newClipUpload('t', true);
    for (let i = 0; i < 60; i += 1) uzbek.add(tone(20, VOICE)); // 1.2 s
    uzbek.flush(true);
    await uzbek.finish();
    const english = newClipUpload('t');
    english.add(tone(20, VOICE));
    english.flush(true);
    await english.finish();
    expect(pauses).toEqual([null, 'uz', null]);
    vi.unstubAllGlobals();
  });

  it('is tried twice, and given up when that does not help', async () => {
    const once = sender((_index, tries) => tries === 1);
    once.upload.add(tone(1_000, VOICE));
    expect(await once.upload.finish()).toMatchObject({ pieces: 1 });
    expect(once.calls()).toBe(2);
    const never = sender((index) => index === 1);
    never.upload.add(tone(1_000, VOICE));
    never.upload.add(tone(1_000, VOICE));
    expect(await never.upload.finish()).toBeNull();
    expect(await sender().upload.finish()).toBeNull(); // nothing was said
  });

  const blob = new Blob(['RIFF'], { type: 'audio/wav' });
  const talk = (sent: Promise<SentClip | null>) =>
    sendTalkTurn(
      {
        token: 't',
        clip: { blob, sent },
        history: [],
        activeSpeechSec: 2,
        targetAccent: 'US',
        uiLang: 'uz_latn',
        optInDataset: false,
      },
      () => undefined,
    );
  const scene = (sent: Promise<SentClip | null>) =>
    sendRoleplayVoiceTurn({
      token: 't',
      scenarioSlug: 's',
      history: [],
      goalsDone: [],
      clip: { blob, sent },
      activeSpeechSec: 2,
      targetAccent: 'US',
      uiLang: 'uz_latn',
    });

  for (const [name, ask] of [
    ['a talk', talk],
    ['a scene', scene],
  ] as const) {
    it(`is only named in ${name}, and sent whole when the server lacks a piece`, async () => {
      const forms: FormData[] = [];
      const answers: Response[] = [];
      vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
        forms.push(init.body as FormData);
        return answers.shift() ?? new Response('{}');
      });
      await ask(Promise.resolve({ id: 'clip-1', pieces: 3 }));
      expect([forms[0].get('clipId'), forms[0].get('clipPieces')]).toEqual(['clip-1', '3']);
      expect(forms[0].has('audio')).toBe(false);

      await ask(Promise.resolve(null));
      expect(forms[1].get('audio')).toBeInstanceOf(Blob);

      answers.push(Response.json({ error: 'CLIP_INCOMPLETE' }, { status: 409 }));
      await ask(Promise.resolve({ id: 'clip-2', pieces: 1 }));
      expect(forms).toHaveLength(4);
      expect(forms[3].get('audio')).toBeInstanceOf(Blob);
      expect(forms[3].has('clipId')).toBe(false);

      answers.push(Response.json({ error: 'QUOTA_EXCEEDED' }, { status: 429 }));
      await expect(ask(Promise.resolve({ id: 'clip-3', pieces: 1 }))).rejects.toMatchObject({
        status: 429,
      });
      expect(forms).toHaveLength(5);
    });
  }

  it('says which piece it is in the headers', async () => {
    const asked: Array<[string, Headers]> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      asked.push([url, init.headers as Headers]);
      return new Response(null, { status: 204 });
    });
    const upload = newClipUpload('token');
    upload.add(tone(2_000, VOICE));
    upload.add(tone(100, VOICE));
    const sent = await upload.finish();
    expect(asked.map(([url]) => url)).toEqual(['/api/v1/clips', '/api/v1/clips']);
    expect(asked.map(([, headers]) => headers.get('X-Clip-Piece'))).toEqual(['0', '1']);
    expect(asked[0][1].get('X-Clip-Id')).toBe(sent?.id);
    expect(asked[0][1].get('Content-Type')).toBe('application/octet-stream');
  });
});

describe('A line that is read aloud', () => {
  it('is split after its first real sentence', () => {
    expect(speechParts('Oh, that sounds tiring! Do you take the bus? Or do you drive?')).toEqual([
      'Oh, that sounds tiring!',
      'Do you take the bus? Or do you drive?',
    ]);
    expect(speechParts('Oh! That sounds tiring.')).toEqual(['Oh! That sounds tiring.']);
    expect(speechParts('It picks up at 8 a.m. Monday, says Mr. Lee. Is that fine?')).toEqual([
      'It picks up at 8 a.m. Monday, says Mr. Lee.',
      'Is that fine?',
    ]);
    expect(speechParts('She said, “I love it here.” What about you?')).toEqual([
      'She said, “I love it here.”',
      'What about you?',
    ]);
    expect(speechParts('Ассалому алайкум! Ўзингиз қандайсиз, ишлар яхшими?')).toEqual([
      'Ассалому алайкум!',
      'Ўзингиз қандайсиз, ишлар яхшими?',
    ]);
    expect(speechParts('version 2.5 is out. go on')).toEqual(['version 2.5 is out. go on']);
    expect(speechParts('  ')).toEqual([]);
    const long = speechParts('This is one more sentence of the talk. '.repeat(40));
    expect(long.every((part) => part.length <= 480)).toBe(true);
    expect(long.join(' ')).toBe('This is one more sentence of the talk. '.repeat(40).trim());
  });

  /** A browser in which sound ends when the test says so. */
  const browser = (voice: (text: string) => Promise<Response>) => {
    const asked: string[] = [];
    const playing: Array<{ onended: (() => void) | null; url: string }> = [];
    vi.stubGlobal('window', {});
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
      const { text } = JSON.parse(String(init.body)) as { text: string };
      asked.push(text);
      return voice(text);
    });
    vi.stubGlobal(
      'Audio',
      class {
        onended: (() => void) | null = null;
        constructor(public url: string) {
          playing.push(this);
        }
        play = async () => undefined;
        pause = () => undefined;
      },
    );
    return { asked, playing };
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
  const read = (text: string) => playSpeech({ token: 't', text, targetAccent: 'US' });

  it('is heard from its first sentence on, while the rest is still being made', async () => {
    let finishRest: (res: Response) => void = () => undefined;
    const { asked, playing } = browser((text) =>
      text.startsWith('First')
        ? Promise.resolve(new Response('voice'))
        : new Promise((resolve) => (finishRest = resolve)),
    );
    let isOver = false;
    const line = read('First comes this one. Then there is more.').then(() => (isOver = true));
    await settle();
    expect(asked).toEqual(['First comes this one.', 'Then there is more.']);
    expect(playing).toHaveLength(1);
    playing[0].onended?.();
    await settle();
    expect(isOver).toBe(false);
    finishRest(new Response('voice'));
    await settle();
    expect(playing).toHaveLength(2);
    playing[1].onended?.();
    await line;
  });

  it('does not go on after it was stopped or somebody else began', async () => {
    const { playing } = browser(() => Promise.resolve(new Response('voice')));
    const line = read('One sentence to be heard. Two are too many now.');
    await settle();
    stopActiveAudioPlayback();
    await line; // at once
    await settle();
    expect(playing).toHaveLength(1);

    const slow = browser(() => new Promise(() => undefined));
    const waiting = read('Nobody hears this sentence. Nor the next one.');
    await settle();
    stopActiveAudioPlayback();
    await waiting;
    expect(slow.playing).toHaveLength(0);
  });
});

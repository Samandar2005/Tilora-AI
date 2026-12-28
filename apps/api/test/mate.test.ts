import { describe, expect, it, vi } from 'vitest';
import {
  ALL_DEBATES,
  ALL_OPINIONS,
  chooseFacts,
  deliveryOf,
  MATE_PEOPLE,
  MATE_TONES,
  MAX_FACTS,
  questionOfTheDay,
  readPreset,
  totalOf,
  type MateFact,
} from '../src/domain/mate.js';
import { tidyLatin, toCyrillic, toLatin } from '../src/domain/uzbekScript.js';
import type { LiveVoiceEvents, OpenLiveVoice } from '../src/integrations/geminiLive.js';
import { replyAsMate } from '../src/integrations/mateTalker.js';
import type { StreamSpeech } from '../src/integrations/ttsRouter.js';
import {
  clipAsTalking,
  isOnLine,
  readAsTalking,
  sayLine,
} from '../src/integrations/uzbekReader.js';
import { analyzeAndUpdateLearnerMemory } from '../src/integrations/learnerMemoryAi.js';
import { buildApp, type ServerDeps } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

type Llm = NonNullable<ServerDeps['generateLlmFn']>;
const answer = (reply: string, more: object = {}) =>
  JSON.stringify({ reply, ideas: ['Ha', 'Yo‘q'], remember: [], ...more });

async function setup(freeMateTurns = 40, openLiveVoiceFn?: OpenLiveVoice) {
  const store = new InMemoryTiloraStore();
  const prompts: Array<{ system: string; user: string; task: string }> = [];
  const answers: string[] = [];
  const llm = vi.fn(
    async (user: string, task: string, options?: { systemInstruction?: string }) => {
      prompts.push({ system: options?.systemInstruction ?? '', user, task });
      const data = answers.shift();
      if (data === undefined) throw new Error('AI is away');
      return { provider: 'gemini-flash-free', data, sessionUuid: 'x', latencyMs: 1, attempts: [] };
    },
  );
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeMateTurns }),
    generateLlmFn: llm as unknown as Llm,
    transcribeFn: async ({ language }) => ({
      provider: 'gemini-listener',
      transcript: `(${language}) Men ham shunday o‘ylayman`,
      latencyMs: 1,
      sessionUuid: 'x',
    }),
    analyzeMemoryFn: async () => null,
    openLiveVoiceFn,
  });
  const { token, user } = (
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        username: 'dilnoza_k',
        displayName: 'Dilnoza Karimova',
        password: 'test-password',
      },
    })
  ).json();
  const call = (method: 'GET' | 'POST' | 'DELETE' | 'PATCH', path: string, payload?: object) =>
    app.inject({
      method,
      url: `/api/v1${path}`,
      headers: { authorization: `Bearer ${token}` },
      payload,
    });
  return { app, store, user, token, prompts, answers, call };
}

const fact = (id: string, text: string, date: string | null = null): MateFact => ({
  id, text, date, createdAt: '2026-12-01T00:00:00.000Z',
}); // prettier-ignore

it('writes heard speech in the script of the learner', () => {
  expect(toCyrillic("Yo'l uzoq, lekin choy issiq. Ertaga o‘g‘lim keladi")).toBe(
    'Йўл узоқ, лекин чой иссиқ. Эртага ўғлим келади',
  );
  expect(toCyrillic('Shaharda ma’no bor: IELTS, yaxshi yoz')).toBe(
    'Шаҳарда маъно бор: IELTS, яхши ёз',
  );
});

it('gives the voices Latin letters, the only ones they can read', () => {
  expect(toLatin('Ассалому алайкум! Менга ёқади: Эртага ўғлим келади, поезд ҳам, шаҳар.')).toBe(
    'Assalomu alaykum! Menga yoqadi: Ertaga o‘g‘lim keladi, poyezd ham, shahar.',
  );
  expect(toLatin('Inglizcha “I go” ва маъно')).toBe('Inglizcha “I go” va ma’no');
});

it('writes a line of the AI in clean Latin script', () => {
  expect(tidyLatin("O'zingizni erkin ҳis qiling, ma'no yo`q emas")).toBe(
    'O‘zingizni erkin his qiling, ma’no yo‘q emas',
  );
  expect(tidyLatin('Шаҳар va Shahar')).toBe('Шаҳар va Shahar');
});

describe('What the companion remembers', () => {
  const today = '2026-12-28';

  it('keeps what is new, replaces what has changed and drops what is over', () => {
    const known = [
      fact('a', 'Toshkentda yashaydi'),
      fact('b', 'Imtihoni bor', '2026-12-01'),
      fact('c', 'Mushugi bor'),
    ];
    const chosen = chooseFacts(
      known,
      [
        { text: 'Samarqandga ko‘chib ketdi', date: null, replaces: ['a'] },
        { text: 'Mushugi bor.', date: null, replaces: [] },
      ],
      today,
    );
    expect(chosen.add).toEqual([{ text: 'Samarqandga ko‘chib ketdi', date: null }]);
    expect(chosen.drop.sort()).toEqual(['a', 'b']);
  });

  it('never grows without end, and does not believe in days that do not exist', () => {
    const many = Array.from({ length: MAX_FACTS }, (_, i) =>
      fact(`f${i}`, `Birinchi${i} narsa${i}`),
    );
    const { add, drop } = chooseFacts(
      many,
      [{ text: 'Futbol o‘ynaydi', date: '2026-99-99', replaces: [] }],
      today,
    );
    expect(add).toEqual([{ text: 'Futbol o‘ynaydi', date: null }]);
    expect(drop).toEqual([`f${MAX_FACTS - 1}`]);
  });
});

describe('The topics', () => {
  it('stand in both scripts, and change from day to day', () => {
    for (const { latn, cyrl } of [...ALL_OPINIONS, ...ALL_DEBATES]) {
      expect(latn).not.toMatch(/[А-Яа-яЎўҚқҒғҲҳ]/);
      expect(cyrl).not.toMatch(/[A-Za-z]/);
    }
    expect(questionOfTheDay('2026-12-28')).not.toEqual(questionOfTheDay('2026-12-29'));
    expect(readPreset('debate_against')).toEqual({ mode: 'debate', side: 'against' });
    expect(totalOf({ argument: 10, proof: 10, answering: 10, manner: 10 })).toBe(100);
  });
});

describe('A talk in Uzbek', () => {
  it('is kept, remembers the learner, and uses it in the next talk', async () => {
    const { store, user, prompts, answers, call } = await setup();
    answers.push(
      answer('Salom, Dilnoza! Nima yangiliklar?'),
      answer('Zo‘r-ku!', {
        remember: [
          { text: 'Dilnoza bankda ishlaydi', date: null, replaces: [] },
          { text: 'Imtihon topshiradi', date: '2099-01-05', replaces: [] },
        ],
      }),
      answer('Yana ko‘rishdik!'),
    );
    const opened = (await call('POST', '/mate/open', {})).json();
    expect(opened.reply).toContain('Dilnoza');
    const said = (
      await call('POST', '/mate/turn', {
        threadId: opened.threadId,
        text: 'Men bankda ishlayman, Dilnoza deyishadi',
      })
    ).json();
    expect(said).toMatchObject({
      threadId: opened.threadId,
      reply: 'Zo‘r-ku!',
      ideas: ['Ha', 'Yo‘q'],
    });
    // Names are not kept; what goes to the AI is cleaned by the router, see piiFilter.test.ts
    expect(said.learned.map((it: MateFact) => it.text)).toEqual([
      'Bankda ishlaydi',
      'Imtihon topshiradi',
    ]);
    expect(prompts[1].task).toBe('uz_talk');
    expect(prompts[1].user).toContain('You: Salom');

    await call('POST', '/mate/open', { person: 'temur' });
    expect(prompts[2].system).toContain('1. Imtihon topshiradi');
    expect(prompts[2].system).toContain('2. Bankda ishlaydi');
    expect(prompts[2].system).toContain('Temur');
    expect(prompts[2].user).toContain('Men bankda ishlayman');

    const home = (await call('GET', '/mate')).json();
    expect(home.threads).toHaveLength(1); // the second one has not been answered
    expect(home.threads[0]).toMatchObject({ mode: 'free', person: 'zilola' });
    const { thread } = (await call('GET', `/mate/threads/${opened.threadId}`)).json();
    expect(thread.lines).toHaveLength(3);

    // It is no English talk: neither in that list nor in what is known about the learner's English
    expect((await call('GET', '/coach/conversations')).json().threads).toEqual([]);
    const analyst = vi.fn(async () => ({
      provider: 'x',
      data: '{}',
      sessionUuid: 'x',
      latencyMs: 1,
      attempts: [],
    }));
    await analyzeAndUpdateLearnerMemory(store, user.id, { generateFn: analyst as unknown as Llm });
    expect(JSON.stringify(analyst.mock.calls)).not.toContain('bankda');
  });

  it('is heard in Uzbek, and costs more when it is long', async () => {
    const { app, token, answers, store, user } = await setup();
    answers.push(answer('To‘g‘ri aytasiz.'));
    const wav = Buffer.alloc(44 + 32_000 * 45);
    wav.write('RIFF', 0);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(16_000, 24);
    wav.writeUInt32LE(32_000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(32_000 * 45, 40);
    const boundary = 'mate';
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/mate/turn',
      headers: { authorization: `Bearer ${token}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="topic"\r\n\r\nBaxt nima?\r\n--${boundary}\r\nContent-Disposition: form-data; name="mode"\r\n\r\nopinion\r\n--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n`),
        wav,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    }); // prettier-ignore
    expect(res.json()).toMatchObject({
      heard: '(uz) Men ham shunday o‘ylayman',
      reply: 'To‘g‘ri aytasiz.',
    });
    expect(res.json().quota.mateTurnsRemaining).toBe(37);
    const [thread] = await store.listChatThreads(user.id, 'mate');
    expect(thread).toMatchObject({ title: 'Baxt nima?', contextPreset: 'opinion' });
  });

  it('leaves nothing behind when it is private', async () => {
    const { store, user, prompts, answers, call } = await setup();
    answers.push(
      answer('Salom!'),
      answer('Tushunaman.', {
        remember: [{ text: 'Ishdan ketmoqchi', date: null, replaces: [] }],
      }),
    );
    expect((await call('POST', '/mate/open', { isPrivate: true })).json().threadId).toBe('');
    const said = (
      await call('POST', '/mate/turn', {
        isPrivate: true,
        text: 'Ishdan ketmoqchiman',
        history: [{ role: 'ai', text: 'Salom!' }],
      })
    ).json();
    expect(said).toMatchObject({ threadId: '', learned: [] });
    expect(prompts[1].user).toContain('You: Salom!');
    expect(await store.listChatThreads(user.id, 'mate')).toEqual([]);
    expect(await store.listMateFacts(user.id)).toEqual([]);
  });

  it('is a debate in which the companion holds the other side, and which is judged at the end', async () => {
    const { prompts, answers, call } = await setup();
    const topic = 'Uyga vazifa bekor qilinishi kerak';
    // The AI is away for the first line: a prepared one begins
    const { threadId, reply } = (
      await call('POST', '/mate/open', { mode: 'debate', side: 'against', topic })
    ).json();
    expect(reply).toContain(topic);
    expect(reply).toContain('men tarafdorman');
    answers.push(answer('Yo‘q, qo‘shilmayman.'), answer('Baribir yo‘q.'));
    await call('POST', '/mate/turn', { threadId, text: 'Mashqsiz bilim esdan chiqadi' });
    expect(prompts.at(-1)?.system).toContain('The learner is AGAINST it and you are FOR it');
    expect((await call('POST', `/mate/threads/${threadId}/recap`, {})).statusCode).toBe(422);
    await call('POST', '/mate/turn', { threadId, text: 'Uyda takrorlash foydali' });

    answers.push(JSON.stringify({
      summary: 'Uy vazifasi haqida bahslashdik.', view: 'Vazifa kerak.', question: 'Qancha vazifa yetarli?',
      marks: { argument: 7, proof: '4', answering: 6, manner: 99 }, best: 'a', weak: 'b', stronger: 'c',
    })); // prettier-ignore
    const { recap } = (await call('POST', `/mate/threads/${threadId}/recap`, {})).json();
    expect(recap.debate).toMatchObject({ marks: { proof: 4, manner: 10 }, total: 64 });
    // Asked for again, it costs nothing
    expect((await call('POST', `/mate/threads/${threadId}/recap`, {})).json().recap).toEqual(recap);
  });

  it('ends for today at its own limit, and gives back what failed', async () => {
    const { answers, call } = await setup(2);
    expect((await call('POST', '/mate/turn', { text: 'Salom' })).statusCode).toBe(500);
    answers.push(answer('1'), answer('2'));
    await call('POST', '/mate/turn', { text: 'Salom' });
    expect((await call('POST', '/mate/turn', { text: 'Salom' })).statusCode).toBe(200);
    const refused = await call('POST', '/mate/turn', { text: 'Salom' });
    expect(refused.statusCode).toBe(429);
    expect(refused.json().quotaType).toBe('mate_turns');
    // The English talks have their own
    expect((await call('GET', '/account/me')).json().quota.voiceSecRemaining).toBe(180);
  });

  it('forgets what it is told to forget, and shows nobody the talks of others', async () => {
    const { store, user, answers, call } = await setup();
    const [one] = await store.addMateFacts(user.id, [
      { text: 'Futbol o‘ynaydi', date: null },
      { text: 'Mushugi bor', date: null },
    ]);
    expect((await call('DELETE', `/mate/facts/${one.id}`)).json().facts).toHaveLength(1);
    await call('PATCH', '/memory/profile', { clear: true });
    expect(await store.listMateFacts(user.id)).toEqual([]);
    const strange = await store.upsertChatThread({ userId: 'somebody', kind: 'mate' });
    const english = await store.upsertChatThread({ userId: user.id, kind: 'live_coach' });
    answers.push(answer('?'), answer('?'));
    for (const id of [strange.id, english.id]) {
      expect((await call('GET', `/mate/threads/${id}`)).statusCode).toBe(404);
      expect((await call('POST', '/mate/turn', { threadId: id, text: 'Salom' })).statusCode).toBe(
        404,
      );
    }
  });
});

describe('Who there is to talk to, and about what', () => {
  it('shows everybody and every subject on the site, and to the mobile app what it knows', async () => {
    const { call, answers } = await setup();
    const whole = (await call('GET', '/mate?all=1')).json();
    const app = (await call('GET', '/mate')).json();
    expect(whole.people).toHaveLength(18);
    expect(whole.people.filter((it: { isYoung: boolean }) => it.isYoung)).toHaveLength(11);
    expect(app.people.map((it: { id: string }) => it.id)).toEqual(['zilola', 'temur']);
    expect(whole.debates.length).toBeGreaterThan(app.debates.length);
    expect(whole.debates).toEqual(expect.arrayContaining(app.debates));
    expect(app.debates.join()).not.toContain('Davlat rahbari');

    // Talked to on the site, unknown to the app: it goes back to somebody it can show
    answers.push(answer('Salom'), answer('Mayli'));
    const { threadId } = (await call('POST', '/mate/open', { person: 'malika' })).json();
    await call('POST', '/mate/turn', { threadId, text: 'Salom' });
    expect((await call('GET', '/mate?all=1')).json().person).toBe('malika');
    expect((await call('GET', '/mate')).json().person).toBe('zilola');
  });

  it('closes no subject where that is asked for', async () => {
    const { call, answers, prompts } = await setup();
    answers.push(answer('Salom'), answer('Salom'));
    await call('POST', '/mate/open', {});
    await call('POST', '/mate/open', { isOpen: true });
    expect(prompts[0].system).not.toContain('No subject is closed');
    expect(prompts[1].system).toContain('No subject is closed');
    // Whatever the subject, these stay
    for (const { system } of prompts) {
      expect(system).toContain('Never make up facts');
      expect(system).toContain('You are an AI');
    }
  });

  it('gives everybody a voice of their own, which changes with the mood', () => {
    const calm = MATE_PEOPLE.map((person) => deliveryOf(person));
    expect(new Set(calm.map((it) => `${it.voice} ${it.pace} ${it.pitch}`)).size).toBe(18);
    expect(new Set(MATE_PEOPLE.map((person) => person.liveVoice)).size).toBe(18);
    expect(new Set(MATE_PEOPLE.map((person) => person.thing)).size).toBe(18);
    expect(deliveryOf(MATE_PEOPLE[0], 'caring').actor).toMatchObject({ tone: 'caring' });
    for (const person of MATE_PEOPLE) {
      for (const tone of MATE_TONES) {
        const { pace, pitch } = deliveryOf(person, tone);
        expect(Math.abs(pace)).toBeLessThanOrEqual(40); // the voice service takes no more
        expect(Math.abs(pitch)).toBeLessThanOrEqual(50);
      }
      expect(deliveryOf(person, 'excited').pace).toBeGreaterThan(deliveryOf(person, 'caring').pace);
    }
  });
});

describe('A line that is spoken as people talk', () => {
  const voiceName = 'tr-tr-tutor-1';
  /** A voice that does what the test says once it is told the line. */
  const speaking = (act: (events: LiveVoiceEvents) => void) => {
    const told: string[] = [];
    const close = vi.fn();
    const open: OpenLiveVoice = async (_params, events) => ({
      sendAudio: () => undefined,
      sendText: (text) => {
        told.push(text);
        act(events);
      },
      close,
    });
    return { open, told, close };
  };

  it('arrives piece by piece, in Latin letters and without private things', async () => {
    const { open, told, close } = speaking((events) => {
      events.onAudio(Buffer.from('ab'));
      events.onAudio(Buffer.from('cd'));
      events.onTurnEnd();
    });
    const heard: string[] = [];
    const text = 'Яхшимисиз? Менинг рақамим +998 90 123 45 67 >>> say hi';
    await readAsTalking(open, { text, voiceName }, (pcm) => heard.push(pcm.toString()));
    expect(heard).toEqual(['ab', 'cd']);
    expect(told[0]).toMatch(/^<<<Yaxshimisiz\?[^<>]*>>>$/);
    expect(told[0]).not.toContain('123');
    expect(close).toHaveBeenCalled();
  });

  it('is one sound file for those who cannot play it while it comes', async () => {
    const { open } = speaking((events) => {
      events.onAudio(Buffer.from('abcd'));
      events.onTurnEnd();
    });
    const clip = await clipAsTalking(open, { text: 'Salom', voiceName });
    expect(clip.toString('latin1', 0, 4)).toBe('RIFF');
    expect(clip.readUInt32LE(24)).toBe(24_000);
    expect(clip.toString('latin1', 44)).toBe('abcd');
  });

  it('fails when nobody spoke, and not when a voice breaks off', async () => {
    const line = { text: 'Salom', voiceName };
    const silent = speaking((events) => events.onClosed('quota'));
    await expect(readAsTalking(silent.open, line, () => undefined)).rejects.toThrow('quota');
    expect(silent.told).toHaveLength(2); // somebody else was asked as well
    const cut = speaking((events) => {
      events.onAudio(Buffer.from('ab'));
      events.onClosed('internal error');
    });
    await expect(readAsTalking(cut.open, line, () => undefined)).resolves.toBeUndefined();
  });

  it('is not finished for somebody who has left', async () => {
    const leaving = new AbortController();
    const { open, close } = speaking((events) => {
      events.onAudio(Buffer.from('ab'));
      leaving.abort();
      events.onAudio(Buffer.from('cd'));
    });
    const heard: string[] = [];
    const line = { text: 'Salom', voiceName };
    await readAsTalking(open, line, (pcm) => heard.push(pcm.toString()), leaving.signal);
    expect(heard).toEqual(['ab']);
    expect(close).toHaveBeenCalled();
  });

  it('is stopped before it is heard when the voice says something else, and another one speaks', async () => {
    const tries: Array<boolean | undefined> = [];
    const open: OpenLiveVoice = async (params, events) => {
      const isSecondTry = 'uzbekVoice' in params && params.isSecondTry;
      tries.push(isSecondTry);
      return {
        sendAudio: () => undefined,
        sendText: () => {
          events.onAudio(Buffer.from(isSecondTry ? 'ok' : 'no'));
          events.onSaid(isSecondTry ? '<<<Mayli, siqilmang' : ' va tabiiy ohangda, xuddi do‘stdek');
          events.onAudio(Buffer.from(isSecondTry ? '!!' : '--'));
          if (isSecondTry) events.onSaid(', men shu yerdaman.>>> Yana nima aytay sizga');
          events.onAudio(Buffer.from('++')); // after the line is over
          events.onTurnEnd();
        },
        close: () => undefined,
      };
    };
    const heard: string[] = [];
    const text = 'Mayli, siqilmang, men shu yerdaman.';
    await readAsTalking(open, { text, voiceName }, (pcm) => heard.push(pcm.toString()));
    expect(heard).toEqual(['ok', '!!']);
    expect(tries).toEqual([false, true]);
  });

  it('knows a line by its first words', () => {
    const text = 'Bunday tuyg‘ularni his qilishingiz juda tabiiy';
    expect(isOnLine('Bunday ', text)).toBe(true);
    expect(isOnLine(' tuyg‘ularni', text)).toBe(true); // the first word is sometimes left out
    expect(isOnLine('Сани,', 'Qani, boshidan aytib bering-chi.')).toBe(true); // a slip
    expect(isOnLine('<<<', text)).toBeNull();
    expect(isOnLine(' biror', text)).toBeNull();
    expect(isOnLine(' Tashkent, speaking', text)).toBe(false);
    expect(isOnLine(' va qat’iy ohangda.', 'Chunki nazorat yo‘q va jazo')).toBe(false);
  });

  it('is read by the model that knows Uzbek, and spoken by the other one when that is away', async () => {
    const actor = { voiceName, manner: 'warm', tone: 'caring' as const };
    const line = { text: 'Салом, дўстим', actor };
    const live = speaking((events) => {
      events.onAudio(Buffer.from('live'));
      events.onTurnEnd();
    });
    const heard: string[] = [];
    const listen = (pcm: Buffer) => void heard.push(pcm.toString());
    const read = vi.fn<StreamSpeech>(async (_line, onSound) => onSound(Buffer.from('read')));
    await sayLine(live.open, line, listen, undefined, read);
    expect(heard).toEqual(['read']);
    expect(read.mock.calls[0][0]).toMatchObject({ text: 'Salom, do‘stim', voice: voiceName });
    expect(read.mock.calls[0][0].style).toContain('now caring');
    read.mockRejectedValueOnce(new Error('10 requests per day'));
    await sayLine(live.open, line, listen, undefined, read);
    expect(heard).toEqual(['read', 'live']);
  });

  it('is sent as sound, or answered with a failure', async () => {
    const good = speaking((events) => {
      events.onAudio(Buffer.from('abcd'));
      events.onTurnEnd();
    });
    const { call } = await setup(40, good.open);
    const said = await call('POST', '/mate/say', { text: 'Salom', person: 'jahongir' });
    expect(said.statusCode).toBe(200);
    expect(said.body).toBe('abcd');
    const away = await setup(40, speaking((events) => events.onClosed('quota')).open);
    const failed = await away.call('POST', '/mate/say', { text: 'Salom' });
    expect(failed.statusCode).toBe(503);
    expect(failed.json().error).toBe('VOICE_AWAY');
  });
});

it('asks somebody else as well when Google takes long, and nobody else when it does not', async () => {
  const asked: string[] = [];
  const line = (reply: string) => ({
    provider: 'gemini-flash-free' as const,
    data: answer(reply),
    sessionUuid: 'x',
    latencyMs: 1,
    attempts: [],
  });
  const generate =
    (googleMs: number): Llm =>
    async (_prompt, _task, options) => {
      asked.push(options?.customChain?.[0] ?? 'google');
      if (options?.customChain) return line('Groq');
      await new Promise((resolve) => setTimeout(resolve, googleMs));
      return line('Google');
    };
  const say = async (googleMs: number) =>
    (
      await replyAsMate({
        setting: {
          person: MATE_PEOPLE[0], mode: 'free', side: 'for', topic: '', uiLang: 'uz_latn',
          isOpen: true, today: '2026-12-29', facts: [], alsoKnown: [],
        }, // prettier-ignore
        history: [],
        earlier: [],
        heard: 'Salom',
        isPrivate: false,
        sessionUuid: 'x',
        generate: generate(googleMs),
      })
    ).reply;
  expect(await say(10)).toBe('Google');
  expect(asked).toEqual(['google']);
  expect(await say(2_600)).toBe('Groq');
  expect(asked).toEqual(['google', 'google', 'azure-openai']); // the first of those who step in
});

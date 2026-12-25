import { writeFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import type { TelegramApi } from '../src/bot/telegramApi.js';
import { sendDueReminders } from '../src/bot/reminders.js';
import { shiftDateKeyDays } from '../src/domain/cefrProgress.js';
import {
  newJoinCode,
  readJoinCode,
  scoreOfSpeaking,
  scoreOfWords,
} from '../src/domain/homework.js';
import type { GenerateOptions } from '../src/integrations/zeroBudgetRouter.js';
import { buildApp } from '../src/server.js';
import { getTashkentDateKey, QuotaGuard } from '../src/services/quotaGuard.js';
import { buildXlsx } from '../src/services/xlsx.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const TODAY = getTashkentDateKey();
const TOMORROW = shiftDateKeyDays(TODAY, 1);
const ANSWER = 'Last weekend I go to the mountains with my friends and it was very nice';

/** A 16 kHz clip with a tone. */
function clip(seconds = 4): Buffer {
  const samples = seconds * 16_000;
  const wav = Buffer.alloc(44 + samples * 2);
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
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i += 1)
    wav.writeInt16LE(Math.round(Math.sin(i / 12) * 8_000), 44 + i * 2);
  return wav;
}

/** Reads the files of an archive without compression, checking every sum. */
function unzip(archive: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  let at = 0;
  while (archive.readUInt32LE(at) === 0x04034b50) {
    const size = archive.readUInt32LE(at + 18);
    const nameLength = archive.readUInt16LE(at + 26);
    const name = archive.toString('utf8', at + 30, at + 30 + nameLength);
    const data = archive.subarray(at + 30 + nameLength, at + 30 + nameLength + size);
    expect(archive.readUInt32LE(at + 14), name).toBe(crc32(data));
    files.set(name, data.toString('utf8'));
    at += 30 + nameLength + size;
  }
  expect(archive.readUInt32LE(archive.length - 6)).toBe(at); // where the directory begins
  expect(archive.readUInt16LE(archive.length - 12)).toBe(files.size);
  return files;
}

const MARKS = { answers_question: true, content: 8, grammar: 6, vocabulary: 7 };
async function setup(over: { marks?: () => object; voiceSec?: number } = {}) {
  const store = new InMemoryTiloraStore();
  const generate = vi.fn(async (_prompt: string, _task: string, options?: GenerateOptions) => {
    const system = options?.systemInstruction ?? '';
    const answer = system.startsWith('# HOMEWORK MARKER')
      ? {
          ...MARKS,
          mistakes: [
            { said: 'I go to', correct: 'I went to', why: 'o‘tgan zamon', kind: 'grammar' },
          ],
          comment: 'Fikr aniq.',
          ...over.marks?.(),
        }
      : system.startsWith('# WORD LIST')
        ? {
            words: [
              { word: 'reliable', meaning: 'ishonchli', cefr: 'B1' },
              { word: 'commute', meaning: 'qatnamoq' },
            ],
          }
        : { reply: 'And who pays?', hints: {}, goals_done: ['g1', 'g2'] };
    const data = JSON.stringify(answer);
    if (options?.validateOutput && !options.validateOutput(data))
      throw new Error('no provider left');
    return {
      provider: 'groq-llama-3.3' as const,
      data,
      sessionUuid: 's',
      latencyMs: 1,
      attempts: [],
    };
  });
  const said = { text: ANSWER };
  const sent: Array<{ method: string; payload: Record<string, any> }> = [];
  const telegramApi: TelegramApi = {
    call: async (method, payload) => {
      sent.push({ method, payload });
      return 200;
    },
    sendVoice: async () => 200,
    download: async () => Buffer.alloc(0),
  };
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeVoiceSec: over.voiceSec ?? 900 }),
    generateLlmFn: generate,
    telegramApi,
    analyzeMemoryFn: async () => null,
    measureAudioFn: async () => 20,
    transcribeFn: async () => ({
      provider: 'groq-whisper',
      transcript: said.text,
      latencyMs: 1,
      sessionUuid: 's',
    }),
    rateVoiceFn: async () => ({
      score: 80,
      sounds: [{ ruleId: 3, score: 55 }],
      provider: 'azure-f0',
    }),
  });
  const join = async (username: string, displayName: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username, displayName, password: 'test-password' },
    });
    const { token, user } = res.json();
    const headers = { authorization: `Bearer ${token}` };
    return {
      id: user.id as string,
      ask: (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
        app.inject({ method, url: `/api/v1${url}`, headers, payload }),
      answer: (homeworkId: string) => {
        const boundary = 'tilora-test';
        const file = `--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n`;
        return app.inject({
          method: 'POST',
          url: `/api/v1/homework/${homeworkId}/answer`,
          headers: { ...headers, 'content-type': `multipart/form-data; boundary=${boundary}` },
          payload: Buffer.concat([
            Buffer.from(file),
            clip(),
            Buffer.from(`\r\n--${boundary}--\r\n`),
          ]),
        });
      },
    };
  };
  const teacher = await join('teacher', 'Nodira Aliyeva');
  const student = await join('student', 'Aziz =SUM(1)');
  const { group } = (await teacher.ask('POST', '/groups', { name: 'B2 kechki' })).json();
  const give = async (task: object, more: object = {}) =>
    (
      await teacher.ask('POST', `/groups/${group.id}/homework`, {
        task,
        dueDate: TOMORROW,
        ...more,
      })
    ).json().homework;
  const enter = () => student.ask('POST', '/groups/join', { code: group.code });
  const mine = async () => (await student.ask('GET', '/homework')).json().homework;
  const report = async () => (await teacher.ask('GET', `/groups/${group.id}`)).json();
  return {
    app,
    store,
    generate,
    said,
    sent,
    telegramApi,
    join,
    teacher,
    student,
    group,
    give,
    enter,
    mine,
    report,
  };
}

describe('Marks', () => {
  it('are added up by the server, with the voice as a quarter when it was heard', () => {
    const marks = { content: 8, grammar: 6, vocabulary: 7 };
    expect(scoreOfSpeaking(marks, null, true)).toBe(70);
    expect(scoreOfSpeaking(marks, 90, true)).toBe(75);
    expect(scoreOfSpeaking({ content: 10, grammar: 10, vocabulary: 10 }, 100, false)).toBe(40);
    expect(scoreOfSpeaking({ content: 1, grammar: 1, vocabulary: 1 }, null, false)).toBe(10);
  });

  it('count a word once it was worked with after it was given', () => {
    const words = ['one', 'Two', 'three', 'four'].map((word) => ({
      word, meaning: '', ipa: '', partOfSpeech: '', cefr: '', example: null,
    })); // prettier-ignore
    const since = '2026-12-20T10:00:00.000Z';
    const vocab = [
      { word: 'one', lastUsedAt: '2026-12-19T10:00:00.000Z', ownSentence: null },
      { word: 'two', lastUsedAt: '2026-12-21T10:00:00.000Z', ownSentence: null },
      { word: 'three', lastUsedAt: null, ownSentence: 'It is three.' },
    ];
    expect(scoreOfWords(words, vocab, since)).toBe(50);
    expect(scoreOfWords([], vocab, since)).toBe(0);
  });
});

describe('Codes', () => {
  it('have no letters that look alike, and are read as people write them', () => {
    let next = 0;
    const code = newJoinCode((max) => (next += 7) % max);
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect(readJoinCode(' ab-2c 9d ')).toBe('AB2C9D');
  });
});

describe('An Excel file', () => {
  it('is a sound archive whose texts are texts', () => {
    const file = buildXlsx([
      {
        name: 'Baho: [1/2]?',
        columns: [
          { title: 'Ism', width: 20 },
          { title: 'Baho', width: 8 },
        ],
        rows: [
          ['=HYPERLINK("http://x")', 87],
          ['Ўғил & <qiz>\u0007', null],
        ],
      },
      { name: 'Bo‘sh', columns: [{ title: 'A', width: 5 }], rows: [] },
    ]);
    const files = unzip(file);
    expect([...files.keys()]).toEqual([
      '[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels',
      'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml',
    ]); // prettier-ignore
    const sheet = files.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain(
      't="inlineStr"><is><t xml:space="preserve">=HYPERLINK(&quot;http://x&quot;)</t>',
    );
    expect(sheet).toContain('<v>87</v>');
    expect(sheet).toContain('Ўғил &amp; &lt;qiz&gt;</t>');
    expect(sheet).not.toContain('<f>');
    expect(files.get('xl/workbook.xml')).toContain('name="Baho   1 2  "');
  });
});

describe('A group', () => {
  it('is joined with a code, after seeing whose it is', async () => {
    const { teacher, student, group, enter, report } = await setup();
    const typed = `${group.code.slice(0, 3)} ${group.code.slice(3).toLowerCase()}`;
    const seen = (await student.ask('GET', `/groups/by-code/${encodeURIComponent(typed)}`)).json();
    expect(seen.group).toEqual({ id: group.id, name: 'B2 kechki', teacherName: 'Nodira Aliyeva' });
    expect((await report()).students).toEqual([]);
    await enter();
    await enter(); // twice is once
    const { students } = await report();
    expect(students).toMatchObject([
      { userId: student.id, cefrLevel: 'A2', average: null, results: {} },
    ]);
    expect((await student.ask('GET', '/groups')).json()).toMatchObject({
      teaching: [], learning: [{ name: 'B2 kechki', teacherName: 'Nodira Aliyeva' }],
    }); // prettier-ignore
    expect((await teacher.ask('GET', '/groups')).json().teaching[0]).toMatchObject({
      studentsCount: 1,
    });
    expect((await student.ask('GET', '/groups/by-code/ZZZZZZ')).json().error).toBe('WRONG_CODE');
    expect((await teacher.ask('POST', '/groups/join', { code: group.code })).json().error).toBe(
      'OWN_GROUP',
    );
  });

  it('is seen and changed only by its teacher, and left at any time', async () => {
    const { teacher, student, join, group, enter, give, report } = await setup();
    const stranger = await join('stranger', 'Boshqa ustoz');
    await enter();
    const homework = await give({ kind: 'sound', ruleId: 1 });
    for (const person of [student, stranger]) {
      for (const [method, url, body] of [
        ['GET', `/groups/${group.id}`],
        ['GET', `/groups/${group.id}/report.xlsx`],
        ['GET', `/groups/${group.id}/homework/${homework.id}`],
        ['PATCH', `/groups/${group.id}`, { name: 'Boshqa' }],
        [
          'POST',
          `/groups/${group.id}/homework`,
          { task: { kind: 'sound', ruleId: 1 }, dueDate: TOMORROW },
        ],
        ['DELETE', `/groups/${group.id}/homework/${homework.id}`],
        ['DELETE', `/groups/${group.id}/students/${student.id}`],
        ['DELETE', `/groups/${group.id}`],
      ] as const) {
        expect((await person.ask(method, url, body)).statusCode, `${method} ${url}`).toBe(404);
      }
    }
    expect((await student.ask('DELETE', `/groups/${group.id}/membership`)).json()).toEqual({
      left: true,
    });
    expect((await report()).students).toEqual([]);
    expect((await student.ask('GET', '/homework')).json().homework).toEqual([]);

    const renewed = (await teacher.ask('PATCH', `/groups/${group.id}`, { newCode: true })).json()
      .group;
    expect(renewed.code).not.toBe(group.code);
    expect((await enter()).statusCode).toBe(404);
    await teacher.ask('DELETE', `/groups/${group.id}`);
    expect((await teacher.ask('GET', '/groups')).json().teaching).toEqual([]);
  });

  it('cannot be guessed', async () => {
    const { student } = await setup();
    const codes: number[] = [];
    for (let i = 0; i < 21; i += 1) {
      codes.push((await student.ask('GET', `/groups/by-code/AAAA${i}`)).statusCode);
    }
    expect(codes.slice(0, 20).every((code) => code === 404)).toBe(true);
    expect(codes[20]).toBe(429);
  });
});

describe('Homework', () => {
  it('spoken: is marked at once, and the best answer counts', async () => {
    const marks = { grammar: 6 };
    const { student, teacher, group, enter, give, mine, report, store, said } = await setup({
      marks: () => marks,
    });
    await enter();
    const homework = await give(
      { kind: 'speak', question: 'What did you do last weekend?' },
      { note: 'Kamida 1 daqiqa' },
    );
    expect((await mine())[0]).toMatchObject({
      title: 'What did you do last weekend?', note: 'Kamida 1 daqiqa', groupName: 'B2 kechki',
      isLate: false, result: null,
    }); // prettier-ignore

    const first = (await student.answer(homework.id)).json();
    expect(first).toMatchObject({
      score: 73, // 70 for the language, a quarter from the 80% clear voice
      detail: {
        transcript: ANSWER,
        clarityPct: 80,
        comment: 'Fikr aniq.',
        mistakes: [{ said: 'I go to' }],
      },
      result: { score: 73, attempts: 1 },
    });
    expect(first.quota.voiceSecUsed).toBe(20);
    expect((await store.listMistakes(student.id))[0]).toMatchObject({ source: 'homework' });
    marks.grammar = 2;
    expect((await student.answer(homework.id)).json()).toMatchObject({
      score: 63,
      result: { score: 73, attempts: 2 },
    });
    marks.grammar = 10;
    expect((await student.answer(homework.id)).json().result).toMatchObject({
      score: 83,
      attempts: 3,
    });

    said.text = 'Too short';
    expect((await student.answer(homework.id)).json().error).toBe('ANSWER_TOO_SHORT');
    said.text = ANSWER;
    await student.answer(homework.id);
    await student.answer(homework.id);
    expect((await student.answer(homework.id)).json().error).toBe('NO_ATTEMPTS_LEFT');

    const { students, homework: given } = await report();
    expect(students[0]).toMatchObject({
      average: 83,
      weakRuleId: 3,
      clarityPct: 80,
      weekMinutes: 2,
    });
    expect(given[0].doneCount).toBe(1);
    const { answers } = (
      await teacher.ask('GET', `/groups/${group.id}/homework/${homework.id}`)
    ).json();
    expect(answers[0]).toMatchObject({ score: 83, detail: { transcript: ANSWER } });
  });

  it('scenes, sounds and exams: count by themselves when they are done in the app', async () => {
    const { student, enter, give, mine } = await setup();
    await enter();
    const scene = { kind: 'scene', slug: 'visa-us-f1-student' };
    const play = () =>
      student.ask('POST', '/chat/turn', {
        scenarioSlug: scene.slug,
        userUtterance: 'I want to study physics there',
      });
    expect((await play()).statusCode).toBe(403); // a Pro scene
    await give(scene);
    await give({ kind: 'sound', ruleId: 10 });
    expect((await play()).statusCode).toBe(200); // but not when the teacher gives it
    await student.ask('POST', '/sounds/10/steps', { step: 'listen', score: 100 });
    await student.ask('POST', '/sounds/10/steps', { step: 'tell', score: 90 });
    const scores = Object.fromEntries(
      (await mine()).map((it: any) => [it.task.kind, it.result?.score ?? null]),
    );
    expect(scores).toEqual({ scene: 67, sound: 40 });
  });

  it('can be handed in late once, and is closed after that', async () => {
    const { store, student, group, enter, mine, report } = await setup();
    await enter();
    const late = await store.createHomework({
      groupId: group.id,
      task: { kind: 'speak', question: 'What did you do last weekend?' },
      note: '',
      dueDate: shiftDateKeyDays(TODAY, -2),
    });
    expect((await mine())[0]).toMatchObject({ isLate: true, result: null });
    expect((await student.answer(late.id)).statusCode).toBe(200);
    expect((await report()).students[0].results[late.id]).toMatchObject({
      score: 73,
      isLate: true,
    });
    expect((await student.answer(late.id)).json().error).toBe('HOMEWORK_CLOSED');

    const sound = { kind: 'sound', ruleId: 10 } as const;
    const past = { groupId: group.id, task: sound, note: '', dueDate: shiftDateKeyDays(TODAY, -1) };
    const { id } = await store.createHomework(past);
    const step = (name: string) =>
      student.ask('POST', '/sounds/10/steps', { step: name, score: 100 });
    await step('listen');
    await step('tell');
    const [result] = await store.listHomeworkResults([id], student.id);
    expect(result).toMatchObject({ score: 20, attempts: 1 }); // the second step came too late
  });

  it('words: go to the students and are counted from their own practice', async () => {
    const { student, enter, give, mine, report, store } = await setup();
    await enter();
    const homework = await give({ kind: 'words', words: ['reliable', 'commute', 'Reliable'] });
    expect(homework.title).toBe('Reliable, commute');
    expect(homework.task.words[1]).toMatchObject({ word: 'commute', meaning: 'qatnamoq' });
    expect((await mine())[0].result).toBeNull();
    const words = await store.listVocabWords(student.id);
    expect(words.map((word) => [word.word, word.meaningLocalized, word.source])).toEqual(
      expect.arrayContaining([
        ['reliable', 'ishonchli', 'own'],
        ['commute', 'qatnamoq', 'own'],
      ]),
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    await student.ask('POST', `/vocab/words/${words[0].id}/review`, { grade: 'good' });
    expect((await mine())[0].result).toMatchObject({ score: 50 });
    expect((await report()).students[0].results[homework.id].score).toBe(50);
  });

  it('words: are not given when one could not be explained, and cost nothing then', async () => {
    const { teacher, group, store } = await setup();
    const res = await teacher.ask('POST', `/groups/${group.id}/homework`, {
      task: { kind: 'words', words: ['reliable', 'commute', 'thorough'] },
      dueDate: TOMORROW,
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(500);
    expect(await store.listHomework([group.id])).toEqual([]);
    expect((await store.getDailyQuota(teacher.id, TODAY))?.vocabAiUsed ?? 0).toBe(0);
  });

  it('must be possible: a real day, a scene with goals, a real question', async () => {
    const { teacher, group, student } = await setup();
    const give = async (task: object, dueDate = TOMORROW) =>
      (await teacher.ask('POST', `/groups/${group.id}/homework`, { task, dueDate })).statusCode;
    expect(await give({ kind: 'sound', ruleId: 13 })).toBe(400);
    expect(await give({ kind: 'scene', slug: 'ielts-part1-hometown' })).toBe(400);
    expect(await give({ kind: 'speak', question: 'Why?' })).toBe(400);
    expect(await give({ kind: 'sound', ruleId: 1 }, shiftDateKeyDays(TODAY, -1))).toBe(400);
    expect(await give({ kind: 'sound', ruleId: 1 }, TODAY)).toBe(200);
    expect((await student.answer('nope')).statusCode).toBe(404);
  });

  it('that was missed counts as nothing in the average', async () => {
    const { enter, give, store, group, student, report } = await setup();
    await enter();
    const done = await give({ kind: 'sound', ruleId: 1 });
    await store.createHomework({
      groupId: group.id,
      task: { kind: 'sound', ruleId: 2 },
      note: '',
      dueDate: shiftDateKeyDays(TODAY, -1),
    });
    await give({ kind: 'sound', ruleId: 3 }); // still has time
    await store.saveHomeworkResult({
      homeworkId: done.id,
      userId: student.id,
      score: 80,
      detail: null,
    });
    expect((await report()).students[0].average).toBe(40);
  });
});

describe('The report', () => {
  it('is an Excel file with everything the teacher sees', async () => {
    const { teacher, student, group, enter, give } = await setup();
    await enter();
    const homework = await give({ kind: 'speak', question: 'What did you do last weekend?' });
    await student.answer(homework.id);
    const res = await teacher.ask('GET', `/groups/${group.id}/report.xlsx`);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(decodeURIComponent(String(res.headers['content-disposition']))).toContain(
      `B2 kechki ${TODAY}.xlsx`,
    );
    const files = unzip(res.rawPayload);
    expect(files.get('xl/worksheets/sheet1.xml')).toContain('Aziz =SUM(1)');
    expect(files.get('xl/worksheets/sheet3.xml')).toContain(ANSWER);
    if (process.env.KEEP_REPORT) writeFileSync(process.env.KEEP_REPORT, res.rawPayload);
  });
});

describe('An invitation in Telegram', () => {
  it('asks first, and then joins', async () => {
    const { app, sent, group, report, give, store, telegramApi } = await setup();
    const from = { id: 501, first_name: 'Madina', language_code: 'uz' };
    const start = (code: string, id: number) =>
      app.tiloraBot.handle({
        update_id: id,
        message: {
          message_id: 1,
          chat: { id: 501, type: 'private' },
          from,
          text: `/start join_${code}`,
        },
      });
    await start(group.code, 1);
    const [asked] = sent;
    expect(asked.payload.text).toContain('Nodira Aliyeva');
    expect(asked.payload.text).toContain('Suhbatlaringizni ko‘rmaydi');
    expect((await report()).students).toEqual([]);
    const button = asked.payload.reply_markup.inline_keyboard[0][0];
    expect(Buffer.byteLength(button.callback_data)).toBeLessThanOrEqual(64);
    await app.tiloraBot.handle({
      update_id: 2,
      callback_query: {
        id: 'c1',
        from,
        message: { chat: { id: 501 }, message_id: 2 },
        data: button.callback_data,
      },
    });
    expect(sent.at(-1)?.payload.text).toContain('B2 kechki');
    expect((await report()).students).toMatchObject([{ name: 'Madina' }]);
    await start('ZZZZZZ', 3);
    expect(sent.at(-1)?.payload.text).toContain('endi ishlamaydi');

    // Who asked for a reminder is told about the homework, too
    await give({ kind: 'sound', ruleId: 1 });
    await give({ kind: 'words', words: ['reliable', 'commute'] });
    const user = await store.upsertTelegramUser({ telegramId: 501n, displayName: 'Madina' });
    await store.updateUserProfile(user.id, { reminderHour: 8 });
    const morning = new Date(`${TODAY}T08:10:00+05:00`);
    await sendDueReminders({ store, api: telegramApi, now: morning });
    expect(sent.at(-1)?.payload.text).toContain('2 ta uy vazifasi');
  });
});

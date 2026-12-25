import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isSilentWav } from '../src/audio/ramTranscoder.js';
import { env } from '../src/config/env.js';
import {
  getRuleById,
  pickTestSentences,
  POC_DIAGNOSTIC_SENTENCES,
  type AccentTarget,
  type UiLang,
} from '../src/domain/phonetics.js';
import { addSoundScore, ruleOfSound, soundSymbol } from '../src/domain/sounds.js';
import {
  analyzeAccent,
  type AccentAnalysisResult,
} from '../src/integrations/accentAnalyzer.js';
import {
  AzureF0QuotaTracker,
  azureQuotaTracker,
  readAzurePronunciation,
  whenAzureIsFree,
} from '../src/integrations/azureF0.js';
import { audioProviderCooldown, llmProviderCooldown } from '../src/integrations/providerCooldown.js';
import { buildApp } from '../src/server.js';
import { getTashkentDateKey, QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

/** A 16 kHz clip with a tone, or silence with `loudness` 0. */
function wav(seconds = 2, loudness = 8_000): Buffer {
  const samples = seconds * 16_000;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.write('WAVEfmt ', 8, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16_000, 24);
  buf.writeUInt32LE(32_000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i += 1) {
    buf.writeInt16LE(Math.round(Math.sin(i / 12) * loudness), 44 + i * 2);
  }
  return buf;
}

type Sound = [code: string, score: number, heard?: string];

/** An answer in the shape Microsoft documents for the REST API: scores sit on the item itself. */
const azureAnswer = (score: number, words: Array<[string, number, Sound[]?]>) => ({
  RecognitionStatus: 'Success',
  Duration: 30_000_000,
  DisplayText: words.map(([word]) => word).join(' '),
  NBest: [
    {
      Confidence: 0.9,
      AccuracyScore: score,
      FluencyScore: score,
      CompletenessScore: 100,
      PronScore: score,
      Words: words.map(([Word, AccuracyScore, sounds = []]) => ({
        Word,
        AccuracyScore,
        ErrorType: 'None',
        Phonemes: sounds.map(([Phoneme, soundScore, heard = Phoneme]) => ({
          Phoneme,
          AccuracyScore: soundScore,
          NBestPhonemes: [
            { Phoneme: heard, Score: 100 },
            { Phoneme: 'ax', Score: 12 },
          ],
        })),
      })),
    },
  ],
});

const KEYS = [
  'AZURE_SPEECH_KEY',
  'AZURE_SPEECH_REGION',
  'GEMINI_API_KEY',
  'GEMINI_API_KEY_DEV',
  'GROQ_API_KEY',
] as const;
let savedEnv: Record<string, string>;
let requests: Array<{ url: string; init: RequestInit }>;
let azure: unknown;
let coach: () => Response;

beforeEach(() => {
  savedEnv = Object.fromEntries(KEYS.map((k) => [k, env[k]]));
  for (const k of KEYS) env[k] = '';
  env.AZURE_SPEECH_KEY = 'test';
  env.AZURE_SPEECH_REGION = 'test';
  audioProviderCooldown.clear();
  llmProviderCooldown.clear();
  requests = [];
  coach = () => new Response('busy', { status: 503 });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return url.includes('stt.speech.microsoft.com') ? Response.json(azure) : coach();
  });
});

afterEach(() => {
  Object.assign(env, savedEnv);
  audioProviderCooldown.clear();
  llmProviderCooldown.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const analyze = (
  over: { audio?: Buffer; targetAccent?: AccentTarget; uiLang?: UiLang } = {},
): Promise<AccentAnalysisResult> =>
  analyzeAccent({
    audioBuffer: over.audio ?? wav(),
    mimeType: 'audio/wav',
    expectedTextOrPrompt: 'I think so.',
    targetAccent: over.targetAccent ?? 'US',
    uiLang: over.uiLang ?? 'uz_latn',
  });

async function signUp() {
  const store = new InMemoryTiloraStore();
  const app = await buildApp({ store, quotaGuard: new QuotaGuard(store, null) });
  const { token, user } = (
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'reader', displayName: 'Reader', password: 'test-password' },
    })
  ).json();
  const takeTest = (payload: object = { expectedText: 'I think so.' }) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/accent/analyze',
      headers: { authorization: `Bearer ${token}` },
      payload: { audioBase64: wav().toString('base64'), ...payload },
    });
  return { app, token, store, user, takeTest };
}

describe('Accent test measured by Azure', () => {
  it.each([
    { pct: 95, words: [100, 96], level: 'C1' },
    { pct: 41, words: [30, 45], level: 'A2' },
  ])('shows $pct when Azure measured $pct', async ({ pct, words, level }) => {
    azure = azureAnswer(pct, [
      ['good', words[0]],
      ['morning', words[1]],
    ]);
    const res = await analyze();
    expect(res).toMatchObject({
      intelligibility_pct: pct,
      estimated_cefr: level,
      accentProvider: 'azure-f0',
    });
    expect(res.words.map((w) => w.score)).toEqual(words);
  });

  it('names the sound that was replaced and explains it in the learner language', async () => {
    azure = azureAnswer(58, [
      ['I', 96, [['ay', 96]]],
      ['think', 44, [['th', 15, 's'], ['ih', 71], ['ng', 93], ['k', 90]]],
      ['bad', 52, [['b', 95], ['ae', 38, 'eh'], ['d', 45, 't']]],
      ['load', 63, [['l', 40, 'w'], ['ow', 88], ['d', 55, 't']]],
      ['water', 91, [['w', 40, 'v'], ['ao', 97], ['t', 98], ['ax r', 95]]],
    ]);
    const res = await analyze({ uiLang: 'ru' });

    expect(res.words.map((w) => [w.word, w.uz_rule_id, w.sound])).toEqual([
      ['I', null, undefined],
      ['think', 1, { expected: 'θ', heard: 's' }],
      ['bad', 9, { expected: 'æ', heard: 'e' }], // the worst of its two slips
      ['load', 7, { expected: 'd', heard: 't' }], // a sound with advice before a worse one without
      ['water', 3, { expected: 'w', heard: 'v' }], // an obvious miss inside a clear word
    ]);
    expect(res.words[1].tip_localized).toBe(getRuleById(1)?.tip.ru);
    expect(res.summary_localized).toBe('Звуки, над которыми стоит поработать: /θ/, /æ/, /w/.');
    expect(requests).toHaveLength(1); // everything follows from the measurement
  });

  it('reports sounds said well too, so that a learner can get better at them', async () => {
    azure = azureAnswer(90, [['think', 92, [['th', 94], ['ih', 88], ['ng', 95], ['k', 90]]]]);
    const res = await analyze();
    expect(res.summary_localized).toBe('Barcha so‘zlar aniq chiqdi.');
    expect(res.sounds).toEqual([
      { ruleId: 1, score: 94 },
      { ruleId: 10, score: 88 },
      { ruleId: 8, score: 95 },
    ]);
  });

  it('saves one result per sound, however many times it was in the sentence', async () => {
    azure = azureAnswer(80, [
      ['think', 92, [['th', 94]]],
      ['three', 70, [['th', 50, 's'], ['r', 88]]],
    ]);
    const { store, user, takeTest } = await signUp();
    const res = await takeTest();
    expect(res.json().result.words[1].sound).toEqual({ expected: 'θ', heard: 's' });
    expect(await store.listPhonemeStats(user.id)).toEqual([
      { ruleId: 1, attempts: 1, avgScore: 72, lastScore: 72 },
      { ruleId: 6, attempts: 1, avgScore: 88, lastScore: 88 },
    ]);
  });

  it('marks a word that was not said, and ignores one that is not in the sentence', async () => {
    const answer = azureAnswer(70, [
      ['I', 95],
      ['uh', 20],
      ['think', 90],
      ['so', 0],
    ]);
    Object.assign(answer.NBest[0].Words[1], { ErrorType: 'Insertion' });
    Object.assign(answer.NBest[0].Words[3], { ErrorType: 'Omission', AccuracyScore: undefined });
    azure = answer;
    const res = await analyze({ uiLang: 'en' });
    expect(res.words.map((w) => [w.word, w.score, w.tip_localized])).toEqual([
      ['I', 95, ''],
      ['think', 90, ''],
      ['so', 0, 'This word was not heard.'],
    ]);
  });

  it('asks for the sound said instead only where Azure can tell it', async () => {
    azure = azureAnswer(90, [['so', 90]]);
    await analyze({ targetAccent: 'US' });
    await analyze({ targetAccent: 'UK' });
    const settings = requests.map(({ url, init }) => ({
      locale: new URL(url).searchParams.get('language'),
      ...(JSON.parse(
        Buffer.from(
          (init.headers as Record<string, string>)['Pronunciation-Assessment'],
          'base64',
        ).toString('utf8'),
      ) as Record<string, unknown>),
    }));
    expect(settings[0]).toMatchObject({
      locale: 'en-US',
      ReferenceText: 'I think so.',
      GradingSystem: 'HundredMark',
      Granularity: 'Phoneme',
      NBestPhonemeCount: 5,
    });
    expect(settings[1]).toMatchObject({ locale: 'en-GB' });
    expect(settings[1]).not.toHaveProperty('NBestPhonemeCount');
  });

  it('lets AI explain British words, whose sounds Azure does not name', async () => {
    env.GROQ_API_KEY = 'test';
    azure = azureAnswer(60, [
      ['I', 95],
      ['think', 40, [['', 30], ['', 60]]],
    ]);
    const advice = {
      summary: 'th ustida ishlang.',
      word_fixes: [
        { word: 'think', uz_rule_id: 1, tip_localized: 'Til tishlar orasida.' },
        { word: 'I', uz_rule_id: 12, tip_localized: 'Keraksiz.' },
      ],
    };
    coach = () => Response.json({ choices: [{ message: { content: JSON.stringify(advice) } }] });
    const res = await analyze({ targetAccent: 'UK' });
    expect(res.summary_localized).toBe('th ustida ishlang.');
    expect(res.words).toMatchObject([
      { word: 'I', uz_rule_id: null, tip_localized: '' },
      { word: 'think', score: 40, uz_rule_id: 1, tip_localized: 'Til tishlar orasida.' },
    ]);
    expect(res.sounds).toEqual([]); // the AI's guess about the sound is advice, not a measurement
  });

  it('keeps the measured scores when the AI cannot explain them', async () => {
    env.GROQ_API_KEY = 'test';
    azure = azureAnswer(60, [['think', 40]]);
    const res = await analyze({ targetAccent: 'UK' });
    expect(res).toMatchObject({ intelligibility_pct: 60, summary_localized: '' });
    expect(res.words[0]).toMatchObject({ word: 'think', score: 40, color: 'red' });
  });
});

describe('No score is better than an invented one', () => {
  const unavailable = { statusCode: 503, publicCode: 'PRONUNCIATION_UNAVAILABLE' };

  it.each([
    ['an answer without scores', { RecognitionStatus: 'Success', NBest: [{ Words: [] }] }],
    ['no recognised words', { RecognitionStatus: 'NoMatch' }],
    ['an empty answer', {}],
  ])('gives none for %s', async (_name, answer) => {
    azure = answer;
    await expect(analyze()).rejects.toMatchObject(unavailable);
  });

  it.each(['InitialSilenceTimeout', 'BabbleTimeout'])('says that nobody spoke: %s', async (status) => {
    azure = { RecognitionStatus: status };
    await expect(analyze()).rejects.toMatchObject({ statusCode: 422 });
  });

  it('does not send a silent clip anywhere, and takes no test for it', async () => {
    const { store, user, takeTest } = await signUp();
    const res = await takeTest({
      audioBase64: wav(3, 40).toString('base64'),
      expectedText: 'I think so.',
    });
    expect(res.statusCode).toBe(422);
    expect(requests).toEqual([]);
    const usage = await store.getDailyQuota(user.id, getTashkentDateKey());
    expect([usage.accentTestsUsed, usage.refundsUsed]).toEqual([0, 0]);
  });

  it('tells silence from a quiet voice', () => {
    expect(isSilentWav(wav(1, 0))).toBe(true);
    expect(isSilentWav(wav(1, 1_000))).toBe(false);
    expect(isSilentWav(Buffer.concat([wav(1, 0), wav(1).subarray(44)]))).toBe(false); // starts late
    expect(isSilentWav(Buffer.from('not a wav file'))).toBe(false);
  });

  it('does not ask Azure about a clip longer than it can score', async () => {
    await expect(analyze({ audio: wav(31) })).rejects.toMatchObject(unavailable);
    expect(requests).toEqual([]);
  });

  it('tells the learner, returns the daily test and leaves the statistics alone', async () => {
    env.AZURE_SPEECH_KEY = '';
    const { store, user, takeTest } = await signUp();
    const res = await takeTest();
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe('PRONUNCIATION_UNAVAILABLE');
    expect((await store.getDailyQuota(user.id, getTashkentDateKey())).accentTestsUsed).toBe(0);
    expect(await store.listPhonemeStats(user.id)).toEqual([]);
  });
});

describe('Reading Azure answers', () => {
  it('accepts the shape of its SDK as well', () => {
    const measured = readAzurePronunciation({
      RecognitionStatus: 0,
      NBest: [
        {
          PronunciationAssessment: { PronScore: 71.6 },
          Words: [
            {
              Word: 'this',
              PronunciationAssessment: { AccuracyScore: 55, ErrorType: 'Mispronunciation' },
              Phonemes: [
                {
                  Phoneme: 'dh',
                  PronunciationAssessment: {
                    AccuracyScore: 20,
                    NBestPhonemes: [{ Phoneme: 'z', Score: 100 }],
                  },
                },
              ],
            },
          ],
        },
      ],
    });
    expect(measured).toEqual({
      score: 72,
      words: [
        {
          word: 'this',
          score: 55,
          skipped: false,
          sounds: [{ sound: 'ð', score: 20, heard: 'z', ruleId: 2 }],
        },
      ],
    });
  });

  it('starts a new monthly quota with a new month', () => {
    const tracker = new AzureF0QuotaTracker(18_000, 0.85);
    tracker.recordUsage(17_000);
    expect(tracker.isNearMonthlyLimit()).toBe(true);
    const nextMonth = new Date();
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1, 1);
    expect(tracker.getUsedSeconds(nextMonth)).toBe(0);
  });

  it('counts the seconds of a clip once', async () => {
    const before = azureQuotaTracker.getUsedSeconds();
    azure = azureAnswer(90, [['so', 90]]);
    await analyze();
    expect(azureQuotaTracker.getUsedSeconds() - before).toBe(3);
  });
});

describe('Sounds of the 12 rules', () => {
  it.each([
    ['θ', 's', false, 1],
    ['ð', 'z', false, 2],
    ['w', 'v', false, 3],
    ['v', 'w', false, 3],
    ['h', null, false, 4],
    ['f', 'p', false, 5],
    ['p', 'f', false, 5],
    ['r', null, false, 6],
    ['d', 't', true, 7],
    ['v', 'f', true, 7],
    ['ŋ', 'n', true, 8],
    ['æ', 'e', false, 9],
    ['e', 'æ', false, 9],
    ['ɪ', 'i:', false, 10],
    ['i:', 'ɪ', true, 10],
    ['ə', 'ɑ:', false, 12],
    ['d', 't', false, null],
    ['p', null, false, null],
    ['ʃ', 's', false, null],
  ])('%s heard as %s (last: %s) belongs to rule %s', (sound, heard, isLast, ruleId) => {
    expect(ruleOfSound(sound, heard, isLast)).toBe(ruleId);
  });

  it('writes sounds the way the rules do', () => {
    expect(['th', 'dh', 'ng', 'ae', 'iy', 'b', 'ax r'].map(soundSymbol)).toEqual([
      'θ',
      'ð',
      'ŋ',
      'æ',
      'i:',
      'b',
      'ər',
    ]);
  });

  it('averages recent results, so practice shows after old mistakes', () => {
    const say = (stat: { attempts: number; avgScore: number } | null, times: number, score: number) =>
      Array.from({ length: times }).reduce<typeof stat>((s) => addSoundScore(s, score), stat);
    expect(say(say(null, 1, 60), 1, 80)).toMatchObject({ attempts: 2, avgScore: 70 });
    const struggled = say(null, 40, 40);
    expect(struggled?.avgScore).toBeCloseTo(40);
    expect(say(struggled, 10, 95)?.avgScore).toBeGreaterThan(75);
  });
});

describe('Sentences of the daily test', () => {
  it('come from the API and suit the learner', async () => {
    const { app, token, store, user } = await signUp();
    await store.upsertPhonemeStat(user.id, 9, 40);
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/phonetics/rules',
      headers: { authorization: `Bearer ${token}` },
    });
    const { diagnosticSentences } = res.json();
    expect(diagnosticSentences).toHaveLength(3);
    expect(diagnosticSentences[0].targetRules).toContain(9);
  });

  const ids = (dateKey: string, stats: Parameters<typeof pickTestSentences>[0] = []) =>
    pickTestSentences(stats, dateKey).map((s) => s.id);
  const days = ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];

  it('uses all of them before repeating any', () => {
    expect(new Set(days.flatMap((day) => ids(day))).size).toBe(POC_DIAGNOSTIC_SENTENCES.length);
    expect(ids('2026-12-29')).toEqual(ids('2026-12-29'));
  });

  it('starts with the weakest sound, in a different sentence the next day', () => {
    const stats = [
      { ruleId: 9, attempts: 4, avgScore: 55 },
      { ruleId: 1, attempts: 2, avgScore: 70 },
      { ruleId: 6, attempts: 0, avgScore: 0 }, // never tried
    ];
    const first = days.map((day) => pickTestSentences(stats, day)[0]);
    expect(first.every((s) => s.targetRules.includes(9))).toBe(true);
    expect(first[0].id).not.toBe(first[1].id);
    for (const day of days) expect(new Set(ids(day, stats)).size).toBe(3);
  });

  it('needs no special sentence when every sound is fine', () => {
    const fine = [{ ruleId: 9, attempts: 4, avgScore: 91 }];
    expect(ids('2026-12-30', fine)).toEqual(ids('2026-12-30'));
  });
});

describe('The free tier of Azure', () => {
  it('is asked one clip at a time, and not by a long queue', async () => {
    let atOnce = 0;
    let most = 0;
    const done: number[] = [];
    const ask = (n: number) =>
      whenAzureIsFree(async () => {
        atOnce += 1;
        most = Math.max(most, atOnce);
        await new Promise((resolve) => setTimeout(resolve, 5));
        atOnce -= 1;
        if (n === 2) throw new Error('refused');
        done.push(n);
      });
    const answers = await Promise.allSettled([1, 2, 3, 4, 5, 6, 7].map(ask));
    expect(most).toBe(1);
    expect(done).toEqual([1, 3, 4, 5, 6]); // a refusal does not hold up the others
    expect(answers[6]).toMatchObject({ status: 'rejected', reason: { status: 429 } });
    await ask(8);
    expect(done.at(-1)).toBe(8);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_AUDIO_TURN_SEC, measureAudioSeconds } from '../src/audio/ramTranscoder.js';
import { estimateSpeechSecFromText } from '../src/domain/learnerText.js';
import { triggerBackgroundMemoryAnalysis } from '../src/integrations/learnerMemoryAi.js';
import { buildApp, type ServerDeps } from '../src/server.js';
import { getTashkentDateKey, QuotaGuard, type FreeDailyLimits } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

/** Like a real database: reading and writing take time, so parallel requests interleave. */
class SlowStore extends InMemoryTiloraStore {
  override async getDailyQuota(userId: string, dateKey: string) {
    const usage = await super.getDailyQuota(userId, dateKey);
    await new Promise((r) => setTimeout(r, 5));
    return usage;
  }
}

function pcmWav(seconds: number, claimedDataBytes?: number): Buffer {
  const dataBytes = seconds * 32_000;
  const buf = Buffer.alloc(44 + dataBytes);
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
  buf.writeUInt32LE(claimedDataBytes ?? dataBytes, 40);
  return buf;
}

const accentResult = {
  intelligibility_pct: 74,
  accent_influence: "O'rta",
  estimated_cefr: 'B1' as const,
  words: [],
  sounds: [],
  summary_localized: 'ok',
  accentProvider: 'test',
  sessionUuid: 'test',
  latencyMs: 1,
};

async function setup(
  limits: Partial<FreeDailyLimits> = {},
  overrides: Partial<ServerDeps> = {},
  store: InMemoryTiloraStore = new InMemoryTiloraStore(),
) {
  const llm = vi.fn(async () => ({
    provider: 'groq-llama-3.3' as const,
    data: '{"reply":"Sure?","estimated_cefr":"B1"}',
    sessionUuid: 'test',
    latencyMs: 1,
    attempts: [],
  }));
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, {
      freeAccentTests: 1,
      freeVoiceSec: 180,
      freeTextTurns: 3,
      freeTtsRequests: 3,
      freeVocabAi: 3,
      freeMemoryAnalyses: 2,
      ...limits,
    }),
    analyzeAccentFn: async () => accentResult,
    transcribeFn: async () => ({
      provider: 'groq-whisper',
      transcript: 'I would like to talk about the rate',
      latencyMs: 1,
      sessionUuid: 'test',
    }),
    synthesizeFn: async () => ({
      provider: 'kokoro-82m',
      audioBuffer: Buffer.from('x'),
      mimeType: 'audio/wav',
      latencyMs: 1,
    }),
    generateLlmFn: llm,
    analyzeMemoryFn: async () => null,
    ...overrides,
  });
  const { token, user } = (
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'learner', displayName: 'Learner', password: 'test-password' },
    })
  ).json();
  const headers = { authorization: `Bearer ${token}` };
  const post = (url: string, payload: object = {}) =>
    app.inject({ method: 'POST', url: `/api/v1${url}`, headers, payload });
  const postAudio = (url: string, audio: Buffer, fields: Record<string, string>) => {
    const boundary = 'tilora-test';
    const parts = Object.entries(fields).map(
      ([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
    );
    return app.inject({
      method: 'POST',
      url: `/api/v1${url}`,
      headers: { ...headers, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([
        Buffer.from(
          `${parts.join('')}--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n`,
        ),
        audio,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
  };
  const usage = () => store.getDailyQuota(user.id, getTashkentDateKey());
  return { app, store, user, llm, post, postAudio, usage };
}

const accentPayload = { audioBase64: 'A'.repeat(64), expectedText: 'I think so.' };
const statuses = (responses: Array<{ statusCode: number }>) => responses.map((r) => r.statusCode);
const repeat = async <T>(times: number, run: () => Promise<T>): Promise<T[]> => {
  const out: T[] = [];
  for (let i = 0; i < times; i += 1) out.push(await run());
  return out;
};

describe('Free limits cannot be bypassed', () => {
  it('lets only one of many parallel requests use the last accent test', async () => {
    const { post, usage } = await setup({}, {}, new SlowStore());
    const responses = await Promise.all(
      Array.from({ length: 25 }, () => post('/accent/analyze', accentPayload)),
    );
    expect(statuses(responses).filter((s) => s === 200)).toHaveLength(1);
    expect(statuses(responses).filter((s) => s === 429)).toHaveLength(24);
    expect((await usage()).accentTestsUsed).toBe(1);
  });

  it('charges the real length of the audio, not the seconds the client claims', async () => {
    const { postAudio, usage } = await setup();
    const res = await postAudio('/chat/voice-turn', pcmWav(90), {
      scenarioSlug: 'dispatch-rate-negotiation',
      activeSpeechSec: '1',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().quota.voiceSecRemaining).toBe(90);
    expect((await usage()).voiceSecUsed).toBe(90);
  });

  it('charges typed roleplay turns that claim zero seconds, so the day limit is reached', async () => {
    const { post, llm } = await setup({ freeVoiceSec: 30 });
    const responses = await repeat(20, () =>
      post('/chat/turn', {
        scenarioSlug: 'dispatch-rate-negotiation',
        userUtterance: 'hi',
        activeSpeechSec: 0,
      }),
    );
    expect(statuses(responses).filter((s) => s === 200)).toHaveLength(10);
    expect(llm).toHaveBeenCalledTimes(10);
  });

  it('limits typed coach turns, speech synthesis, vocabulary AI and memory analysis', async () => {
    const { post, usage } = await setup({}, {
      runDualVoiceCoachFn: async () => {
        throw new Error('provider down');
      },
    });
    expect(statuses(await repeat(4, () => post('/tts/speak', { text: 'hello' })))).toEqual([
      200, 200, 200, 429,
    ]);
    expect((await post('/coach/speak-uz', { text: 'salom' })).statusCode).toBe(429);
    expect(
      statuses(await repeat(4, () => post('/vocab/daily/generate', { count: 1 }))),
    ).toEqual([200, 200, 200, 429]);
    expect(statuses(await repeat(3, () => post('/memory/analyze')))).toEqual([200, 200, 429]);

    // Five failed typed turns are refunded, later failures are charged until the limit stops them
    const turns = await repeat(9, () => post('/coach/live-voice-turn', { textInput: 'hello' }));
    expect(statuses(turns)).toEqual([500, 500, 500, 500, 500, 500, 500, 500, 429]);
    expect((await usage()).textTurnsUsed).toBe(3);
  });

  it('charges voice gateway turns in the API and reports an exhausted quota', async () => {
    const { app, user, usage } = await setup({ freeVoiceSec: 20 });
    const { env } = await import('../src/config/env.js');
    const turn = () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/internal/voice-turn',
        headers: { 'x-internal-gateway-secret': env.INTERNAL_GATEWAY_SECRET },
        payload: {
          userId: user.id,
          audioBase64: pcmWav(20).toString('base64'),
          activeSpeechSec: 1,
        },
      });
    expect((await turn()).statusCode).toBe(200);
    expect((await turn()).statusCode).toBe(429);
    expect((await usage()).voiceSecUsed).toBe(20);
  });
});

describe('Failures do not cost the learner their daily quota', () => {
  it('writes down what failed inside, but not every request that was wrong', async () => {
    const { app, post } = await setup({}, {
      analyzeAccentFn: async () => {
        throw new Error('provider down');
      },
    });
    const written = vi.spyOn(app.log, 'error');
    expect((await post('/accent/analyze', { expectedText: 'x' })).statusCode).toBe(400);
    expect(written).not.toHaveBeenCalled();
    expect((await post('/accent/analyze', accentPayload)).statusCode).toBe(500);
    expect(written).toHaveBeenCalledExactlyOnceWith(
      { err: expect.objectContaining({ message: 'provider down' }) },
      'request failed',
    );
  });

  it('gives the accent test back when analysis fails, and does not charge an empty upload', async () => {
    let fail = true;
    const { post } = await setup({}, {
      analyzeAccentFn: async () => {
        if (fail) throw new Error('provider down');
        return accentResult;
      },
    });
    expect((await post('/accent/analyze', accentPayload)).statusCode).toBe(500);
    expect(
      (await post('/accent/analyze', { audioBase64: '=========='.repeat(2), expectedText: 'x' }))
        .statusCode,
    ).toBe(400);
    fail = false;
    expect((await post('/accent/analyze', accentPayload)).statusCode).toBe(200);
    expect((await post('/accent/analyze', accentPayload)).statusCode).toBe(429);
  });

  it('answers silent audio with 422 instead of inventing a reply, and refunds it', async () => {
    const { postAudio, llm, usage, store, user } = await setup({}, {
      transcribeFn: async () => ({
        provider: 'groq-whisper',
        transcript: ' ',
        latencyMs: 1,
        sessionUuid: 'test',
      }),
    });
    const res = await postAudio('/chat/voice-turn', pcmWav(5), {
      scenarioSlug: 'dispatch-rate-negotiation',
    });
    expect(res.statusCode).toBe(422);
    expect(llm).not.toHaveBeenCalled();
    expect((await usage()).voiceSecUsed).toBe(0);
    expect((await store.getUserById(user.id))?.totalXp).toBe(0);
  });
});

describe('measureAudioSeconds', () => {
  it('measures PCM WAV from its payload even when the header understates it', async () => {
    expect(await measureAudioSeconds(pcmWav(12), 'audio/wav', 1)).toBe(12);
    expect(await measureAudioSeconds(pcmWav(12, 100), 'audio/wav', 1)).toBe(12);
  });

  it('decodes compressed audio, and never goes below the client claim when it cannot', async () => {
    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(320_000)]);
    expect(await measureAudioSeconds(webm, 'audio/webm', 1, async () => 41.2)).toBe(42);
    const noFfmpeg = async () => Promise.reject(new Error('ENOENT'));
    expect(await measureAudioSeconds(webm, 'audio/webm', 1, noFfmpeg)).toBe(21);
    expect(await measureAudioSeconds(webm, 'audio/webm', 60, noFfmpeg)).toBe(60);
  });

  it('rejects clips over the per-request maximum before charging or calling AI', async () => {
    const { post, usage } = await setup({}, { measureAudioFn: async () => MAX_AUDIO_TURN_SEC + 1 });
    expect((await post('/accent/analyze', accentPayload)).statusCode).toBe(413);
    expect((await usage()).accentTestsUsed).toBe(0);
  });

  it('estimates typed messages by words, and by length when there are no spaces', () => {
    expect(estimateSpeechSecFromText('hi')).toBe(3);
    expect(estimateSpeechSecFromText('one two three four five six seven eight nine ten')).toBe(4);
    expect(estimateSpeechSecFromText('x'.repeat(2000))).toBe(100);
  });
});

describe('Background memory analysis', () => {
  beforeEach(() => vi.useRealTimers());

  it('runs once per interval however many turns ask for it', async () => {
    const store = new InMemoryTiloraStore();
    const user = await store.createLocalAccount({
      username: 'memory_user',
      displayName: 'M',
      password: 'test-password',
    });
    await store.upsertVocabWord({
      userId: user.id,
      assignedDate: '2026-12-25',
      word: 'reliable',
      meaningLocalized: 'ishonchli',
    });
    const generateFn = vi.fn(async () => ({
      provider: 'groq-llama-3.3' as const,
      data: '{}',
      sessionUuid: 'test',
      latencyMs: 1,
      attempts: [],
    }));
    for (let i = 0; i < 5; i += 1) {
      triggerBackgroundMemoryAnalysis(store, user.id, { generateFn });
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(generateFn).toHaveBeenCalledTimes(1);
  });
});

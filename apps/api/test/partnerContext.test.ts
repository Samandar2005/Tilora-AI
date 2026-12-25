import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { levelAbove, levelGuide } from '../src/domain/levelGuide.js';
import { recallTalk } from '../src/domain/talkMemory.js';
import { runDualVoiceCoachTurn } from '../src/integrations/liveVoiceCoach.js';
import { buildApp } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore, type ChatTurnRecord } from '../src/store/tiloraStore.js';

const KEYS = ['GEMINI_API_KEY', 'GEMINI_API_KEY_DEV'] as const;
let savedEnv: Record<string, string>;
beforeEach(() => {
  savedEnv = Object.fromEntries(KEYS.map((k) => [k, env[k]]));
  for (const k of KEYS) env[k] = ''; // nothing that can listen to a voice
});
afterEach(() => {
  Object.assign(env, savedEnv);
});

/** What a language model answers although it was not asked to: it always invents some scores. */
const answer = {
  heard_transcript: 'something else',
  intended_english: 'I went to work by bus.',
  better_native_variant: 'I took the bus to work.',
  spoken_feedback_localized: 'O‘tgan zamonda “went” ishlatiladi.',
  ai_partner_reply: 'How long does the ride take?',
  intelligibility_pct: 91,
  estimated_cefr: 'B1',
  pinpoint_fixes: [{ word: 'work', wrong_part: 'w', how_to_fix_uz: '...' }],
  words: [{ word: 'work', score: 35, color: 'red', uz_rule_id: 3, tip_localized: '...' }],
};

async function setup() {
  const store = new InMemoryTiloraStore();
  const prompts: string[] = [];
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeTextTurns: 100, freeVoiceSec: 1_000 }),
    analyzeMemoryFn: async () => null,
    generateLlmFn: async (prompt, _task, options) => {
      prompts.push(`${options?.systemInstruction ?? ''}\n${prompt}`);
      return {
        provider: 'groq-llama-3.3',
        data: JSON.stringify(answer),
        sessionUuid: 'test',
        latencyMs: 1,
        attempts: [],
      };
    },
  });
  const { token, user } = (
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'talker', displayName: 'Talker', password: 'test-password' },
    })
  ).json();
  const post = async (url: string, payload: object) => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1${url}`,
      headers: { authorization: `Bearer ${token}` },
      payload,
    });
    expect(res.statusCode).toBe(200);
    return res.json();
  };
  const say = (payload: object) => post('/coach/live-voice-turn', { skipTts: true, ...payload });
  return { store, user, post, say, prompts };
}

describe('A voice the AI could not listen to', () => {
  const heardByTranscriber = (over: Partial<Parameters<typeof runDualVoiceCoachTurn>[0]> = {}) => {
    const llmFallbackFn = vi.fn(async (_prompt: string) => ({
      provider: 'groq-llama-3.3' as const,
      data: JSON.stringify(answer),
      sessionUuid: 'test',
      latencyMs: 1,
      attempts: [],
    }));
    const run = runDualVoiceCoachTurn({
      audioBuffer: Buffer.from('voice'),
      targetAccent: 'US',
      uiLang: 'uz_latn',
      skipTts: true,
      transcribeFallbackFn: async () => ({
        provider: 'groq-whisper',
        transcript: 'I go to work by bus yesterday',
        latencyMs: 1,
        sessionUuid: 'test',
      }),
      llmFallbackFn,
      ...over,
    });
    return { run, llmFallbackFn };
  };

  it('gets an answer but no pronunciation score, however sure the model is', async () => {
    const { run } = heardByTranscriber();
    const { analysis } = await run;
    expect(analysis).toMatchObject({
      heard_transcript: 'I go to work by bus yesterday',
      ai_partner_reply: 'How long does the ride take?',
      intelligibility_pct: null,
      words: [],
      pinpoint_fixes: [],
      estimated_cefr: 'B1',
    });
  });

  it('is coached on language, not on sounds', async () => {
    const { run, llmFallbackFn } = heardByTranscriber({ repairTarget: 'I went to work' });
    await run;
    const prompt = llmFallbackFn.mock.calls[0][0];
    expect(prompt).toContain('NEVER mention pronunciation');
    expect(prompt).toContain('REPAIR CHECK');
    expect(prompt).not.toMatch(/think->sink|pinpoint_fixes|intelligibility_pct|uz_rule_id/);
  });

  it('changes neither sound statistics nor the average clarity, and is not kept for training', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'training-samples-')), 'samples');
    const savedDir = env.TRAINING_DATA_DIR;
    env.TRAINING_DATA_DIR = dir;
    vi.stubGlobal('fetch', async () => Response.json({ text: 'I go to work by bus yesterday' }));
    const savedKey = env.GROQ_API_KEY;
    env.GROQ_API_KEY = 'test';
    try {
      const { store, user, say } = await setup();
      const res = await say({
        audioBase64: Buffer.from('a voice recording').toString('base64'),
        optInDataset: true,
      });
      expect(res.analysis.intelligibility_pct).toBeNull();
      expect(res.userProgress).toMatchObject({ avgIntelligibility: 0, practicedToday: true });
      expect(res.userProgress.levelDelta).not.toBe(0); // the English itself can still be rated
      expect(await store.listPhonemeStats(user.id)).toEqual([]);
      const [thread] = await store.listChatThreads(user.id);
      expect(thread.turnsJson[0]).toMatchObject({ intelligibilityPct: null, words: [] });
      expect(thread.turnsJson[0].typed).toBeUndefined();
      expect(thread.avgIntelligibility).toBe(0);
      expect(existsSync(dir)).toBe(false);
    } finally {
      env.TRAINING_DATA_DIR = savedDir;
      env.GROQ_API_KEY = savedKey;
      vi.unstubAllGlobals();
      rmSync(join(dir, '..'), { recursive: true, force: true });
    }
  });
});

describe('Scores of a model that listened', () => {
  const listen = (analysis: object) =>
    runDualVoiceCoachTurn({
      audioBuffer: Buffer.from('voice'),
      targetAccent: 'US',
      uiLang: 'uz_latn',
      skipTts: true,
      analyzeAudioFn: async () => analysis as never,
    });

  it('are taken as they are, and missing ones stay missing', async () => {
    const complete = await listen({
      ...answer,
      intelligibility_pct: '82%',
      words: [
        { word: 'I', score: 97, uz_rule_id: 0 },
        { word: 'think', score: 91, uz_rule_id: 1 },
        { word: 'work', score: '35', uz_rule_id: 3 },
        { word: 'today' },
      ],
    });
    expect(complete.analysis.intelligibility_pct).toBe(82);
    expect(complete.analysis.words).toMatchObject([
      { word: 'I', score: 97, uz_rule_id: null },
      { word: 'think', score: 91, uz_rule_id: 1, color: 'green', tip_localized: '' },
      { word: 'work', score: 35, uz_rule_id: 3, color: 'red' },
    ]);
    expect(complete.analysis.words[2].tip_localized).not.toBe('');

    const empty = await listen({ intended_english: 'I work.', ai_partner_reply: 'Where?' });
    expect(empty.analysis).toMatchObject({
      intelligibility_pct: null,
      estimated_cefr: null,
      words: [],
    });
  });

  it('are not given when nobody spoke', async () => {
    await expect(listen({ ...answer, heard_transcript: ' ', intended_english: '' })).rejects.toMatchObject(
      { statusCode: 422 },
    );
  });
});

describe('The partner knows whom it talks to', () => {
  it('speaks at the learner level and does not copy it into the rating', async () => {
    const { store, user, say, prompts } = await setup();
    await store.updateUserProfile(user.id, { cefrLevel: 'A1', cefrScore: 10 });
    await say({ textInput: 'I am driver' });
    await store.updateUserProfile(user.id, { cefrLevel: 'C1', cefrScore: 85 });
    await say({ textInput: 'I coordinate freight across several states' });

    expect(prompts[0]).toContain(levelGuide('A1'));
    expect(prompts[1]).toContain(levelGuide('C1'));
    expect(prompts[0]).toContain('"level": "A2"');
    expect(prompts[0]).toMatch(/"estimated_cefr" rates only the English of this one message/);
    expect([levelAbove('A1'), levelAbove('C2'), levelAbove('nonsense')]).toEqual(['A2', 'C2', 'B1']);
  });

  it('remembers a long talk from its first line, whatever the client sends along', async () => {
    const { say, prompts } = await setup();
    let threadId = '';
    for (let i = 1; i <= 14; i += 1) {
      const res = await say({
        textInput: `Fact number ${i} about me`,
        threadId,
        history: [{ role: 'ai', text: 'only the last line' }],
      });
      threadId = res.thread.id;
    }
    const prompt = prompts.at(-1) ?? '';
    expect(prompt).not.toContain('only the last line');
    // The model corrected every message to the same sentence, which is what the talk keeps
    const [earlier, recent] = prompt.split('Recent Dialogue:');
    expect(earlier.match(/I went to work by bus/g)).toHaveLength(7);
    expect(recent.match(/Learner: "I went to work by bus/g)).toHaveLength(6);
    expect(recent.match(/AI Partner: "How long does the ride take/g)).toHaveLength(6);
  });

  it('shortens old answers instead of dropping them', () => {
    const turn = (heardText: string) => ({ heardText, intendedEnglish: '' }) as ChatTurnRecord;
    const { history, earlier } = recallTalk({
      turnsJson: [turn('My name is Aziz'), turn('word '.repeat(60)), turn(''), turn('Yes')],
      historyJson: [
        { role: 'ai', text: 'Really?' },
        { role: 'user', text: 'Yes' },
      ],
    });
    expect(history).toHaveLength(2);
    expect(earlier).toHaveLength(2);
    expect(earlier[0]).toBe('My name is Aziz');
    expect(earlier[1]).toMatch(/^word .{60,}…$/);
    expect(recallTalk({ turnsJson: [turn('Hi')], historyJson: [] }).earlier).toEqual(['Hi']);
  });
});

describe('The examiner', () => {
  it('knows the part and the topic of the exam, and does not rate a voice it cannot hear', async () => {
    const { store, user, post, prompts } = await setup();
    await store.setUserPro(user.id, true);
    await post('/chat/turn', {
      scenarioSlug: 'ielts-part2-cuecard-tech',
      userUtterance: 'I use my phone every day.',
    });
    expect(prompts[0]).toContain('IELTS Part 2 Cue Card: Useful Technology');
    expect(prompts[0]).toContain('Cover all 4 Cue Card bullet points');
    expect(prompts[0]).toContain('do not rate or mention pronunciation');
    expect(prompts[0]).not.toContain('"pronunciation"');
  });
});

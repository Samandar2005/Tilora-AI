import { describe, expect, it } from 'vitest';
import { computeNextUserProgress, type CefrLevel } from '../src/domain/cefrProgress.js';
import { isOwnLanguageSample } from '../src/domain/learnerText.js';
import type { DualVoiceTurnResult } from '../src/integrations/liveVoiceCoach.js';
import { buildApp } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

type Turn = Parameters<typeof computeNextUserProgress>[1];

function play(startScore: number, turns: Turn[]) {
  let state = {
    cefrScore: startScore,
    cefrLevel: 'A2',
    totalXp: 0,
    sessionsCount: 0,
    avgIntelligibility: 0,
  };
  const levels: CefrLevel[] = [];
  for (const turn of turns) {
    const next = computeNextUserProgress(state, turn);
    state = {
      cefrScore: next.cefrScore,
      cefrLevel: next.currentCefr,
      totalXp: next.totalXp,
      sessionsCount: next.sessionsCount,
      avgIntelligibility: next.avgIntelligibility,
    };
    levels.push(next.currentCefr);
  }
  return { ...state, levels };
}

const rated = (estimatedCefr: string, intelligibilityPct = 90): Turn => ({
  estimatedCefr,
  intelligibilityPct,
  turnStatus: 'continue_chat',
});

describe('CEFR score follows the level the learner was actually rated at', () => {
  it.each(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])('settles in %s from below and from above', (level) => {
    for (const start of [10, 96]) {
      for (const clarity of [40, 70, 100]) {
        const end = play(start, Array.from({ length: 80 }, () => rated(level, clarity)));
        expect(end.cefrLevel, `start ${start}, clarity ${clarity}`).toBe(level);
      }
    }
  });

  it('never lifts a B1 speaker above B1 for clarity, repairs or new words', () => {
    const end = play(
      34,
      Array.from({ length: 200 }, () => ({
        estimatedCefr: 'B1',
        intelligibilityPct: 100,
        turnStatus: 'fixed_and_continue' as const,
        vocabBonusCount: 5,
      })),
    );
    expect(new Set(end.levels)).toEqual(new Set(['A2', 'B1']));
  });

  it('needs several strong turns before it shows a high level', () => {
    const { levels } = play(35, Array.from({ length: 20 }, () => rated('C1')));
    expect(levels.indexOf('C1')).toBeGreaterThanOrEqual(7);
    expect(levels.at(-1)).toBe('C1');
  });

  it('keeps the level and the average clarity when a turn was not rated or had no audio', () => {
    const end = play(50, [{ turnStatus: 'continue_chat' }, { activeSpeechSec: 10 }, rated('B1', 80)]);
    expect(end.levels).toEqual(['B1', 'B1', 'B1']);
    expect(end.avgIntelligibility).toBe(80);
    expect(end.sessionsCount).toBe(3);
  });
});

describe('isOwnLanguageSample', () => {
  it('ignores short messages, repeated words and phrases the app offered', () => {
    expect(isOwnLanguageSample('I usually work from home')).toBe(true);
    expect(isOwnLanguageSample('Hello!')).toBe(false);
    expect(isOwnLanguageSample('asdf asdf asdf asdf asdf')).toBe(false);
    expect(
      isOwnLanguageSample('i’d rather keep my options open', ["I'd rather keep my options open."]),
    ).toBe(false);
  });
});

describe('API turns', () => {
  async function setup(estimatedCefr: string) {
    const store = new InMemoryTiloraStore();
    const app = await buildApp({
      store,
      quotaGuard: new QuotaGuard(store, null, { freeVoiceSec: 100_000, freeTextTurns: 1_000 }),
      analyzeMemoryFn: async () => null,
      generateLlmFn: async () => ({
        provider: 'groq-llama-3.3',
        data: JSON.stringify({ reply: 'Go on?', estimated_cefr: estimatedCefr }),
        sessionUuid: 'test',
        latencyMs: 1,
        attempts: [],
      }),
      runDualVoiceCoachFn: async ({ textInput }) =>
        ({
          analysis: {
            heard_transcript: textInput ?? '',
            mistakes: [],
            intended_english: textInput ?? '',
            better_native_variant: '',
            upgrade_reason_uz: '',
            alternative_variants: [],
            pinpoint_fixes: [],
            intelligibility_pct: 97,
            accent_influence: 'Past',
            estimated_cefr: 'C1',
            words: [{ word: 'x', score: 95, color: 'green', uz_rule_id: 1, tip_localized: '' }],
            turn_status: 'continue_chat',
            retry_target: '',
            ai_partner_reply: 'Interesting!',
            next_reply_ideas: [
              {
                label_localized: 'Tabiiy',
                english: 'Honestly, I would rather negotiate remotely.',
                level: 'C1',
              },
            ],
            spoken_feedback_localized: '',
            native_demo_phrase: '',
            followup_question_en: '',
          },
          uzbekFeedbackAudioBase64: '',
          uzbekFeedbackMimeType: 'audio/wav',
          englishDemoAudioBase64: '',
          englishDemoMimeType: 'audio/wav',
          providers: { analyzer: 't', feedbackTts: 't', englishDemoTts: 't' },
          sessionUuid: 'test',
          latencyMs: 1,
        }) satisfies DualVoiceTurnResult,
    });
    const { token, user } = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { username: 'cefr_user', displayName: 'C', password: 'test-password' },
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
    return { post, store, user };
  }

  const roleplay = (userUtterance: string) => ({
    scenarioSlug: 'ielts-part1-hometown', // a B2 scenario
    userUtterance,
  });

  it('rates roleplay by the learner message, not by the scenario level', async () => {
    const { post } = await setup('A1');
    let progress;
    for (let i = 0; i < 20; i += 1) {
      progress = (await post('/chat/turn', roleplay('me go shop yesterday buy'))).userProgress;
    }
    expect(progress.currentCefr).toBe('A1');
    expect(progress.avgIntelligibility).toBe(0);
  });

  it('gives no level for gibberish, even if the model rates it', async () => {
    const { post } = await setup('C2');
    const { userProgress } = await post('/chat/turn', roleplay('asdf'));
    expect(userProgress.levelDelta).toBe(0);
    expect(userProgress.xpEarned).toBeGreaterThan(0);
  });

  it('does not count a tapped reply idea, a drill sentence or typed "pronunciation"', async () => {
    const { post, store, user } = await setup('B1');
    const first = await post('/coach/live-voice-turn', {
      textInput: 'I would like to discuss my work schedule',
    });
    expect(first.userProgress.levelDelta).toBeGreaterThan(0);

    const tapped = await post('/coach/live-voice-turn', {
      textInput: 'Honestly, I would rather negotiate remotely.',
      threadId: first.thread.id,
    });
    expect(tapped.userProgress.levelDelta).toBe(0);

    const drill = await post('/coach/live-voice-turn', {
      textInput: 'The weather is getting warmer these days',
      expectedText: 'The weather is getting warmer these days',
    });
    expect(drill.userProgress.levelDelta).toBe(0);
    expect(await store.listPhonemeStats(user.id)).toEqual([]);
  });
});

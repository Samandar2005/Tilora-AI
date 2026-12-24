import { describe, expect, it } from 'vitest';
import { generateDailyVocabularyBatch } from '../src/domain/vocabEngine.js';
import { analyzeAndUpdateLearnerMemory } from '../src/integrations/learnerMemoryAi.js';
import type { DualVoiceTurnResult } from '../src/integrations/liveVoiceCoach.js';
import type { RouterResult } from '../src/integrations/zeroBudgetRouter.js';
import { appendLiveCoachTurnToThread } from '../src/services/accountService.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const answer = (data: unknown): RouterResult =>
  ({
    provider: 'stub',
    sessionUuid: 'anon',
    latencyMs: 1,
    attempts: [],
    data: JSON.stringify(data),
  }) as unknown as RouterResult;

const analysis = (pct: number) =>
  ({
    heard_transcript: 'I walk to work',
    intended_english: 'I walk to work',
    better_native_variant: '',
    upgrade_reason_uz: '',
    alternative_variants: [],
    pinpoint_fixes: [],
    words: [],
    spoken_feedback_localized: '',
    native_demo_phrase: '',
    ai_partner_reply: 'How long does it take?',
    next_reply_ideas: [],
    turn_status: 'continue_chat',
    retry_target: '',
    intelligibility_pct: pct,
    estimated_cefr: 'B1',
  }) as unknown as DualVoiceTurnResult['analysis'];

describe('What the learner sees from saved data', () => {
  it('keeps the space of vocabulary phrases', async () => {
    const words = await generateDailyVocabularyBatch({
      cefrLevel: 'B1',
      learningGoal: 'IELTS',
      uiLang: 'uz_latn',
      existingWords: [],
      count: 2,
      generateFn: async () =>
        answer({
          words: [
            { word: ' Figure  out ', meaningLocalized: 'tushunib olmoq', cefrLevel: 'B1' },
            { word: 'well-known!', meaningLocalized: 'mashhur', cefrLevel: 'B1' },
          ],
        }),
    });
    expect(words.map((w) => w.word)).toEqual(['figure out', 'well-known']);
  });

  it('marks typed turns and leaves them out of the average clarity', async () => {
    const store = new InMemoryTiloraStore();
    const turn = (pct: number, typed: boolean, threadId?: string) =>
      appendLiveCoachTurnToThread(store, {
        userId: 'u1',
        threadId,
        conversationContext: 'daily_life',
        targetAccent: 'US',
        analysis: analysis(pct),
        latencyMs: 1,
        typed,
      });
    const spoken = await turn(70, false);
    const mixed = await turn(100, true, spoken.id);
    expect(mixed.turnsJson.map((t) => t.typed)).toEqual([undefined, true]);
    expect(mixed.avgIntelligibility).toBe(70);

    const typedOnly = await turn(100, true);
    expect(typedOnly.avgIntelligibility).toBe(0);
  });

  it('describes weak sounds and topics in the learner language, not with internal codes', async () => {
    const store = new InMemoryTiloraStore();
    const user = await store.upsertTelegramUser({ telegramId: 501n, uiLang: 'ru' });
    await store.upsertPhonemeStat(user.id, 1, 55);
    await appendLiveCoachTurnToThread(store, {
      userId: user.id,
      conversationContext: 'daily_life',
      targetAccent: 'US',
      analysis: analysis(70),
      latencyMs: 1,
    });
    await appendLiveCoachTurnToThread(store, {
      userId: user.id,
      conversationContext: 'daily_life: buying a used car',
      targetAccent: 'US',
      analysis: analysis(70),
      latencyMs: 1,
    });

    const profile = await analyzeAndUpdateLearnerMemory(store, user.id, {
      generateFn: async () => {
        throw new Error('AI is down');
      },
    });
    expect(profile?.weaknesses).toEqual(['/θ/ (глухой th): 55%']);
    expect(profile?.recommendedFocus).toContain('/θ/ (глухой th): 55%');
    expect(profile?.knownFacts).toEqual(['buying a used car']);
    expect(JSON.stringify([profile?.weaknesses, profile?.knownFacts])).not.toMatch(
      /voiceless_th|daily_life|Fonetik|Mavzu/,
    );
  });
});

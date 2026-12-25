import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildCalibratedLiveVoiceCoachPrompt,
} from '../src/domain/uzbekAccentCalibration.js';
import {
  computeSm2ReviewUpdate,
  detectLearnedWordsUsedInText,
  generateDailyVocabularyBatch,
  generateTenSentencesForWord,
  isVocabWordDueToday,
} from '../src/domain/vocabEngine.js';
import { analyzeAndUpdateLearnerMemory } from '../src/integrations/learnerMemoryAi.js';
import { buildApp } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

describe('Daily 10-Word Vocabulary, 10 Sentences per Word & Cross-App Learner Memory AI', () => {
  it('generates 10 daily words by CEFR/goal and 10 context sentences per word cleanly', async () => {
    const words = await generateDailyVocabularyBatch({
      cefrLevel: 'B1',
      learningGoal: 'IT',
      uiLang: 'uz_latn',
      existingWords: [],
      count: 10,
      generateFn: async () => {
        throw new Error('429 simulated fallback check');
      },
    });
    expect(words).toHaveLength(10);
    expect(new Set(words.map((w) => w.word)).size).toBe(10);

    const tenSentences = await generateTenSentencesForWord({
      word: words[0].word,
      partOfSpeech: words[0].partOfSpeech,
      meaningLocalized: words[0].meaningLocalized,
      cefrLevel: 'B1',
      learningGoal: 'IT',
      uiLang: 'uz_latn',
      generateFn: async () => {
        throw new Error('429 simulated fallback check');
      },
    });
    expect(tenSentences).toHaveLength(10);
    expect(tenSentences.every((s) => s.english.length > 10 && s.localized.length > 5)).toBe(true);
  });

  it('connects Vocabulary, Learner Memory AI, and Live Voice Coach across new and continued chats without PII leaks', async () => {
    const store = new InMemoryTiloraStore();
    const quotaGuard = new QuotaGuard(store, null);

    let capturedMemoryDirective = '';
    let capturedTargetVocab: string[] = [];

    const app = await buildApp({
      store,
      quotaGuard,
      generateLlmFn: async (prompt) => {
        if (prompt.includes('Select 10 practical English vocabulary words')) {
          return {
            provider: 'gemini-flash-free',
            sessionUuid: 'anon-v',
            latencyMs: 50,
            attempts: [],
            data: JSON.stringify({
              words: [
                { word: 'scalable', ipa: '/ˈskeɪləbəl/', partOfSpeech: 'adjective', cefrLevel: 'B2', topic: 'IT', meaningLocalized: 'kengayuvchan' },
                { word: 'deploy', ipa: '/dɪˈplɔɪ/', partOfSpeech: 'verb', cefrLevel: 'B2', topic: 'IT', meaningLocalized: 'ishga tushirmoq' },
              ],
            }),
          };
        }
        if (prompt.includes('Write EXACTLY 10 distinct')) {
          return {
            provider: 'gemini-flash-free',
            sessionUuid: 'anon-s',
            latencyMs: 50,
            attempts: [],
            data: JSON.stringify({
              sentences: Array.from({ length: 10 }, (_, idx) => ({
                english: `Sentence ${idx + 1}: We build scalable mobile apps every day.`,
                localized: `${idx + 1}-gap: Biz har kuni kengayuvchan mobil ilovalar yaratamiz.`,
              })),
            }),
          };
        }
        return {
          provider: 'gemini-flash-free',
          sessionUuid: 'anon-m',
          latencyMs: 50,
          attempts: [],
          data: JSON.stringify({
            persona_summary: 'Mobile software developer building scalable React Native apps.',
            known_facts: ['Works on mobile React Native apps', 'Focuses on IT English'],
            strengths: ['Good technical vocabulary'],
            weaknesses: ['Word stress on mobile'],
            recurring_interests: ['Mobile development', 'Scalable systems'],
            recommended_focus: ['Practice "scalable" and "deploy" in chat'],
            coach_directive: 'Reference mobile development naturally and weave target vocabulary.',
            summary_localized: "Mobil dasturchi sifatida B2 texnik nutqqa tayyorlanmoqdasiz.",
          }),
        };
      },
      runDualVoiceCoachFn: async ({ learnerMemory, targetVocab, sessionUuid }) => {
        capturedMemoryDirective = learnerMemory?.personaSummary ?? '';
        capturedTargetVocab = (targetVocab ?? []).map((v) => v.word);
        return {
          analysis: {
            heard_transcript: 'I build scalable backend systems and deploy apps fast.',
            mistakes: [],
            intended_english: 'I build scalable backend systems and deploy apps fast.',
            better_native_variant: 'I architect scalable backends and deploy apps rapidly.',
            upgrade_reason_uz: 'Yanada kuchli B2/C1 texnik uslub.',
            alternative_variants: [
              { style: 'Tabiiy C1', english: 'I design scalable services with fast deployments.' },
            ],
            pinpoint_fixes: [],
            intelligibility_pct: 90,
            accent_influence: 'Past',
            estimated_cefr: 'B2',
            words: [
              { word: 'scalable', score: 92, color: 'green', uz_rule_id: null, tip_localized: '' },
              { word: 'deploy', score: 89, color: 'green', uz_rule_id: null, tip_localized: '' },
            ],
            turn_status: 'continue_chat',
            retry_target: '',
            ai_partner_reply: 'How do you usually deploy your scalable services?',
            next_reply_ideas: [
              { label_localized: 'Javob', english: 'We deploy containers on Linux servers.', level: 'B2' },
            ],
            spoken_feedback_localized: 'Yangi so‘zlarni suhbatda aniq ishlatdingiz.',
            native_demo_phrase: 'How do you usually deploy your scalable services?',
            followup_question_en: 'How do you usually deploy your scalable services?',
          },
          uzbekFeedbackAudioBase64: '',
          uzbekFeedbackMimeType: 'audio/wav',
          englishDemoAudioBase64: '',
          englishDemoMimeType: 'audio/wav',
          providers: {
            analyzer: 'gemini-3.5-flash-lite',
            feedbackTts: 'deferred',
            englishDemoTts: 'deferred',
          },
          sessionUuid: sessionUuid ?? 'anon-coach',
          latencyMs: 300,
        };
      },
    });

    // Register fresh user with personal email/displayName (must NOT leak to Learner Memory AI prompt)
    const regRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        username: 'akmal_dev',
        email: 'akmal.secret@mail.uz',
        displayName: 'Akmaljon Private',
        password: 'Password123!',
        learningGoal: 'IT',
      },
    });
    const { token } = regRes.json();

    // 1) Fetch today's 10 words
    const vocabRes = await app.inject({
      method: 'GET',
      url: '/api/v1/vocab/daily',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(vocabRes.statusCode).toBe(200);
    const vocabBody = vocabRes.json();
    expect(vocabBody.todayWords).toHaveLength(10);
    const scalableWord = vocabBody.todayWords.find((w: { word: string }) => w.word === 'scalable');
    expect(scalableWord).toBeTruthy();

    // 2) Generate 10 sentences for "scalable"
    const exRes = await app.inject({
      method: 'POST',
      url: `/api/v1/vocab/words/${scalableWord.id}/examples`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(exRes.statusCode).toBe(200);
    expect(exRes.json().word.examplesJson).toHaveLength(10);
    expect(exRes.json().word.status).toBe('learning');

    // 3) Run Learner Memory AI analysis (also verify PII stripped when LLM inspected)
    let seenPromptByMemoryAi = '';
    const updatedMem = await analyzeAndUpdateLearnerMemory(store, regRes.json().user.id, {
      generateFn: async (prompt) => {
        seenPromptByMemoryAi = prompt;
        return {
          provider: 'gemini-flash-free',
          sessionUuid: 'anon-check',
          latencyMs: 40,
          attempts: [],
          data: JSON.stringify({
            persona_summary: 'Software engineer building mobile React Native and scalable APIs.',
            known_facts: ['Works with React Native'],
            strengths: ['Clear articulation'],
            weaknesses: ['Word stress'],
            recurring_interests: ['Mobile apps'],
            recommended_focus: ['Use "scalable" in live talk'],
            coach_directive: 'Ask about their mobile architecture and encourage "scalable".',
            summary_localized: 'Sizning profilingiz tahlil qilindi.',
          }),
        };
      },
    });
    expect(updatedMem?.knownFacts).toContain('Works with React Native');
    expect(seenPromptByMemoryAi).not.toContain('akmal.secret@mail.uz');
    expect(seenPromptByMemoryAi).not.toContain('akmal_dev');

    // 4) Start a BRAND-NEW chat in Live Voice Coach: it receives remembered memory + active target vocab
    //    AND detects that learner used "scalable" and "deploy" naturally in speech!
    const coachRes = await app.inject({
      method: 'POST',
      url: '/api/v1/coach/live-voice-turn',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        audioBase64: Buffer.from('RIFFfakeaudio').toString('base64'),
        activeSpeechSec: 12,
        skipTts: true,
      },
    });
    expect(coachRes.statusCode).toBe(200);
    const coachBody = coachRes.json();
    expect(capturedMemoryDirective).toContain('React Native');
    expect(capturedTargetVocab).toContain('scalable');
    expect(coachBody.usedLearnedWords.map((w: { word: string }) => w.word)).toContain('scalable');
    expect(coachBody.usedLearnedWords.map((w: { word: string }) => w.word)).toContain('deploy');

    // Verify usageCountInChat incremented in store
    const afterVocab = await app.inject({
      method: 'GET',
      url: '/api/v1/vocab/daily',
      headers: { authorization: `Bearer ${token}` },
    });
    const updatedScalable = afterVocab
      .json()
      .todayWords.find((w: { word: string }) => w.word === 'scalable');
    expect(updatedScalable.usageCountInChat).toBe(1);
    expect(afterVocab.json().stats.totalChatReuses).toBeGreaterThanOrEqual(2);

    // 5) Prompt calibration sanity check with memory & vocab
    const builtPrompt = buildCalibratedLiveVoiceCoachPrompt({
      targetAccent: 'US',
      uiLang: 'uz_latn',
      learnerMemory: {
        personaSummary: 'Mobile dev',
        knownFacts: ['Uses React Native'],
        weaknesses: ['stress'],
        coachDirective: 'Keep talking about mobile dev',
      },
      targetVocab: [{ word: 'scalable', meaningLocalized: 'kengayuvchan' }],
    });
    expect(builtPrompt).toContain('LEARNER LONG-TERM MEMORY');
    expect(builtPrompt).toContain('Uses React Native');
    expect(builtPrompt).toContain('ACTIVE LEARNED VOCABULARY');
    expect(builtPrompt).toContain('scalable');

    // 6) Stem matcher inflected form verification
    const matched = detectLearnedWordsUsedInText('They are deploying scalable modules.', [
      {
        id: '1',
        userId: 'u',
        assignedDate: '2026-12-07',
        word: 'deploy',
        ipa: '',
        partOfSpeech: 'verb',
        cefrLevel: 'B2',
        topic: 'IT',
        meaningLocalized: 'ishga tushirmoq',
        examplesJson: [],
        status: 'learning',
        usageCountInChat: 0,
        targetUseCount: 3,
        easeFactor: 2.5,
        intervalDays: 1,
        lastUsedAt: null,
        createdAt: '',
        updatedAt: '',
      },
    ]);
    expect(matched).toHaveLength(1);
    await app.close();
  });

  it('keeps the review schedule that the mobile app calculates by itself without internet', () => {
    // The app's tests check the same examples, see review_schedule_test.dart. When the rules change,
    // both have to
    const { reviewedAt, cases } = JSON.parse(
      readFileSync(
        new URL('../../mobile/test/fixtures/review_schedule.json', import.meta.url),
        'utf8',
      ),
    );
    expect(cases).toHaveLength(30);
    for (const { card, grade, next, dueOn } of cases) {
      const review = computeSm2ReviewUpdate(card, grade, new Date(reviewedAt));
      expect(review).toMatchObject(next);
      expect(review.nextReviewDate).toBe(dueOn);
      expect(isVocabWordDueToday(review, dueOn)).toBe(true);
    }
  });

  it('schedules SM-2 vocabulary reviews (hard/good/easy), updates due queue, and persists via /api/v1/vocab/words/:id/review', async () => {
    const now = new Date('2026-12-18T12:00:00.000Z'); // 2026-12-18 17:00 Tashkent
    const todayKey = '2026-12-18';

    // Fresh unreviewed word is due today
    const freshWord = {
      status: 'new' as const,
      easeFactor: 2.5,
      intervalDays: 1,
      lastUsedAt: null,
    };
    expect(isVocabWordDueToday(freshWord, todayKey)).toBe(true);

    // 1) Good -> 2d, then 6d, then ease-scaled -> mastered at >=14d
    const r1 = computeSm2ReviewUpdate(freshWord, 'good', now);
    expect(r1.intervalDays).toBe(2);
    expect(r1.nextReviewDate).toBe('2026-12-20');
    expect(isVocabWordDueToday(r1, '2026-12-19')).toBe(false);
    expect(isVocabWordDueToday(r1, '2026-12-20')).toBe(true);

    const r2 = computeSm2ReviewUpdate(r1, 'good', new Date('2026-12-20T10:00:00.000Z'));
    expect(r2.intervalDays).toBe(6);

    const r3 = computeSm2ReviewUpdate(r2, 'easy', new Date('2026-12-26T10:00:00.000Z'));
    expect(r3.intervalDays).toBeGreaterThanOrEqual(14);
    expect(r3.status).toBe('mastered');

    // Hard resets interval back to 1 day & status back to learning
    const hardReset = computeSm2ReviewUpdate(r3, 'hard', new Date('2027-01-15T10:00:00.000Z'));
    expect(hardReset.intervalDays).toBe(1);
    expect(hardReset.easeFactor).toBeLessThan(r3.easeFactor);
    expect(hardReset.status).toBe('learning');

    // 2) HTTP endpoint flow
    const store = new InMemoryTiloraStore();
    const quotaGuard = new QuotaGuard(store, null);
    const app = await buildApp({
      store,
      quotaGuard,
      generateLlmFn: async () => ({
        provider: 'groq-llama-3.3',
        sessionUuid: 'anon-sm2',
        latencyMs: 25,
        attempts: [],
        data: JSON.stringify({
          words: [
            { word: 'resilient', ipa: '/rɪˈzɪljənt/', partOfSpeech: 'adjective', cefrLevel: 'B2', topic: 'IT', meaningLocalized: 'chidamli' },
          ],
        }),
      }),
    });

    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        username: 'sm2_learner',
        displayName: 'SM2 Learner',
        password: 'Password123!',
      },
    });
    const { token } = reg.json();

    const dailyBefore = await app.inject({
      method: 'GET',
      url: '/api/v1/vocab/daily',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(dailyBefore.statusCode).toBe(200);
    expect(dailyBefore.json().stats.dueTodayCount).toBe(10);
    const targetWord = dailyBefore.json().todayWords[0];

    const reviewRes = await app.inject({
      method: 'POST',
      url: `/api/v1/vocab/words/${targetWord.id}/review`,
      headers: { authorization: `Bearer ${token}` },
      payload: { grade: 'easy' },
    });
    expect(reviewRes.statusCode).toBe(200);
    expect(reviewRes.json().word.intervalDays).toBe(4);
    expect(reviewRes.json().word.easeFactor).toBeCloseTo(2.6, 2);
    expect(reviewRes.json().review.grade).toBe('easy');

    const dailyAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/vocab/daily',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(dailyAfter.statusCode).toBe(200);
    expect(dailyAfter.json().stats.dueTodayCount).toBe(9);

    // Reviewed without internet and sent later: it counts from the day it was done, and only once
    const other = dailyBefore.json().todayWords[1];
    const review = (grade: string, at: Date) =>
      app
        .inject({
          method: 'POST',
          url: `/api/v1/vocab/words/${other.id}/review`,
          headers: { authorization: `Bearer ${token}` },
          payload: { grade, at: at.toISOString() },
        })
        .then((res) => res.json());
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const first = await review('good', twoDaysAgo);
    expect(first.word).toMatchObject({ intervalDays: 2, lastUsedAt: twoDaysAgo.toISOString() });
    const again = await review('good', twoDaysAgo);
    expect(again).toMatchObject({ word: { intervalDays: 2 }, review: null });
    expect((await review('easy', new Date(Date.now() - 3 * 24 * 60 * 60 * 1000))).review).toBeNull();
    // A phone whose clock runs ahead cannot review tomorrow
    const ahead = await review('good', new Date(Date.now() + 5 * 24 * 60 * 60 * 1000));
    expect(ahead.word.intervalDays).toBe(6);
    expect(Date.parse(ahead.word.lastUsedAt)).toBeLessThanOrEqual(Date.now());

    await app.close();
  });
});

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildCalibratedLiveVoiceCoachPrompt,
  UZ_L1_CONFUSION_MATRIX,
} from '../src/domain/uzbekAccentCalibration.js';
import { parseJsonClean, runDualVoiceCoachTurn } from '../src/integrations/liveVoiceCoach.js';
import { buildApp } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';
import { saveOptInTrainingSample } from '../src/training/datasetCollector.js';

describe('Variant B Dual-Voice Coach & Uzbek Accent Training Pipeline', () => {
  it('builds calibrated Uzbek L1 prompt with all 12 confusion pairs and anti-autocorrection rules', () => {
    expect(UZ_L1_CONFUSION_MATRIX).toHaveLength(12);
    const prompt = buildCalibratedLiveVoiceCoachPrompt({
      expectedText: 'I think this weather is warm.',
      conversationContext: 'introduction: Tanishish',
      repairTarget: 'I work as a developer',
      history: [{ role: 'user', text: 'Hello I work like developer' }],
      targetAccent: 'US',
      uiLang: 'uz_latn',
    });

    expect(prompt).toContain('NO AUTO-CORRECTION');
    expect(prompt).toContain('NO EMPTY FLATTERY');
    expect(prompt).toContain('pinpoint_fixes');
    expect(prompt).toContain('alternative_variants');
    expect(prompt).toContain('think->sink');
    expect(prompt).toContain('Northern Uzbek');
    expect(prompt).toContain('better_native_variant');
    expect(prompt).toContain('REPAIR CHECK');
    expect(prompt).toContain('I work as a developer');
  });

  it('saves anonymized opt-in training samples without PII into manifest.jsonl', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dataset-flywheel-unit-'));
    try {
      const sample = await saveOptInTrainingSample({
        baseDir: dir,
        sessionUuid: 'anon-sample-1',
        audioBuffer: Buffer.from('RIFFtestWAV'),
        expectedText: 'My phone is +998901234567 and I think it works.',
        heardTranscript: 'I sink it vorks, email test@example.com.',
        intendedEnglish: 'I think it works.',
        uzRuleIds: [1, 3],
        intelligibilityPct: 68,
        spokenFeedbackUz: "Think so'zida til uchini tishlar orasiga qo'ying.",
        nativeDemoPhrase: 'I think it works.',
        targetAccent: 'US',
        uiLang: 'uz_latn',
      });

      expect(sample.heardTranscript).not.toContain('test@example.com');
      expect(sample.expectedText).not.toContain('901234567');
      const manifest = readFileSync(join(dir, 'manifest.jsonl'), 'utf8');
      expect(manifest).toContain('"uzRuleIds":[1,3]');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves /api/v1/coach/live-voice-turn returning both Uzbek explanation audio and English demo audio', async () => {
    const store = new InMemoryTiloraStore();
    const quotaGuard = new QuotaGuard(store, null);

    const app = await buildApp({
      store,
      quotaGuard,
      runDualVoiceCoachFn: async ({ sessionUuid, repairTarget, conversationContext }) => {
        const isFixing = Boolean(repairTarget);
        return {
          analysis: {
            heard_transcript: isFixing
              ? 'I work as a developer.'
              : 'Hello my name is Samandar, I work like developer.',
            mistakes: [],
            intended_english: 'Hello, my name is Samandar and I work as a developer.',
            better_native_variant: "Hi, I'm Samandar — I work as a software developer.",
            upgrade_reason_uz:
              "Kasb haqida gapirganda 'work like' emas, 'work as a ...' tabiiyroq eshitiladi.",
            intelligibility_pct: isFixing ? 90 : 64,
            accent_influence: isFixing ? 'Past' : "O'rta",
            estimated_cefr: 'B1',
            words: [
              {
                word: 'developer',
                score: isFixing ? 88 : 52,
                color: isFixing ? 'green' : 'red',
                uz_rule_id: 11,
                tip_localized: "Urg'uni de-VE-lo-per bo'g'iniga bering.",
              },
            ],
            turn_status: isFixing ? 'fixed_and_continue' : 'needs_repair',
            retry_target: isFixing ? '' : 'I work as a developer',
            ai_partner_reply: isFixing
              ? 'Nice to meet you, Samandar! What kind of software do you build?'
              : `Great context (${conversationContext ?? 'daily_life'}). Let us fix one phrase first!`,
            next_reply_ideas: [
              {
                label_localized: 'Oson javob',
                english: 'I build web and mobile applications.',
                level: 'B1',
              },
              {
                label_localized: 'Tabiiy C1',
                english: 'I mostly focus on backend APIs and AI tools.',
                level: 'C1',
              },
            ],
            spoken_feedback_localized: isFixing
              ? "Barakalla! Mana endi to'g'ri chiqdi. Suhbatni davom ettiramiz:"
              : "Yaxshi urinish! 'Work like' emas 'I work as a developer' deb qaytarib ko'ring.",
            native_demo_phrase: isFixing
              ? 'Nice to meet you, Samandar! What kind of software do you build?'
              : 'I work as a developer.',
            followup_question_en: 'What kind of software do you build?',
          },
          uzbekFeedbackAudioBase64: Buffer.from('RIFFuzbekWAV').toString('base64'),
          uzbekFeedbackMimeType: 'audio/wav',
          englishDemoAudioBase64: Buffer.from('RIFFenglishWAV').toString('base64'),
          englishDemoMimeType: 'audio/wav',
          providers: {
            analyzer: 'gemini-3.5-flash-lite',
            feedbackTts: 'gemini-3.8-flash-lite-tts',
            englishDemoTts: 'kokoro-82m',
          },
          sessionUuid: sessionUuid ?? 'anon-coach-1',
          latencyMs: 920,
        };
      },
    });

    const auth = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev',
      payload: { uiLang: 'uz_latn', demoUserNumber: 7777, isPro: true },
    });
    const { token } = auth.json();

    const turn1 = await app.inject({
      method: 'POST',
      url: '/api/v1/coach/live-voice-turn',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        audioBase64: Buffer.from('RIFFinputWAV').toString('base64'),
        mimeType: 'audio/wav',
        conversationContext: 'introduction: Ozingizni tanishtiring',
        activeSpeechSec: 8,
      },
    });

    expect(turn1.statusCode).toBe(200);
    const body1 = turn1.json();
    expect(body1.analysis.turn_status).toBe('needs_repair');
    expect(body1.analysis.retry_target).toBe('I work as a developer');
    expect(body1.analysis.better_native_variant).toContain('software developer');
    expect(body1.uzbekFeedbackAudioBase64).toBeTruthy();

    const turn2 = await app.inject({
      method: 'POST',
      url: '/api/v1/coach/live-voice-turn',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        audioBase64: Buffer.from('RIFFretryWAV').toString('base64'),
        mimeType: 'audio/wav',
        conversationContext: 'introduction: Ozingizni tanishtiring',
        repairTarget: body1.analysis.retry_target,
        history: [{ role: 'user', text: body1.analysis.heard_transcript }],
        activeSpeechSec: 5,
      },
    });

    expect(turn2.statusCode).toBe(200);
    const body2 = turn2.json();
    expect(body2.analysis.turn_status).toBe('fixed_and_continue');
    expect(body2.analysis.ai_partner_reply).toContain('Samandar');
    expect(body2.analysis.next_reply_ideas.length).toBeGreaterThanOrEqual(2);

    await app.close();
  });

  it('degrades gracefully without throwing if TTS providers return 429 rate limits', async () => {
    const result = await runDualVoiceCoachTurn({
      audioBuffer: Buffer.from('RIFFdemoWAV'),
      mimeType: 'audio/wav',
      targetAccent: 'US',
      uiLang: 'uz_latn',
      analyzeAudioFn: async () => ({
        heard_transcript: 'Hello my name is Samandar',
        mistakes: [],
        intended_english: 'Hello, my name is Samandar.',
        better_native_variant: "Hi, I'm Samandar — nice to meet you!",
        upgrade_reason_uz: "Tanishishda qisqaroq 'Hi, I'm ...' tabiiyroq eshitiladi.",
        intelligibility_pct: 86,
        accent_influence: 'Past',
        estimated_cefr: 'B1',
        words: [{ word: 'hello', score: 90, color: 'green', uz_rule_id: null, tip_localized: '' }],
        turn_status: 'continue_chat',
        retry_target: '',
        ai_partner_reply: 'Nice to meet you, Samandar! Where are you from?',
        next_reply_ideas: [{ label_localized: 'Javob', english: "I'm from Tashkent.", level: 'A2' }],
        spoken_feedback_localized: "Ajoyib! Juda tushunarli chiqdi.",
        native_demo_phrase: 'Nice to meet you, Samandar! Where are you from?',
        followup_question_en: 'Where are you from?',
      }),
      synthesizeFeedbackFn: async () => {
        throw new Error('429 RESOURCE_EXHAUSTED');
      },
      synthesizeEnglishFn: async () => {
        throw new Error('TTS provayderlardan hech biri ishlamadi.');
      },
    });

    expect(result.analysis.better_native_variant).toContain("I'm Samandar");
    expect(result.analysis.ai_partner_reply).toContain('Where are you from?');
    expect(result.providers.feedbackTts).toBe('text-fallback');
    expect(result.providers.englishDemoTts).toBe('browser-tts');
    expect(result.uzbekFeedbackAudioBase64).toBe('');
    expect(result.englishDemoAudioBase64).toBe('');
  });

  it('supports skipTts=true fast path in runDualVoiceCoachTurn and POST /api/v1/coach/speak-uz fallback', async () => {
    let feedbackCalls = 0;
    let englishCalls = 0;
    const fastRes = await runDualVoiceCoachTurn({
      audioBuffer: Buffer.from('RIFFfastWAV'),
      mimeType: 'audio/wav',
      targetAccent: 'US',
      uiLang: 'uz_latn',
      skipTts: true,
      analyzeAudioFn: async () => ({
        heard_transcript: 'Hello my name is Ali',
        mistakes: [],
        intended_english: 'Hello, my name is Ali.',
        better_native_variant: "Hi, I'm Ali.",
        upgrade_reason_uz: "Qisqa va tabiiy tanishuv.",
        intelligibility_pct: 92,
        accent_influence: 'Past',
        estimated_cefr: 'B2',
        words: [],
        turn_status: 'continue_chat',
        retry_target: '',
        ai_partner_reply: 'Great to meet you Ali! How is your day going?',
        next_reply_ideas: [],
        spoken_feedback_localized: 'Juda yaxshi chiqdi!',
        native_demo_phrase: 'Great to meet you Ali! How is your day going?',
        followup_question_en: 'How is your day going?',
      }),
      synthesizeFeedbackFn: async () => {
        feedbackCalls += 1;
        return { buffer: Buffer.from('x'), mimeType: 'audio/wav', provider: 'mock' };
      },
      synthesizeEnglishFn: async () => {
        englishCalls += 1;
        return { audioBuffer: Buffer.from('x'), mimeType: 'audio/wav', provider: 'gemini-tts', latencyMs: 1 };
      },
    });

    expect(feedbackCalls).toBe(0);
    expect(englishCalls).toBe(0);
    expect(fastRes.providers.feedbackTts).toBe('deferred');
    expect(fastRes.analysis.ai_partner_reply).toContain('Ali');

    const store = new InMemoryTiloraStore();
    const app = await buildApp({
      store,
      quotaGuard: new QuotaGuard(store, null),
      synthesizeUzFn: async () => {
        throw new Error('429 daily limit');
      },
    });
    const auth = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev',
      payload: { uiLang: 'uz_latn', demoUserNumber: 7777, isPro: true },
    });
    const speakRes = await app.inject({
      method: 'POST',
      url: '/api/v1/coach/speak-uz',
      headers: { authorization: `Bearer ${auth.json().token}` },
      payload: { text: 'Barakalla!', uiLang: 'uz_latn' },
    });
    expect(speakRes.statusCode).toBe(200);
    expect(speakRes.json().provider).toBe('text-fallback');
    expect(speakRes.json().audioBase64).toBe('');
    await app.close();
  });

  it('repairs malformed LLM JSON missing array commas or having trailing commas', () => {
    const broken = `\`\`\`json
    {
      "heard_transcript": "I am using React",
      "words": [
        {"word": "I", "score": 95, "color": "green"}
        {"word": "am", "score": 92, "color": "green"},
      ],
      "turn_status": "continue_chat"
    }
    \`\`\``;
    const parsed = parseJsonClean(broken) as { heard_transcript: string; words: unknown[] };
    expect(parsed.heard_transcript).toBe('I am using React');
    expect(parsed.words).toHaveLength(2);
  });

  it('falls back seamlessly via STT + ZeroBudgetRouter when primary Gemini audio is skipped or cooling down', async () => {
    const prevKey = process.env.GEMINI_API_KEY_DEV;
    const prevGeneric = process.env.GEMINI_API_KEY;
    const { env } = await import('../src/config/env.js');
    const savedDev = env.GEMINI_API_KEY_DEV;
    const savedGen = env.GEMINI_API_KEY;
    env.GEMINI_API_KEY_DEV = '';
    env.GEMINI_API_KEY = '';

    try {
      const res = await runDualVoiceCoachTurn({
        audioBuffer: Buffer.from('RIFFfallbackWAV'),
        mimeType: 'audio/wav',
        targetAccent: 'US',
        uiLang: 'uz_latn',
        skipTts: true,
        transcribeFallbackFn: async () => ({
          provider: 'groq-whisper',
          transcript: 'I work on mobile development every morning.',
          latencyMs: 120,
          sessionUuid: 'anon-stt',
        }),
        llmFallbackFn: async () => ({
          provider: 'groq-llama-3.3',
          data: JSON.stringify({
            heard_transcript: 'I work on mobile development every morning.',
            mistakes: [],
            intended_english: 'I work on mobile development every morning.',
            better_native_variant: 'I focus on mobile engineering every morning.',
            upgrade_reason_uz: 'Yanada tabiiy texnik ibora.',
            alternative_variants: [
              { style: 'Tabiiy', english: 'Every morning I spend time building mobile apps.' },
            ],
            pinpoint_fixes: [],
            intelligibility_pct: 89,
            accent_influence: 'Past',
            estimated_cefr: 'B2',
            words: [{ word: 'mobile', score: 86, color: 'green', uz_rule_id: 11, tip_localized: '' }],
            turn_status: 'continue_chat',
            retry_target: '',
            ai_partner_reply: 'Nice! What part of mobile development do you enjoy most?',
            next_reply_ideas: [
              { label_localized: 'Javob', english: 'I love building fast user interfaces.', level: 'B2' },
            ],
            spoken_feedback_localized: 'Talaffuz aniq, iborani yangi variant bilan boyiting.',
            native_demo_phrase: 'What part of mobile development do you enjoy most?',
            followup_question_en: 'What part of mobile development do you enjoy most?',
          }),
          sessionUuid: 'anon-llm',
          latencyMs: 190,
          attempts: [],
        }),
      });

      expect(res.providers.analyzer).toBe('groq-whisper+groq-llama-3.3');
      expect(res.analysis.heard_transcript).toContain('mobile development');
      expect(res.analysis.ai_partner_reply).toContain('mobile development');
    } finally {
      env.GEMINI_API_KEY_DEV = savedDev;
      env.GEMINI_API_KEY = savedGen;
      if (prevKey !== undefined) process.env.GEMINI_API_KEY_DEV = prevKey;
      if (prevGeneric !== undefined) process.env.GEMINI_API_KEY = prevGeneric;
    }
  });

  it('supports textInput hybrid turns in runDualVoiceCoachTurn and /api/v1/coach/live-voice-turn without burning voice seconds', async () => {
    const unitRes = await runDualVoiceCoachTurn({
      textInput: 'I work like a backend developer in Tashkent.',
      targetAccent: 'US',
      uiLang: 'uz_latn',
      skipTts: true,
      llmFallbackFn: async (prompt, task) => {
        expect(task).toBe('speaking_realtime');
        expect(prompt).toContain('I work like a backend developer');
        return {
          provider: 'groq-llama-3.3',
          data: JSON.stringify({
            heard_transcript: 'I work like a backend developer in Tashkent.',
            mistakes: [],
            intended_english: 'I work as a backend developer in Tashkent.',
            better_native_variant: "I'm a backend engineer based in Tashkent.",
            upgrade_reason_uz: "Kasb aytilganda 'work like' emas, 'work as a' yoki 'I'm a' ishlatiladi.",
            alternative_variants: [{ style: 'Tabiiy', english: "I build backend systems in Tashkent." }],
            pinpoint_fixes: [],
            intelligibility_pct: 84,
            accent_influence: 'Past',
            estimated_cefr: 'B2',
            words: [],
            turn_status: 'continue_chat',
            retry_target: '',
            ai_partner_reply: 'Nice! What stack do you mainly build with?',
            next_reply_ideas: [
              { label_localized: 'Javob', english: 'I work mostly with Node.js and PostgreSQL.', level: 'B2' },
            ],
            spoken_feedback_localized: "Kasbingizni 'I am a backend engineer' deb aytish tabiiyroq.",
            native_demo_phrase: 'Nice! What stack do you mainly build with?',
            followup_question_en: 'What stack do you mainly build with?',
          }),
          sessionUuid: 'anon-text',
          latencyMs: 90,
          attempts: [],
        };
      },
    });
    expect(unitRes.providers.analyzer).toBe('text+groq-llama-3.3');
    expect(unitRes.analysis.better_native_variant).toContain('backend engineer');

    const store = new InMemoryTiloraStore();
    const quotaGuard = new QuotaGuard(store, null, { freeAccentTests: 1, freeVoiceSec: 180 });
    const app = await buildApp({
      store,
      quotaGuard,
      generateLlmFn: async () => ({
        provider: 'groq-llama-3.3',
        data: JSON.stringify({
          heard_transcript: 'I work mostly with Node.js.',
          mistakes: [],
          intended_english: 'I work mostly with Node.js.',
          better_native_variant: 'I specialize in Node.js backends.',
          upgrade_reason_uz: 'Kuchliroq B2 ibora.',
          alternative_variants: [],
          pinpoint_fixes: [],
          intelligibility_pct: 90,
          accent_influence: 'Past',
          estimated_cefr: 'B2',
          words: [],
          turn_status: 'continue_chat',
          retry_target: '',
          ai_partner_reply: 'Great! How long have you been using Node.js?',
          next_reply_ideas: [],
          spoken_feedback_localized: 'Juda aniq.',
          native_demo_phrase: 'How long have you been using Node.js?',
          followup_question_en: 'How long have you been using Node.js?',
        }),
        sessionUuid: 'anon-http-text',
        latencyMs: 50,
        attempts: [],
      }),
    });

    const auth = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev',
      payload: { uiLang: 'uz_latn', demoUserNumber: 8888, isPro: false },
    });
    const { token } = auth.json();

    const textTurn = await app.inject({
      method: 'POST',
      url: '/api/v1/coach/live-voice-turn',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        textInput: 'I work mostly with Node.js.',
        activeSpeechSec: 0,
        skipTts: true,
      },
    });
    expect(textTurn.statusCode).toBe(200);
    expect(textTurn.json().quota.voiceSecRemaining).toBe(180);
    expect(textTurn.json().providers.analyzer).toBe('text+groq-llama-3.3');
    expect(textTurn.json().analysis.ai_partner_reply).toContain('Node.js');

    await app.close();
  });
});

describe('A model that does not listen', () => {
  const before = 'Yesterday I go to the bazaar with my mother.';
  const now = 'I like apples the most, but my mother buys pomegranates.';
  const answer = (heard: string, over: object = {}) => ({
    heard_transcript: heard,
    intended_english: heard,
    better_native_variant: heard,
    upgrade_reason_uz: '',
    alternative_variants: [],
    pinpoint_fixes: [],
    intelligibility_pct: 85,
    accent_influence: 'Past',
    estimated_cefr: 'A2',
    words: [],
    mistakes: [],
    turn_status: 'continue_chat',
    retry_target: '',
    spoken_feedback_localized: '',
    ...over,
  });

  /** A turn whose clip says `now`, analysed by a stand-in for Gemini that claims to hear `heard`. */
  const analyse = async (heard: string, withWords = true) => {
    const { env } = await import('../src/config/env.js');
    const { audioProviderCooldown } = await import('../src/integrations/providerCooldown.js');
    audioProviderCooldown.clear();
    const prompts: string[] = [];
    const gemini = createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on('data', (part) => parts.push(part));
      req.on('end', () => {
        prompts.push(JSON.parse(Buffer.concat(parts).toString()).input[0].text);
        res.setHeader('content-type', 'application/json');
        const content = [{ type: 'text', text: JSON.stringify(answer(heard)) }];
        const steps = [{ type: 'model_output', content }];
        res.end(JSON.stringify({ id: 'x', object: 'interaction', status: 'completed', steps }));
      });
    });
    await new Promise<void>((resolve) => gemini.listen(0, '127.0.0.1', resolve));
    const saved = { key: env.GEMINI_API_KEY_DEV, base: process.env.GOOGLE_GEMINI_BASE_URL };
    env.GEMINI_API_KEY_DEV = 'stand-in';
    process.env.GOOGLE_GEMINI_BASE_URL = `http://127.0.0.1:${(gemini.address() as AddressInfo).port}`;
    try {
      const { analysis } = await runDualVoiceCoachTurn({
        audioBuffer: Buffer.from('RIFFclip'),
        mimeType: 'audio/wav',
        targetAccent: 'US',
        uiLang: 'uz_latn',
        skipTts: true,
        analysisOnly: true,
        history: [
          { role: 'user', text: before },
          { role: 'ai', text: 'What did you buy?' },
        ],
        earlier: ['My name is a secret of the talk.'],
        ...(withWords
          ? {
              transcribeFallbackFn: async () => ({
                provider: 'groq-whisper' as const,
                transcript: now,
                latencyMs: 1,
                sessionUuid: 's',
              }),
            }
          : {}),
        llmFallbackFn: async () => ({
          provider: 'groq-llama-3.3',
          data: JSON.stringify(answer(now)),
          sessionUuid: 's',
          latencyMs: 1,
          attempts: [],
        }),
      });
      return { analysis, prompt: prompts[0] };
    } finally {
      env.GEMINI_API_KEY_DEV = saved.key;
      if (saved.base === undefined) delete process.env.GOOGLE_GEMINI_BASE_URL;
      else process.env.GOOGLE_GEMINI_BASE_URL = saved.base;
      gemini.close();
    }
  };

  it('is not believed: its scores belong to an earlier line', async () => {
    const { analysis } = await analyse(before);
    expect(analysis.heard_transcript).toBe(now);
    expect(analysis.intelligibility_pct).toBeNull(); // the words were rated without the voice
  });

  it('is believed when it heard nearly the same', async () => {
    const heard = 'I like apple the most but my mother buy pomegranates';
    const { analysis } = await analyse(heard);
    expect(analysis).toMatchObject({ heard_transcript: heard, intelligibility_pct: 85 });
    expect((await analyse(now, false)).analysis.intelligibility_pct).toBe(85);
  });

  it('cannot read what the learner said before', async () => {
    const { prompt } = await analyse(now);
    expect(prompt).toContain('What did you buy?');
    expect(prompt).not.toContain('bazaar');
    expect(prompt).not.toContain('a secret of the talk');
    expect(prompt).toContain('THE ATTACHED CLIP');
  });
});

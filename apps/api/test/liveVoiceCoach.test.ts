import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildCalibratedLiveVoiceCoachPrompt,
  UZ_L1_CONFUSION_MATRIX,
} from '../src/domain/uzbekAccentCalibration.js';
import { buildApp } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';
import { saveOptInTrainingSample } from '../src/training/datasetCollector.js';

describe('Variant B Dual-Voice Coach & Uzbek Accent Training Pipeline', () => {
  it('builds calibrated Uzbek L1 prompt with all 12 confusion pairs and anti-autocorrection rules', () => {
    expect(UZ_L1_CONFUSION_MATRIX).toHaveLength(12);
    const prompt = buildCalibratedLiveVoiceCoachPrompt({
      expectedText: 'I think this weather is warm.',
      targetAccent: 'US',
      uiLang: 'uz_latn',
    });

    expect(prompt).toContain('NO AUTO-CORRECTION');
    expect(prompt).toContain('think->sink');
    expect(prompt).toContain('Northern Uzbek');
    expect(prompt).toContain('native_demo_phrase');
  });

  it('saves anonymized opt-in training samples without PII into manifest.jsonl', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tilora-train-test-'));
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
      runDualVoiceCoachFn: async ({ sessionUuid }) => ({
        analysis: {
          heard_transcript: 'I sink zis vezer is vorm.',
          intended_english: 'I think this weather is warm.',
          intelligibility_pct: 64,
          accent_influence: "O'rta",
          estimated_cefr: 'B1',
          words: [
            {
              word: 'think',
              score: 45,
              color: 'red',
              uz_rule_id: 1,
              tip_localized: 'Til uchini tishlar orasiga qo‘yib yumshoq havo chiqaring.',
            },
          ],
          spoken_feedback_localized:
            "Yaxshi urinish! Think so'zida s emas, til uchini tishlar orasiga qo'yib yumshoq havo chiqaring.",
          native_demo_phrase: 'Think. I think this weather is warm.',
          followup_question_en: 'Can you try saying that sentence once more?',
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
      }),
    });

    const auth = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev',
      payload: { uiLang: 'uz_latn', demoUserNumber: 777 },
    });
    const { token } = auth.json();

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/coach/live-voice-turn',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        audioBase64: Buffer.from('RIFFinputWAV').toString('base64'),
        mimeType: 'audio/wav',
        expectedText: 'I think this weather is warm.',
        activeSpeechSec: 8,
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.analysis.heard_transcript).toContain('sink');
    expect(body.uzbekFeedbackAudioBase64).toBeTruthy();
    expect(body.englishDemoAudioBase64).toBeTruthy();
    expect(body.providers.feedbackTts).toBe('gemini-3.8-flash-lite-tts');
    expect(body.providers.englishDemoTts).toBe('kokoro-82m');

    await app.close();
  });
});

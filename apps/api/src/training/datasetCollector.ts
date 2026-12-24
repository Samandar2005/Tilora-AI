import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { AccentTarget, UiLang } from '../domain/phonetics.js';
import { sanitizeTextForFreeAi } from '../security/piiFilter.js';

export interface PhonemeErrorTag {
  word: string;
  canonical: string;
  pronounced: string;
  accuracy: number;
}

export interface OptInTrainingSample {
  sampleId: string;
  audioPath: string;
  expectedText: string;
  heardTranscript: string;
  intendedEnglish: string;
  uzRuleIds: number[];
  intelligibilityPct: number;
  spokenFeedbackUz: string;
  nativeDemoPhrase: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
  region?: string;
  cefrLevel?: string;
  sourceDataset?: string;
  license?: string;
  speakerLanguage?: string;
  ipaTranscript?: string;
  phonemeErrors?: PhonemeErrorTag[];
  durationSec?: number;
  createdAtIso: string;
}

/**
 * Layer 2 Data Flywheel: Saves anonymized opt-in Uzbek-accented English clips
 * + coaching labels for Whisper LoRA, wav2vec2 GOP, and Gemini SFT training.
 * Never called unless the user explicitly opted in (`optInConsent === true`).
 */
export async function saveOptInTrainingSample(params: {
  baseDir: string;
  sessionUuid: string;
  audioBuffer: Buffer;
  expectedText: string;
  heardTranscript: string;
  intendedEnglish: string;
  uzRuleIds: number[];
  intelligibilityPct: number;
  spokenFeedbackUz: string;
  nativeDemoPhrase: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
  region?: string;
  cefrLevel?: string;
}): Promise<OptInTrainingSample> {
  const audioDir = resolve(params.baseDir, 'audio');
  await mkdir(audioDir, { recursive: true });

  const fileName = `${params.sessionUuid}.wav`;
  const audioPath = resolve(audioDir, fileName);
  await writeFile(audioPath, params.audioBuffer);

  // Strip any accidental PII from text fields before writing training manifest
  const cleanHeard = sanitizeTextForFreeAi(params.heardTranscript, params.sessionUuid).sanitizedText;
  const cleanIntended = sanitizeTextForFreeAi(params.intendedEnglish, params.sessionUuid).sanitizedText;
  const cleanExpected = sanitizeTextForFreeAi(params.expectedText, params.sessionUuid).sanitizedText;

  const entry: OptInTrainingSample = {
    sampleId: params.sessionUuid,
    audioPath: `audio/${fileName}`,
    expectedText: cleanExpected,
    heardTranscript: cleanHeard,
    intendedEnglish: cleanIntended,
    uzRuleIds: params.uzRuleIds,
    intelligibilityPct: params.intelligibilityPct,
    spokenFeedbackUz: sanitizeTextForFreeAi(params.spokenFeedbackUz, params.sessionUuid).sanitizedText,
    nativeDemoPhrase: sanitizeTextForFreeAi(params.nativeDemoPhrase, params.sessionUuid).sanitizedText,
    targetAccent: params.targetAccent,
    uiLang: params.uiLang,
    region: params.region,
    cefrLevel: params.cefrLevel,
    createdAtIso: new Date().toISOString(),
  };

  const manifestPath = resolve(params.baseDir, 'manifest.jsonl');
  await appendFile(manifestPath, `${JSON.stringify(entry)}\n`, 'utf8');
  return entry;
}

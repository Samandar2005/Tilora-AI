import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { OptInTrainingSample } from '../apps/api/src/training/datasetCollector.js';

/**
 * Exports collected anonymized opt-in Uzbek-accent coaching samples into
 * Google Gemini Supervised Fine-Tuning (SFT) JSONL format.
 */
function main(): void {
  const manifestPath = resolve(process.cwd(), 'training-data', 'manifest.jsonl');
  const outDir = resolve(process.cwd(), 'training', 'outputs');
  const outPath = resolve(outDir, 'gemini_uzbek_coach_sft.jsonl');

  if (!existsSync(manifestPath)) {
    console.log(
      `No training samples found at ${manifestPath}. Enable opt-in consent in Live Coach first.`,
    );
    return;
  }

  const lines = readFileSync(manifestPath, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  mkdirSync(outDir, { recursive: true });
  const sftLines: string[] = [];

  for (const line of lines) {
    const sample = JSON.parse(line) as OptInTrainingSample;
    const userPrompt = `Target: "${sample.expectedText}" | Verbatim heard: "${sample.heardTranscript}" | Rule IDs: [${sample.uzRuleIds.join(', ')}] | Accent: ${sample.targetAccent}`;
    const assistantOutput = JSON.stringify({
      intelligibility_pct: sample.intelligibilityPct,
      spoken_feedback_localized: sample.spokenFeedbackUz,
      native_demo_phrase: sample.nativeDemoPhrase,
    });

    sftLines.push(
      JSON.stringify({
        contents: [
          { role: 'user', parts: [{ text: userPrompt }] },
          { role: 'model', parts: [{ text: assistantOutput }] },
        ],
      }),
    );
  }

  writeFileSync(outPath, `${sftLines.join('\n')}\n`, 'utf8');
  console.log(`Exported ${sftLines.length} Gemini SFT training examples -> ${outPath}`);
}

main();

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { OptInTrainingSample } from '../apps/api/src/training/datasetCollector.js';

function readArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

/**
 * Exports collected anonymized opt-in & bootstrapped Uzbek-accent samples into
 * Google Gemini Supervised Fine-Tuning (SFT) JSONL format.
 */
function main(): void {
  const commercialOnly = process.argv.includes('--commercial-only');
  const manifestPath = resolve(
    process.cwd(),
    readArg('--manifest') ?? resolve('training-data', 'manifest.jsonl'),
  );
  const outDir = resolve(process.cwd(), 'training', 'outputs');
  const defaultOut = commercialOnly
    ? resolve(outDir, 'gemini_uzbek_coach_sft_commercial.jsonl')
    : resolve(outDir, 'gemini_uzbek_coach_sft.jsonl');
  const outPath = resolve(process.cwd(), readArg('--out') ?? defaultOut);

  if (!existsSync(manifestPath)) {
    console.log(
      `No training samples found at ${manifestPath}. Run "npm run training:fetch-datasets" or enable opt-in consent in Live Coach first.`,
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
    if (commercialOnly && sample.license?.toLowerCase().startsWith('cc-by-nc')) {
      continue;
    }

    const extraParts: string[] = [];
    if (sample.speakerLanguage) {
      extraParts.push(`L1: ${sample.speakerLanguage}`);
    }
    if (sample.phonemeErrors && sample.phonemeErrors.length > 0) {
      const gopSummary = sample.phonemeErrors
        .slice(0, 5)
        .map((e) => `${e.word}[${e.canonical}->${e.pronounced}]`)
        .join(', ');
      extraParts.push(`GOP errors: ${gopSummary}`);
    }
    const suffix = extraParts.length > 0 ? ` | ${extraParts.join(' | ')}` : '';
    const userPrompt = `Target: "${sample.expectedText}" | Verbatim heard: "${sample.heardTranscript}" | Rule IDs: [${sample.uzRuleIds.join(', ')}] | Accent: ${sample.targetAccent}${suffix}`;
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

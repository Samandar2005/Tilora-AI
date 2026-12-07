import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { env, getActiveGeminiKey } from '../config/env.js';
import { POC_DIAGNOSTIC_SENTENCES } from '../domain/phonetics.js';
import { analyzeAccent } from '../integrations/accentAnalyzer.js';
import { isAzureF0Configured } from '../integrations/azureF0.js';
import { transcribeWithFallback } from '../integrations/sttRouter.js';
import { synthesizeWithFallback } from '../integrations/ttsRouter.js';
import { generateWithFallback } from '../integrations/zeroBudgetRouter.js';
import { buildPhoneticCoachPrompt, buildRoleplayPrompt } from '../prompts/tiloraPrompts.js';

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  green: '\x1b[32m',
  cyan: '\x1b[36m',
  dim: '\x1b[2m',
};

function colorizeWord(word: string, color: 'red' | 'yellow' | 'green', score: number): string {
  const code = color === 'red' ? ANSI.red : color === 'yellow' ? ANSI.yellow : ANSI.green;
  return `${code}${word}(${score})${ANSI.reset}`;
}

async function verifyTelegramBot(): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) {
    console.log(`${ANSI.yellow}[SKIP] TELEGRAM_BOT_TOKEN kiritilmagan${ANSI.reset}`);
    return;
  }

  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getMe`);
  const data = (await res.json()) as {
    ok: boolean;
    result?: { id: number; username: string; first_name: string };
  };
  if (!data.ok || !data.result) {
    throw new Error('Telegram Bot token tekshiruvidan o‘tmadi');
  }
  console.log(
    `${ANSI.green}[OK] Telegram Bot: @${data.result.username} (id: ${data.result.id}, name: "${data.result.first_name}")${ANSI.reset}`,
  );
}

async function main(): Promise<void> {
  console.log(`${ANSI.bold}${ANSI.cyan}=== TILORA AI v4.0 — 0-BOSQICH ($0 AI PoC) ===${ANSI.reset}\n`);

  const activeGemini = getActiveGeminiKey(env);
  console.log(
    `Active Env: ${env.APP_ENV} | Gemini Role: ${activeGemini.role} | Model: ${env.GEMINI_FLASH_MODEL}`,
  );
  console.log(
    `Configured Providers -> Gemini:${Boolean(activeGemini.key)} | Groq:${Boolean(env.GROQ_API_KEY)} | Cerebras:${Boolean(env.CEREBRAS_API_KEY)} | OpenRouter:${Boolean(env.OPENROUTER_API_KEY)} | Deepgram:${Boolean(env.DEEPGRAM_API_KEY)} | AzureF0:${isAzureF0Configured()}\n`,
  );

  await verifyTelegramBot();

  // 1) Test Prompt #1 (US Dispatch Roleplay)
  console.log(`\n${ANSI.bold}1. LLM Router Test — Prompt #1 (US Dispatch Roleplay)${ANSI.reset}`);
  const roleplay = buildRoleplayPrompt({
    targetAccent: 'US',
    cefrLevel: 'B1',
    scenarioTitle: 'US Freight Rate Negotiation',
    scenarioTasks: 'Negotiate rate from Dallas TX to Atlanta GA from $2,100 up to $2,450.',
    userUtterance: 'Hello, my name is Aziz +998901234567, what is your best rate for this load?',
  });

  const roleplayResult = await generateWithFallback(roleplay.userPrompt, 'en_roleplay', {
    systemInstruction: roleplay.systemInstruction,
    jsonMode: true,
  });
  console.log(
    `${ANSI.green}[OK] Provider: ${roleplayResult.provider} | Latency: ${roleplayResult.latencyMs}ms | AnonUUID: ${roleplayResult.sessionUuid}${ANSI.reset}`,
  );
  console.log(`${ANSI.dim}${roleplayResult.data}${ANSI.reset}`);

  // 2) Test Prompt #3 (Mock Azure JSON -> Top-12 Uzbek Phonetics Coach)
  console.log(`\n${ANSI.bold}2. LLM Router Test — Prompt #3 (12-Xato O'zbekcha Izoh)${ANSI.reset}`);
  const mockAzureJson = {
    NBest: [
      {
        PronunciationAssessment: { AccuracyScore: 68, PronScore: 66 },
        Words: [
          { Word: 'think', PronunciationAssessment: { AccuracyScore: 42 } },
          { Word: 'weather', PronunciationAssessment: { AccuracyScore: 55 } },
          { Word: 'work', PronunciationAssessment: { AccuracyScore: 58 } },
        ],
      },
    ],
  };
  const coachPrompt = buildPhoneticCoachPrompt({
    transcript: 'I think this weather makes work hard.',
    azurePronunciationJson: mockAzureJson,
    uiLang: 'uz_latn',
  });
  const coachResult = await generateWithFallback(coachPrompt.userPrompt, 'uz_feedback', {
    systemInstruction: coachPrompt.systemInstruction,
    jsonMode: true,
  });
  console.log(
    `${ANSI.green}[OK] Provider: ${coachResult.provider} | Latency: ${coachResult.latencyMs}ms${ANSI.reset}`,
  );
  console.log(`${ANSI.dim}${coachResult.data}${ANSI.reset}`);

  // 3) Test TTS -> STT -> Accent Analyzer (RAM-Only end-to-end audio chain)
  console.log(`\n${ANSI.bold}3. End-to-End RAM-Only Audio Chain (TTS -> STT -> Accent X-Ray)${ANSI.reset}`);
  const sampleSentence = POC_DIAGNOSTIC_SENTENCES[0].text;
  const tts = await synthesizeWithFallback({
    text: sampleSentence,
    targetAccent: 'US',
  });
  console.log(
    `${ANSI.green}[OK] TTS (${tts.provider}): ${tts.audioBuffer.byteLength} bytes (${tts.mimeType}) in ${tts.latencyMs}ms${ANSI.reset}`,
  );

  const stt = await transcribeWithFallback({
    audioBuffer: tts.audioBuffer,
    mimeType: tts.mimeType,
  });
  console.log(
    `${ANSI.green}[OK] STT (${stt.provider}) in ${stt.latencyMs}ms:${ANSI.reset} "${stt.transcript}"`,
  );

  const accent = await analyzeAccent({
    audioBuffer: tts.audioBuffer,
    mimeType: tts.mimeType,
    expectedTextOrPrompt: sampleSentence,
    targetAccent: 'US',
    uiLang: 'uz_latn',
  });
  console.log(
    `${ANSI.green}[OK] Accent (${accent.accentProvider}) in ${accent.latencyMs}ms -> ${accent.intelligibility_pct}% | ${accent.estimated_cefr} | Ta'sir: ${accent.accent_influence}${ANSI.reset}`,
  );
  console.log(
    'So‘zlar:',
    accent.words.map((w) => colorizeWord(w.word, w.color, w.score)).join(' '),
  );
  console.log(`Izoh: ${accent.summary_localized}`);

  // 4) Batch-evaluate any user-provided Uzbek audio samples in apps/api/samples/
  const samplesDir = resolve(process.cwd(), 'samples');
  if (existsSync(samplesDir)) {
    const files = readdirSync(samplesDir).filter((f) =>
      ['.wav', '.mp3', '.webm', '.ogg'].includes(extname(f).toLowerCase()),
    );
    if (files.length > 0) {
      console.log(`\n${ANSI.bold}4. Topilgan ${files.length} ta audio namuna tahlili:${ANSI.reset}`);
      for (const file of files) {
        const buf = readFileSync(resolve(samplesDir, file));
        const ext = extname(file).toLowerCase().slice(1);
        const mime = ext === 'mp3' ? 'audio/mp3' : `audio/${ext}`;
        const expected =
          POC_DIAGNOSTIC_SENTENCES[Number.parseInt(file, 10) - 1]?.text ??
          'Please read clearly in English.';
        const res = await analyzeAccent({
          audioBuffer: buf,
          mimeType: mime,
          expectedTextOrPrompt: expected,
          targetAccent: 'US',
          uiLang: 'uz_latn',
        });
        console.log(
          `\n• ${file}: ${res.intelligibility_pct}% (${res.estimated_cefr}, ${res.latencyMs}ms, ${res.accentProvider})`,
        );
        console.log(
          '  ',
          res.words.map((w) => colorizeWord(w.word, w.color, w.score)).join(' '),
        );
      }
    }
  }

  console.log(`\n${ANSI.bold}${ANSI.green}0-Bosqich PoC muvaffaqiyatli yakunlandi!${ANSI.reset}`);
}

main().catch((err) => {
  console.error(`${ANSI.red}PoC xatosi:${ANSI.reset}`, err);
  process.exitCode = 1;
});

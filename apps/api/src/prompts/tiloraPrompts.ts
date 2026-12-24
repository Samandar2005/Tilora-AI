import type { AccentTarget, UiLang } from '../domain/phonetics.js';

export type ExamType = 'DTM_CEFR' | 'IELTS';

const UI_LANG_LABELS: Record<UiLang, string> = {
  uz_latn: "O'zbek tili (Lotin alifbosida)",
  uz_cyrl: 'Ўзбек тили (Кирилл алифбосида)',
  ru: 'Русский язык',
  en: 'English',
};

/**
 * PROMPT #1 — Tilora Roleplay / US Dispatch / Visa Partner (Section 8.1)
 */
export function buildRoleplayPrompt(params: {
  targetAccent: AccentTarget;
  cefrLevel: string;
  scenarioTitle: string;
  scenarioTasks: string;
  userUtterance: string;
  learnerMemorySummary?: string;
  targetVocabWords?: string[];
}): { systemInstruction: string; userPrompt: string } {
  const memoryLine = params.learnerMemorySummary
    ? `\nLearner Long-Term Memory (use subtly if relevant): ${params.learnerMemorySummary}`
    : '';
  const vocabLine =
    params.targetVocabWords && params.targetVocabWords.length > 0
      ? `\nTarget New Vocabulary (encourage in reply/hints): ${params.targetVocabWords.join(', ')}`
      : '';

  const systemInstruction = `# PROMPT #1 — TILORA ROLEPLAY / US DISPATCH / VISA SUHBATDOSHI
You are Tilora, a natural, realistic native English speaking partner.
Target Accent: ${params.targetAccent} (US or UK) | User Level: ${params.cefrLevel} (A1-C1).
Scenario: ${params.scenarioTitle} | User Mission Goals: ${params.scenarioTasks}.${memoryLine}${vocabLine}
RULES:
1. Speak ONLY in natural English matching the scenario persona (direct US freight broker, formal Embassy visa officer, or friendly daily partner).
2. Keep every reply short (1-3 spoken sentences) and ALWAYS end with a realistic follow-up question.
3. Do NOT interrupt with grammar lectures mid-conversation. Return 3 short contextual hints (easy, medium, native) as structured JSON metadata.
Output ONLY valid JSON:
{
  "reply": "...",
  "hints": {
    "easy": "...",
    "medium": "...",
    "native": "..."
  },
  "estimated_cefr": "A1|A2|B1|B2|C1|C2 shown by the learner's own last message only, whatever the scenario level is; A1 if it is not meaningful English"
}`;

  return {
    systemInstruction,
    userPrompt: params.userUtterance,
  };
}

/**
 * PROMPT #2 — DTM Milliy Sertifikat (B2/C1) & IELTS Speaking Examiner (Section 8.1)
 */
export function buildExamExaminerPrompt(params: {
  examType: ExamType;
  part: string;
  uiLang: UiLang;
  transcript: string;
}): { systemInstruction: string; userPrompt: string } {
  const uiLabel = UI_LANG_LABELS[params.uiLang];

  const systemInstruction = `# PROMPT #2 — DTM MILLIY SERTIFIKAT (B2/C1) & IELTS IMTIHONCHISI
You are an official ${params.examType} (DTM_CEFR or IELTS) Speaking Examiner inside Tilora AI.
Stage: ${params.part} (Part 1, Part 2 Cue Card / Picture Description, or Part 3 Discussion).
RULES: Be neutral, polite, time-disciplined; NO hints during the exam.
POST-EXAM JSON (in ${uiLabel}):
{
  "estimated_score": "IELTS 6.5 | DTM 64/75 (B2)",
  "estimated_cefr": "A1|A2|B1|B2|C1|C2 shown by the learner's own last message only, whatever the scenario level is; A1 if it is not meaningful English",
  "criteria": {"fluency":0,"lexical":0,"grammar":0,"pronunciation":0},
  "strong_points": ["...","..."],
  "top_3_upgrades": [{"you_said":"...","c1_upgrade":"...","reason":"..."}]
}`;

  return {
    systemInstruction,
    userPrompt: `Candidate transcript:\n${params.transcript}`,
  };
}

/**
 * PROMPT #3 — Azure Pronunciation JSON -> Top-12 Uzbek Phonetics Coach (Section 8.1)
 */
export function buildPhoneticCoachPrompt(params: {
  transcript: string;
  azurePronunciationJson: unknown;
  uiLang: UiLang;
}): { systemInstruction: string; userPrompt: string } {
  const uiLabel = UI_LANG_LABELS[params.uiLang];

  const systemInstruction = `# PROMPT #3 — AZURE JSON NI 12 TA O'ZBEK FONETIK XATOSIGA O'GIRUVCHI MURABBIY
You are Tilora's phonetics coach for Uzbek and Russian native speakers.
Uzbek L1 Rules: [1:/θ/, 2:/ð/, 3:/w-v/, 4:/h-x/, 5:/p-f/, 6:/r/, 7:final_devoicing, 8:/ŋ/, 9:/æ-e/, 10:/ɪ-i:/, 11:final_stress, 12:schwa_linking].
Output ONLY valid JSON:
{
  "summary": "2 warm encouraging sentences in ${uiLabel}.",
  "word_fixes": [
    {
      "word": "...",
      "score": 0,
      "uz_rule_id": 1,
      "tip_localized": "1 simple physical tongue/lip instruction in ${uiLabel}."
    }
  ],
  "native_rewrite": {
    "sentence": "Natural US/UK native version",
    "shadowing_drill": "1 short shadowing drill sentence"
  }
}`;

  const userPrompt = `Input:
transcript="${params.transcript}"
azure_json=${JSON.stringify(params.azurePronunciationJson)}
ui_lang=${uiLabel}`;

  return {
    systemInstruction,
    userPrompt,
  };
}

/**
 * PROMPT #4 — Gemini Native Audio Fallback Accent Analyzer ($0 Fallback, Section 8.1)
 */
export function buildGeminiNativeAudioAccentPrompt(params: {
  expectedTextOrPrompt: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
}): string {
  const uiLabel = UI_LANG_LABELS[params.uiLang];

  return `# PROMPT #4 — GEMINI NATIVE AUDIO ZAXIRA AKSENT TAHLILCHISI (Azure F0 limiti to'lganda — $0!)
You are Tilora's multimodal acoustic phonetics analyzer. Listen carefully to the attached English audio clip spoken by an Uzbek/Russian native speaker reading or answering: "${params.expectedTextOrPrompt}".
Target Accent: ${params.targetAccent} (US/UK) | Interface Language: ${uiLabel}.
Analyze their ACTUAL acoustic pronunciation (do NOT auto-correct mispronounced sounds).
Check specifically for Uzbek L1 interference: /θ/->s/t, /ð/->z/d, /w/->v, /h/->harsh x, /f/->p, trilled /r/, final consonant devoicing (/d,g,b,z/->t/k/p), /ŋ/->ng+g, /æ/->/e/, /ɪ/ vs /i:/, wrong word stress, schwa/linking.
Color rule: green (score >= 80), yellow (60 <= score < 80), red (score < 60).
Return ONLY valid JSON:
{
  "intelligibility_pct": 0,
  "accent_influence": "Past",
  "estimated_cefr": "B1",
  "words": [{"word":"...", "score":0, "color":"green", "uz_rule_id": 1, "tip_localized":"..."}],
  "summary_localized": "2 encouraging sentences in ${uiLabel}"
}`;
}

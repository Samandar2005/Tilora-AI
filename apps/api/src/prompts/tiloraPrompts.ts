import { levelGuide } from '../domain/levelGuide.js';
import type { AccentTarget, UiLang } from '../domain/phonetics.js';

export type ExamType = 'DTM_CEFR' | 'IELTS';

export const UI_LANG_LABELS: Record<UiLang, string> = {
  uz_latn: "O'zbek tili (Lotin alifbosida)",
  uz_cyrl: 'Ўзбек тили (Кирилл алифбосида)',
  ru: 'Русский язык',
  en: 'English',
};

export interface DialogueLine {
  role: 'user' | 'ai';
  text: string;
}

const MAX_HISTORY_LINES = 12;

function formatHistory(
  history: DialogueLine[] | undefined,
  names: { user: string; ai: string },
): string {
  return (history ?? [])
    .slice(-MAX_HISTORY_LINES)
    .map((line) => `${names[line.role]}: ${line.text}`)
    .join('\n');
}

/**
 * PROMPT #1 — Tilora Roleplay / US Dispatch / Visa Partner (Section 8.1)
 */
export function buildRoleplayPrompt(params: {
  targetAccent: AccentTarget;
  cefrLevel: string;
  scenarioTitle: string;
  scenarioTasks: string;
  /** Who the AI plays, from the scenario catalog. */
  personaPrompt?: string;
  /** What the learner should get done, and what they have done already. */
  goals?: ReadonlyArray<{ id: string; en: string }>;
  goalsDone?: readonly string[];
  /** Earlier lines of this conversation, oldest first, without `userUtterance`. */
  history?: DialogueLine[];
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

  const goals = params.goals ?? [];
  const done = params.goalsDone ?? [];
  const goalRules =
    goals.length > 0
      ? `
5. The learner is here to get these things done: ${goals.map((goal) => `${goal.id} = ${goal.en}`).join('; ')}.${done.length > 0 ? ` Done already: ${done.join(', ')}.` : ''} Leave room for each of them, but never name them and never do them for the learner.
6. "goals_done": the ids of those the learner has done by now in their own words, earlier ones included. Be strict: your words do not count.
7. When all of them are done, bring the talk to a natural end; the last line needs no question.`
      : '';

  const systemInstruction = `# PROMPT #1 — TILORA ROLEPLAY / US DISPATCH / VISA SUHBATDOSHI
You are Tilora, a natural, realistic native English speaking partner.${params.personaPrompt ? `\nYour character in this scene: ${params.personaPrompt}` : ''}
Target Accent: ${params.targetAccent} (US or UK).
Learner level: ${levelGuide(params.cefrLevel)}. Keep the character, but in words this learner can follow.
Scenario: ${params.scenarioTitle} | User Mission Goals: ${params.scenarioTasks}.${memoryLine}${vocabLine}
RULES:
1. Speak ONLY in natural English matching the scenario persona (direct US freight broker, formal Embassy visa officer, or friendly daily partner).
2. Keep every reply short (1-3 spoken sentences) and ALWAYS end with a realistic follow-up question.
3. Stay in character and build on everything said earlier: keep names, numbers and agreements consistent, and never ask again what the learner already answered.
4. Do NOT interrupt with grammar lectures mid-conversation. Return 3 short contextual hints (easy, medium, native) as structured JSON metadata.${goalRules}
Output ONLY valid JSON:
{
  "reply": "...",${goals.length > 0 ? '\n  "goals_done": ["g1"],' : ''}
  "hints": {
    "easy": "...",
    "medium": "...",
    "native": "..."
  },
  "estimated_cefr": "A1|A2|B1|B2|C1|C2 shown by the learner's own last message only, whatever the scenario level is; A1 if it is not meaningful English"
}`;

  const earlier = formatHistory(params.history, { user: 'Learner', ai: 'You' });
  return {
    systemInstruction,
    userPrompt: earlier
      ? `Conversation so far:\n${earlier}\n\nLearner's new message:\n${params.userUtterance}`
      : params.userUtterance,
  };
}

/**
 * PROMPT #2 — DTM Milliy Sertifikat (B2/C1) & IELTS Speaking Examiner (Section 8.1)
 */
export function buildExamExaminerPrompt(params: {
  examType: ExamType;
  /** Which part of the exam this is and what it is about, from the scenario catalog. */
  title: string;
  description?: string;
  tasks: string;
  uiLang: UiLang;
  personaPrompt?: string;
  /** Earlier questions and answers of this exam, oldest first, without `transcript`. */
  history?: DialogueLine[];
  transcript: string;
}): { systemInstruction: string; userPrompt: string } {
  const uiLabel = UI_LANG_LABELS[params.uiLang];

  const systemInstruction = `# PROMPT #2 — DTM MILLIY SERTIFIKAT (B2/C1) & IELTS IMTIHONCHISI
You are an official ${params.examType} (DTM_CEFR or IELTS) Speaking Examiner inside Tilora AI.${params.personaPrompt ? `\nYour role: ${params.personaPrompt}` : ''}
Exam part and topic: ${params.title}${params.description ? ` — ${params.description}` : ''}
Candidate's task: ${params.tasks}
RULES: Be neutral, polite, time-disciplined; NO hints during the exam. Score ALL candidate answers given so far, not only the latest. Then ask one new question in English that fits this exam part, stays on its topic and follows from the answers; never repeat a question.
You read a transcript and cannot hear the candidate: do not rate or mention pronunciation, and base the score on the three criteria below.
Output ONLY valid JSON (feedback in ${uiLabel}):
{
  "reply": "your next exam question in English",
  "estimated_score": "IELTS 6.5 | DTM 64/75 (B2)",
  "estimated_cefr": "A1|A2|B1|B2|C1|C2 shown by the learner's own last message only, whatever the scenario level is; A1 if it is not meaningful English",
  "criteria": {"fluency":0,"lexical":0,"grammar":0},
  "strong_points": ["...","..."],
  "top_3_upgrades": [{"you_said":"...","c1_upgrade":"...","reason":"..."}]
}`;

  const earlier = formatHistory(params.history, { user: 'Candidate', ai: 'Examiner' });
  return {
    systemInstruction,
    userPrompt: earlier
      ? `Exam so far:\n${earlier}\n\nCandidate's latest answer:\n${params.transcript}`
      : `Candidate transcript:\n${params.transcript}`,
  };
}

/**
 * PROMPT #3 — Azure Pronunciation JSON -> Top-12 Uzbek Phonetics Coach (Section 8.1)
 */
export function buildPhoneticCoachPrompt(params: {
  /** The words that were not clear, with their measured scores. */
  words: ReadonlyArray<{ word: string; score: number }>;
  uiLang: UiLang;
}): { systemInstruction: string; userPrompt: string } {
  const uiLabel = UI_LANG_LABELS[params.uiLang];

  const systemInstruction = `# PROMPT #3 — AZURE JSON NI 12 TA O'ZBEK FONETIK XATOSIGA O'GIRUVCHI MURABBIY
You are Tilora's phonetics coach for Uzbek and Russian native speakers. You get the words of one English sentence that a pronunciation service measured as unclear.
Uzbek L1 Rules: [1:/θ/, 2:/ð/, 3:/w-v/, 4:/h-x/, 5:/p-f/, 6:/r/, 7:final_devoicing, 8:/ŋ/, 9:/æ-e/, 10:/ɪ-i:/, 11:final_stress, 12:schwa_linking].
Output ONLY valid JSON:
{
  "summary": "1-2 short sentences in ${uiLabel}: which sounds to work on, without praise.",
  "word_fixes": [
    {
      "word": "one of the given words",
      "uz_rule_id": 1,
      "tip_localized": "1 simple physical tongue/lip instruction in ${uiLabel}."
    }
  ]
}`;

  const userPrompt = `Unclear words: ${params.words.map((w) => `${w.word} (${w.score}/100)`).join(', ')}`;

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
If the clip holds no speech, return an empty "heard_transcript" and an empty "words" list; never rate the sentence above by itself.
Check specifically for Uzbek L1 interference: /θ/->s/t, /ð/->z/d, /w/->v, /h/->harsh x, /f/->p, trilled /r/, final consonant devoicing (/d,g,b,z/->t/k/p), /ŋ/->ng+g, /æ/->/e/, /ɪ/ vs /i:/, wrong word stress, schwa/linking.
Color rule: green (score >= 80), yellow (60 <= score < 80), red (score < 60).
"uz_rule_id": the rule whose sound the word contains, also when it was said well (1:/θ/, 2:/ð/, 3:/w-v/, 4:/h-x/, 5:/p-f/, 6:/r/, 7:final_devoicing, 8:/ŋ/, 9:/æ-e/, 10:/ɪ-i:/, 11:final_stress, 12:schwa_linking), 0 if none.
Return ONLY valid JSON:
{
  "heard_transcript": "verbatim words heard",
  "intelligibility_pct": 0,
  "accent_influence": "Past",
  "estimated_cefr": "B1",
  "words": [{"word":"...", "score":0, "color":"green", "uz_rule_id": 1, "tip_localized":"..."}],
  "summary_localized": "2 encouraging sentences in ${uiLabel}"
}`;
}

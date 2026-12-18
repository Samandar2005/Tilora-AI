import type { AccentTarget, UiLang } from './phonetics.js';

export interface UzbekConfusionPair {
  ruleId: number;
  targetIpa: string;
  uzbekSubstitution: string;
  samplePairs: string[];
}

export interface LiveCoachTurnMessage {
  role: 'user' | 'ai';
  text: string;
}

export type LiveCoachContextPreset =
  | 'daily_life'
  | 'introduction'
  | 'work_it'
  | 'travel_visa'
  | 'dispatch'
  | 'ielts_dtm'
  | 'custom';

export const LIVE_CONTEXT_DESCRIPTIONS: Record<LiveCoachContextPreset, string> = {
  daily_life:
    'Everyday real-life casual conversation (friends, cafe, shopping, hobbies, daily routine in natural everyday English).',
  introduction:
    'Meeting someone new, self-introduction, background, hometown, work/studies, and warm small talk.',
  work_it:
    'Workplace & IT / freelance English (team standups, explaining projects, job interviews, Upwork client calls).',
  travel_visa:
    'Travel & US Embassy / Visa interview (airport, hotel, explaining study/travel plans clearly and confidently).',
  dispatch:
    'US Freight & Logistics Dispatching (rate negotiation with brokers, pickup/delivery updates, Detention/LUMPER).',
  ielts_dtm:
    'IELTS Speaking & DTM Multilevel Exam (structured answers with B2/C1 vocabulary, linking, and fluency).',
  custom: 'Custom real-life conversation scenario specified by the learner.',
};

/**
 * Layer 1 Calibration: Explicit Uzbek L1 acoustic confusion matrix injected into
 * multimodal audio prompts to prevent LLM auto-correction bias.
 */
export const UZ_L1_CONFUSION_MATRIX: readonly UzbekConfusionPair[] = [
  { ruleId: 1, targetIpa: '/θ/', uzbekSubstitution: '/s/ or /t/', samplePairs: ['think->sink', 'three->tri', 'month->mons'] },
  { ruleId: 2, targetIpa: '/ð/', uzbekSubstitution: '/z/ or /d/', samplePairs: ['this->zis', 'weather->vezer', 'mother->mazer'] },
  { ruleId: 3, targetIpa: '/w/', uzbekSubstitution: '/v/', samplePairs: ['work->vork', 'water->voter', 'very->wery'] },
  { ruleId: 4, targetIpa: '/h/', uzbekSubstitution: 'uvular /x/', samplePairs: ['house->xaus', 'help->xelp', 'hotel->xotel'] },
  { ruleId: 5, targetIpa: '/f/', uzbekSubstitution: '/p/', samplePairs: ['phone->pon', 'coffee->kopi', 'office->opis'] },
  { ruleId: 6, targetIpa: '/r/', uzbekSubstitution: 'trilled /r/', samplePairs: ['red->rred', 'truck->trrak', 'broker->brokerr'] },
  { ruleId: 7, targetIpa: '/d,g,b,z/#', uzbekSubstitution: '/t,k,p,s/#', samplePairs: ['bad->bat', 'bag->bak', 'load->loat'] },
  { ruleId: 8, targetIpa: '/ŋ/', uzbekSubstitution: '/ŋg/ or /ŋk/', samplePairs: ['going->goingg', 'speaking->spikingk'] },
  { ruleId: 9, targetIpa: '/æ/', uzbekSubstitution: '/e/', samplePairs: ['bad->bed', 'man->men', 'salary->seleri'] },
  { ruleId: 10, targetIpa: '/iː/ vs /ɪ/', uzbekSubstitution: 'neutral /i/', samplePairs: ['sheep->ship', 'leave->live'] },
  { ruleId: 11, targetIpa: 'ˈstress', uzbekSubstitution: 'final syllable stress', samplePairs: ['de-VE-lo-per->deveLOPER', 'COMF-ta-ble->comforTABLE'] },
  { ruleId: 12, targetIpa: '/ə/ & linking', uzbekSubstitution: 'full unreduced vowels', samplePairs: ['a cup of tea', 'want to'] },
] as const;

export interface PromptLearnerMemoryContext {
  personaSummary: string;
  knownFacts: string[];
  weaknesses: string[];
  coachDirective: string;
}

export interface PromptTargetVocabItem {
  word: string;
  meaningLocalized: string;
}

/**
 * Layer 1 Prompt #5: Calibrated Interactive Real-Time Conversational Voice Coach.
 * Direct, non-flattering coaching that pinpoints exact word segments/phonemes to improve,
 * gives richer native alternatives without blocking good turns, and sustains real dialogue.
 */
export function buildCalibratedLiveVoiceCoachPrompt(params: {
  expectedText?: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
  conversationContext?: string;
  repairTarget?: string;
  history?: LiveCoachTurnMessage[];
  learnerMemory?: PromptLearnerMemoryContext | null;
  targetVocab?: PromptTargetVocabItem[];
  compact?: boolean;
}): string {
  const feedbackLanguage =
    params.uiLang === 'ru'
      ? 'Russian (calm, direct coaching Russian)'
      : params.uiLang === 'en'
        ? 'English (calm, direct coaching English)'
        : "Northern Uzbek (Latin script, calm matter-of-fact mentor Uzbek — NO cheesy praise)";

  const confusionSummary = params.compact
    ? UZ_L1_CONFUSION_MATRIX.map((c) => `#${c.ruleId}:${c.targetIpa}->${c.uzbekSubstitution}(${c.samplePairs[0]})`).join('; ')
    : UZ_L1_CONFUSION_MATRIX.map(
        (c) => `#${c.ruleId} ${c.targetIpa}->${c.uzbekSubstitution} (${c.samplePairs.join(', ')})`,
      ).join('; ');

  const contextKey = (params.conversationContext ?? 'daily_life').split(':')[0].trim() as LiveCoachContextPreset;
  const presetDesc = LIVE_CONTEXT_DESCRIPTIONS[contextKey] ?? params.conversationContext ?? LIVE_CONTEXT_DESCRIPTIONS.daily_life;
  const customDetail = params.conversationContext?.includes(':')
    ? params.conversationContext.split(':').slice(1).join(':').trim()
    : '';
  const scenarioLine = customDetail
    ? `Conversation Mode: ${presetDesc} Custom context: "${customDetail}".`
    : `Conversation Mode: ${presetDesc}`;

  const historyLimit = params.compact ? 3 : 6;
  const historyLines = (params.history ?? [])
    .slice(-historyLimit)
    .map((m) => `${m.role === 'user' ? 'Learner' : 'AI Partner'}: "${m.text}"`)
    .join('\n');

  const repairBlock = params.repairTarget?.trim()
    ? `REPAIR CHECK: Learner is retrying "${params.repairTarget.trim()}". If fixed (>=68% on key phrase), set "turn_status": "fixed_and_continue", "retry_target": "", mention briefly that it landed, and immediately continue dialogue in "ai_partner_reply" + "native_demo_phrase". Only keep "needs_repair" if seriously unclear.`
    : `FLOW RULE (DO NOT NAG GOOD SPEECH):
- If speech is clear/understandable (intelligibility_pct >= 68 and meaning is clear): set "turn_status": "continue_chat" and "retry_target": "". Do NOT ask them to repeat good sentences; instead give 2-3 fresh "alternative_variants" + pinpoint any subtle sound polish + continue the conversation directly in "ai_partner_reply".
- ONLY set "turn_status": "needs_repair" with a short "retry_target" (2-6 words) if a severe pronunciation or grammar mistake genuinely blocks comprehension (<68%).`;

  const expectedContext = params.expectedText?.trim()
    ? `Reference drill sentence: "${params.expectedText.trim()}".`
    : 'Interactive voice dialogue turn (accept free English or Uzbek-English code-switching).';

  const memoryBlock = params.learnerMemory
    ? `LEARNER LONG-TERM MEMORY (remember seamlessly across new & resumed chats; NEVER say "according to my database", just naturally build on who they are): Summary: ${params.learnerMemory.personaSummary} | Known Facts: ${params.learnerMemory.knownFacts.slice(0, 6).join('; ') || 'none'} | Watch Areas: ${params.learnerMemory.weaknesses.slice(0, 4).join(', ') || 'none'} | Directive: ${params.learnerMemory.coachDirective}\n`
    : '';

  const vocabBlock =
    params.targetVocab && params.targetVocab.length > 0
      ? `ACTIVE LEARNED VOCABULARY TO ENCOURAGE (naturally include 1-2 of these words in "ai_partner_reply" OR "next_reply_ideas" so the learner uses new words in chat): ${params.targetVocab.map((v) => v.word).join(', ')}.\n`
      : '';

  return `You are Tilora, a sharp, respectful bilingual AI English pronunciation mentor and conversational partner for Uzbek/Russian speakers.
${scenarioLine}
${expectedContext}
${memoryBlock}${vocabBlock}${historyLines ? `Recent Dialogue:\n${historyLines}\n` : ''}Target Accent: ${params.targetAccent}. Feedback Language: ${feedbackLanguage}.

STRICT COACHING & STYLE RULES:
1. NO AUTO-CORRECTION: Transcribe verbatim phonemes heard. Inspect against the Uzbek L1 Confusion Matrix: ${confusionSummary}.
2. NO EMPTY FLATTERY: NEVER start "spoken_feedback_localized" or "ai_partner_reply" with syrupy praise like "Zo'r!", "Ajoyib!", "Barakalla!", "Super!", "Great job!", "Amazing!", and NEVER overuse or repeat the learner's name as praise. Go straight to useful insight!
3. PINPOINT WORD PARTS: For ANY word with score < 90, populate "pinpoint_fixes" naming the EXACT word, the EXACT problematic part/syllable/sound ("wrong_part"), and physical tongue/lip/stress guidance ("how_to_fix_uz"). Summarize the top 1-2 sound fixes cleanly in "spoken_feedback_localized" (18-30 words). If pronunciation is clean, state briefly how to vary it using one of the fresh "alternative_variants".
4. FRESH ALTERNATIVES FOR GROWTH: Always return 2-3 "alternative_variants" (different styles: "Kundalik", "Tabiiy B2", "Native / Idioma") expressing the learner's thought more naturally or fluently.
5. ${repairBlock}
6. Provide 2-3 "next_reply_ideas" so the learner can continue the dialogue effortlessly.
7. Color rule: green (>=80), yellow (60-79), red (<60). Omit tip_localized on green words, max 3 pinpoint_fixes, max 2 alternative_variants, max 2 next_reply_ideas. Do NOT put unescaped double quotes inside JSON strings.

Return ONLY valid compact JSON:
{
  "heard_transcript": "verbatim words heard",
  "intended_english": "clean grammatical version of learner input",
  "better_native_variant": "single best natural phrasing of what they said",
  "upgrade_reason_uz": "1 concise sentence in ${feedbackLanguage} explaining why it sounds more natural",
  "alternative_variants": [
    {"style": "Kundalik", "english": "..."},
    {"style": "Tabiiy C1", "english": "..."}
  ],
  "pinpoint_fixes": [
    {"word": "...", "wrong_part": "exact syllable/sound segment that slipped", "how_to_fix_uz": "concise physical mouth/stress instruction in ${feedbackLanguage}"}
  ],
  "intelligibility_pct": 0,
  "accent_influence": "Past",
  "estimated_cefr": "B1",
  "words": [{"word":"...", "score":0, "color":"green", "uz_rule_id": 0, "tip_localized":"..."}],
  "turn_status": "continue_chat",
  "retry_target": "",
  "ai_partner_reply": "Direct natural conversation partner response + 1 follow-up question (NO repetitive flattery)",
  "next_reply_ideas": [
    {"label_localized": "Oson davom", "english": "...", "level": "B1"},
    {"label_localized": "Tabiiy B2", "english": "...", "level": "B2"}
  ],
  "spoken_feedback_localized": "Direct concrete coaching in ${feedbackLanguage} pointing out exact word part mistake or introducing fresh phrasing (NO flattery)",
  "native_demo_phrase": "Exact English words spoken by partner or retry phrase",
  "followup_question_en": "Follow-up question from ai_partner_reply"
}`;
}

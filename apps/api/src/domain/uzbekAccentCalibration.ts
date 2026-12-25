import { RULE_FIELD } from './grammarRules.js';
import { normalizeCefrLevel } from './cefrProgress.js';
import { levelAbove, levelGuide } from './levelGuide.js';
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
  /** Coming and recent events: "job interview (tomorrow)". */
  agenda?: string[];
}

export interface PromptTargetVocabItem {
  word: string;
  meaningLocalized: string;
}

/**
 * Layer 1 Prompt #5: Calibrated Interactive Real-Time Conversational Voice Coach.
 * Direct, non-flattering coaching that pinpoints exact word segments/phonemes to improve,
 * gives richer native alternatives without blocking good turns, and sustains real dialogue.
 *
 * With `textOnly` the model gets words instead of a voice (typed, or written down by speech
 * recognition), so it coaches the language and is not asked for anything about pronunciation.
 */
export function buildCalibratedLiveVoiceCoachPrompt(params: {
  expectedText?: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
  cefrLevel: string;
  conversationContext?: string;
  repairTarget?: string;
  /** The latest lines of the talk, oldest first. */
  history?: LiveCoachTurnMessage[];
  /** What the learner said before `history`, in short form. */
  earlier?: string[];
  learnerMemory?: PromptLearnerMemoryContext | null;
  targetVocab?: PromptTargetVocabItem[];
  textOnly?: boolean;
  /** The partner has answered already: only the language of this message is looked at. */
  analysisOnly?: boolean;
  /** What the partner's last question was meant to make the learner use. */
  practised?: string;
}): string {
  const { textOnly = false, analysisOnly = false } = params;
  const level = normalizeCefrLevel(params.cefrLevel);
  const feedbackLanguage =
    params.uiLang === 'ru'
      ? 'Russian (calm, direct coaching Russian)'
      : params.uiLang === 'en'
        ? 'English (calm, direct coaching English)'
        : "Northern Uzbek (Latin script, calm matter-of-fact mentor Uzbek — NO cheesy praise)";

  const contextKey = (params.conversationContext ?? 'daily_life').split(':')[0].trim() as LiveCoachContextPreset;
  const presetDesc = LIVE_CONTEXT_DESCRIPTIONS[contextKey] ?? params.conversationContext ?? LIVE_CONTEXT_DESCRIPTIONS.daily_life;
  const customDetail = params.conversationContext?.includes(':')
    ? params.conversationContext.split(':').slice(1).join(':').trim()
    : '';
  const scenarioLine = customDetail
    ? `Conversation Mode: ${presetDesc} Custom context: "${customDetail}".`
    : `Conversation Mode: ${presetDesc}`;

  // A model that hears a clip tends to write down the learner's line it can read instead. Whoever only
  // looks at the language of the clip gets the partner's side of the talk.
  const isListening = !textOnly && analysisOnly;
  const historyLines = (params.history ?? [])
    .filter((m) => !isListening || m.role === 'ai')
    .map((m) => `${m.role === 'user' ? 'Learner' : 'AI Partner'}: "${m.text}"`)
    .join('\n');
  const earlierLine = params.earlier?.length && !isListening
    ? `Earlier in this talk the learner said: ${params.earlier.map((text) => `"${text}"`).join('; ')}\n`
    : '';

  const repairTarget = params.repairTarget?.trim();
  const calmRepairBlock = repairTarget
    ? `REPAIR CHECK: The learner was asked to say "${repairTarget}" again. If this message is that phrase and it is right now${textOnly ? '' : ' (>=68%)'}, set "turn_status": "fixed_and_continue" and "retry_target": "". If it is that phrase and still seriously unclear, set "needs_repair". If the learner simply went on with the talk, set "continue_chat".`
    : `FLOW RULE (DO NOT NAG GOOD SPEECH): set "turn_status": "continue_chat" and "retry_target": "". ONLY set "needs_repair" with a short "retry_target" (2-6 words) if a severe ${textOnly ? 'grammar or word mistake' : 'pronunciation or grammar mistake (<68%)'} genuinely blocks comprehension.`;
  const repairBlock = analysisOnly
    ? calmRepairBlock
    : repairTarget
    ? `REPAIR CHECK: Learner is retrying "${repairTarget}". If ${textOnly ? 'the words are right now' : 'fixed (>=68% on key phrase)'}, set "turn_status": "fixed_and_continue", "retry_target": "", mention briefly that it landed, and immediately continue dialogue in "ai_partner_reply" + "native_demo_phrase". Only keep "needs_repair" if seriously unclear.`
    : `FLOW RULE (DO NOT NAG GOOD SPEECH):
- If the meaning is clear${textOnly ? '' : ' and speech is understandable (intelligibility_pct >= 68)'}: set "turn_status": "continue_chat" and "retry_target": "". Do NOT ask them to repeat good sentences; instead give 2-3 fresh "alternative_variants"${textOnly ? '' : ' + pinpoint any subtle sound polish'} + continue the conversation directly in "ai_partner_reply".
- ONLY set "turn_status": "needs_repair" with a short "retry_target" (2-6 words) if a severe ${textOnly ? 'grammar or word mistake genuinely blocks comprehension' : 'pronunciation or grammar mistake genuinely blocks comprehension (<68%)'}.`;

  const expectedContext = params.expectedText?.trim()
    ? `Reference drill sentence: "${params.expectedText.trim()}".`
    : 'Interactive dialogue turn (accept free English or Uzbek-English code-switching).';

  const memoryBlock = params.learnerMemory
    ? `LEARNER LONG-TERM MEMORY (remember seamlessly across new & resumed chats; NEVER say "according to my database", just naturally build on who they are): Summary: ${params.learnerMemory.personaSummary} | Known Facts: ${params.learnerMemory.knownFacts.slice(0, 6).join('; ') || 'none'} | Watch Areas: ${params.learnerMemory.weaknesses.slice(0, 4).join(', ') || 'none'} | Directive: ${params.learnerMemory.coachDirective}\n`
    : '';

  const vocabBlock =
    params.targetVocab && params.targetVocab.length > 0
      ? `ACTIVE LEARNED VOCABULARY TO ENCOURAGE (naturally include 1-2 of these words in "ai_partner_reply" OR "next_reply_ideas" so the learner uses new words in chat): ${params.targetVocab.map((v) => v.word).join(', ')}.\n`
      : '';

  const listenRule = textOnly
    ? `TEXT ONLY: You got the words, not the voice, so you know nothing about how they sounded. NEVER mention pronunciation, accent, stress or sounds anywhere.`
    : `NO AUTO-CORRECTION: Transcribe verbatim phonemes heard. Inspect against the Uzbek L1 Confusion Matrix: ${UZ_L1_CONFUSION_MATRIX.map(
        (c) => `#${c.ruleId} ${c.targetIpa}->${c.uzbekSubstitution} (${c.samplePairs.join(', ')})`,
      ).join('; ')}.`;
  const adviceRule = textOnly
    ? `CORRECT THE LANGUAGE: In "spoken_feedback_localized" explain the single most useful grammar or word-choice fix (18-30 words). If there is no mistake, state briefly how to vary the sentence using one of the fresh "alternative_variants".`
    : `PINPOINT WORD PARTS: For ANY word with score < 90, populate "pinpoint_fixes" naming the EXACT word, the EXACT problematic part/syllable/sound ("wrong_part"), and physical tongue/lip/stress guidance ("how_to_fix_uz"). Summarize the top 1-2 sound fixes cleanly in "spoken_feedback_localized" (18-30 words). If pronunciation is clean, state briefly how to vary it using one of the fresh "alternative_variants".`;
  const limitsRule = textOnly
    ? `Max 2 alternative_variants, max 2 next_reply_ideas.`
    : `Color rule: green (>=80), yellow (60-79), red (<60). In "words", "uz_rule_id" is the number of the matrix sound the word contains, also when it was said well, or 0 if it has none. Scores, tips and "pinpoint_fixes" are about sounds only: a clearly said word in a wrong form ("go" for "went", "buyed") keeps its high score, and grammar belongs to "mistakes". Omit tip_localized on green words, max 3 pinpoint_fixes, max 2 alternative_variants, max 2 next_reply_ideas.`;
  const voiceFields = textOnly
    ? ''
    : `
  "pinpoint_fixes": [
    {"word": "...", "wrong_part": "exact syllable/sound segment that slipped", "how_to_fix_uz": "concise physical mouth/stress instruction in ${feedbackLanguage}"}
  ],
  "intelligibility_pct": 0,
  "accent_influence": "Past",
  "words": [{"word":"...", "score":0, "color":"green", "uz_rule_id": 0, "tip_localized":"..."}],`;

  const transcriptField = textOnly
    ? ''
    : `
  "heard_transcript": "verbatim words heard, or an empty string when nobody speaks",`;

  return `You are Tilora, a sharp, respectful bilingual AI English ${textOnly ? 'language' : 'pronunciation'} mentor and conversational partner for Uzbek/Russian speakers.
${scenarioLine}
${expectedContext}
Learner level: ${levelGuide(level)}. "ai_partner_reply" and the first of "next_reply_ideas" stay at this level; the second idea may be one level higher.
${memoryBlock}${vocabBlock}${earlierLine}${historyLines ? `Recent Dialogue:\n${historyLines}\n` : ''}${textOnly ? '' : 'THE ATTACHED CLIP is what the learner says now, after all lines above. Transcribe and rate only the clip; none of those lines is in it.\n'}Target Accent: ${params.targetAccent}. Feedback Language: ${feedbackLanguage}.

STRICT COACHING & STYLE RULES:
1. ${listenRule}
2. NO EMPTY FLATTERY: NEVER start "spoken_feedback_localized" or "ai_partner_reply" with syrupy praise like "Zo'r!", "Ajoyib!", "Barakalla!", "Super!", "Great job!", "Amazing!", and NEVER overuse or repeat the learner's name as praise. Go straight to useful insight!
3. ${adviceRule}
4. FRESH ALTERNATIVES FOR GROWTH: Always return 2-3 "alternative_variants" (different styles: "Kundalik", "Tabiiy B2", "Native / Idioma") expressing the learner's thought more naturally or fluently.
5. ${repairBlock}
6. ${analysisOnly ? 'YOU ARE NOT IN THE TALK: the conversation partner has already answered. Look only at the language of this one message; the earlier lines are there to understand it.' : 'REMEMBER THIS TALK: Build on what was said earlier, keep names and facts consistent, and never ask again what the learner already answered. Provide 2-3 "next_reply_ideas" so the learner can continue the dialogue effortlessly.'}
7. "estimated_cefr" rates only the English of this one message. It may be above or below the learner level given above; do not copy it.
8. "mistakes": 0-2 real grammar or word-choice mistakes of this message, the most useful first. "said" is copied word for word from the learner (2-8 words), "correct" is the same piece put right, "why" is one short sentence in ${feedbackLanguage}. Natural spoken English, accent and missing punctuation are not mistakes: then return []. ${RULE_FIELD} "hint" is one short sentence in ${feedbackLanguage} that makes the learner find the mistake on their own: name what to think of, never the right words.
9. ${limitsRule} Do NOT put unescaped double quotes inside JSON strings.${params.practised ? `
10. The partner's last question gave the learner a reason to use ${params.practised}. "practised" is "right" if this message uses it correctly, "wrong" if it was needed and is wrong, "none" if it was not used.` : ''}

Return ONLY valid compact JSON:
{${transcriptField}
  "intended_english": "clean grammatical version of learner input",
  "better_native_variant": "single best natural phrasing of what they said",
  "upgrade_reason_uz": "1 concise sentence in ${feedbackLanguage} explaining why it sounds more natural",
  "alternative_variants": [
    {"style": "Kundalik", "english": "..."},
    {"style": "Tabiiy C1", "english": "..."}
  ],${voiceFields}
  "mistakes": [{"said":"...","correct":"...","why":"...","kind":"grammar|word","rule":"...","hint":"..."}],${params.practised ? `
  "practised": "right|wrong|none",` : ''}
  "estimated_cefr": "A1|A2|B1|B2|C1|C2",
  "turn_status": "continue_chat",
  "retry_target": "",${analysisOnly ? '' : `
  "ai_partner_reply": "Direct natural conversation partner response + 1 follow-up question (NO repetitive flattery)",
  "next_reply_ideas": [
    {"label_localized": "Oson davom", "english": "...", "level": "${level}"},
    {"label_localized": "Tabiiyroq", "english": "...", "level": "${levelAbove(level)}"}
  ],`}
  "spoken_feedback_localized": "Direct concrete coaching in ${feedbackLanguage} ${textOnly ? 'fixing the grammar or wording' : 'pointing out exact word part mistake'} or introducing fresh phrasing (NO flattery)"${analysisOnly ? '' : `,
  "native_demo_phrase": "Exact English words spoken by partner or retry phrase",
  "followup_question_en": "Follow-up question from ai_partner_reply"`}
}`;
}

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

/**
 * Layer 1 Prompt #5: Calibrated Interactive Real-Time Conversational Voice Coach.
 * Combines:
 * - Verbatim Uzbek-L1 acoustic scoring (no auto-correction bias)
 * - Natural phrasing upgrade ("better_native_variant") for real learner growth
 * - Repair-then-continue dialogue flow: if learner makes a blocking mistake, prompt retry;
 *   once fixed (or when speech is clear), celebrate briefly and continue the real conversation!
 */
export function buildCalibratedLiveVoiceCoachPrompt(params: {
  expectedText?: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
  conversationContext?: string;
  repairTarget?: string;
  history?: LiveCoachTurnMessage[];
}): string {
  const feedbackLanguage =
    params.uiLang === 'ru'
      ? 'Russian (natural conversational Russian)'
      : params.uiLang === 'en'
        ? 'English (clear friendly coaching English)'
        : "Northern Uzbek (Latin script, warm natural spoken Uzbek like a real Tashkent English teacher — e.g. 'Barakalla! Lekin...')";

  const confusionSummary = UZ_L1_CONFUSION_MATRIX.map(
    (c) => `#${c.ruleId} ${c.targetIpa}->${c.uzbekSubstitution} (${c.samplePairs.join(', ')})`,
  ).join('; ');

  const contextKey = (params.conversationContext ?? 'daily_life').split(':')[0].trim() as LiveCoachContextPreset;
  const presetDesc = LIVE_CONTEXT_DESCRIPTIONS[contextKey] ?? params.conversationContext ?? LIVE_CONTEXT_DESCRIPTIONS.daily_life;
  const customDetail = params.conversationContext?.includes(':')
    ? params.conversationContext.split(':').slice(1).join(':').trim()
    : '';
  const scenarioLine = customDetail
    ? `Conversation Mode: ${presetDesc} Custom user goal: "${customDetail}".`
    : `Conversation Mode: ${presetDesc}`;

  const historyLines = (params.history ?? [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Learner' : 'AI Partner'}: "${m.text}"`)
    .join('\n');

  const repairBlock = params.repairTarget?.trim()
    ? `REPAIR CHECK IN PROGRESS:
The learner was previously asked to fix and repeat: "${params.repairTarget.trim()}".
- Evaluate THIS new audio carefully against "${params.repairTarget.trim()}".
- If they pronounced it much better / fixed the key mistake (intelligibility >= 68% on the fixed part), set:
  - "turn_status": "fixed_and_continue"
  - "retry_target": ""
  - Celebrate warmly in "spoken_feedback_localized" (e.g. "Barakalla! Endi to'g'ri chiqdi. Keling suhbatni davom ettiramiz:")
  - Continue the real conversation in "ai_partner_reply" reacting to the earlier conversation history and asking the next engaging follow-up question!
  - Put "ai_partner_reply" into "native_demo_phrase" so the English voice speaks as their conversation partner.
- Only keep "turn_status": "needs_repair" if the exact target error is still clearly broken.`
    : `CONVERSATION REPAIR & CONTINUE FLOW:
- If there is a clear pronunciation or grammar blocker (e.g. intelligibility_pct < 76 OR strong Uzbek-L1 error on a key word OR broken grammar like "work like programmer"):
  - Set "turn_status": "needs_repair"
  - Set "retry_target" to a SHORT repeatable corrected phrase (2-7 words, e.g. "I work as a developer" or "I think this helps").
  - In "spoken_feedback_localized" (${feedbackLanguage}): react warmly to what they meant, explain the top 1-2 fixes concisely (<45 words), share the better phrasing, and invite them to repeat "retry_target" so we can continue the chat.
  - Set "native_demo_phrase" to the crisp ${params.targetAccent} pronunciation of "retry_target" for them to repeat!
  - Still prepare "ai_partner_reply" & "next_reply_ideas" as a preview of where the chat goes next.
- If speech is understandable and accurate enough (intelligibility_pct >= 76 and no severe blocker):
  - Set "turn_status": "continue_chat"
  - Set "retry_target": ""
  - In "spoken_feedback_localized" (${feedbackLanguage}): brief praise + share "better_native_variant" naturally ("Yaxshiroq tabiiy variant: ... Endi suhbatdosh javobini tinglang:").
  - In "ai_partner_reply" (${params.targetAccent} English): respond naturally as an engaging human conversation partner directly to what the learner said (names, facts, context!) and end with ONE natural follow-up question.
  - Put "ai_partner_reply" into "native_demo_phrase" so Voice 2 speaks the live conversation reply directly!`;

  const expectedContext = params.expectedText?.trim()
    ? `Reference drill sentence (optional): "${params.expectedText.trim()}".`
    : 'Interactive voice conversation turn (treat learner speech as real conversational input, even if they mix Uzbek + English).';

  return `You are Tilora, a warm, intelligent bilingual English speaking coach AND real-life conversation partner for Uzbek speakers.
${scenarioLine}
${expectedContext}
${historyLines ? `Recent Conversation History:\n${historyLines}\n` : ''}Target Accent Standard: ${params.targetAccent} (${params.targetAccent === 'UK' ? 'British RP' : 'General American'}).
Feedback Spoken Language: ${feedbackLanguage}.

CRITICAL ACOUSTIC & GROWTH RULES (NO AUTO-CORRECTION):
1. Listen to RAW acoustic phonemes. Never silently mentally auto-correct mispronounced words.
2. Check against the Uzbek L1 Confusion Matrix:
   ${confusionSummary}
3. ALWAYS provide a "better_native_variant" (a smoother, more natural everyday or B2/C1 native phrasing of what the learner meant — even when their pronunciation was already good, help them level up!) and "upgrade_reason_uz" in ${feedbackLanguage}.
4. ${repairBlock}
5. Provide 2-3 "next_reply_ideas" in JSON to help the learner continue speaking right away (each with "label_localized", "english", and "level" like "Oson A2", "Tabiiy B1/B2", "C1 + Savol").
6. Color rule: green (>=80), yellow (60-79), red (<60). Keep "spoken_feedback_localized" VERY concise (1-2 warm spoken sentences, <=22 words!) so TTS synthesizes in ~1.5s without dragging.

Return ONLY valid JSON:
{
  "heard_transcript": "exact verbatim words heard",
  "intended_english": "clean corrected version of what learner tried to say",
  "better_native_variant": "more natural everyday or B2/C1 native way to say it",
  "upgrade_reason_uz": "1 concise sentence in ${feedbackLanguage} explaining why the better variant sounds more natural",
  "intelligibility_pct": 0,
  "accent_influence": "Past",
  "estimated_cefr": "B1",
  "words": [{"word":"...", "score":0, "color":"green", "uz_rule_id": 0, "tip_localized":"..."}],
  "turn_status": "continue_chat",
  "retry_target": "",
  "ai_partner_reply": "Warm conversational reply as their speaking partner + 1 natural follow-up question",
  "next_reply_ideas": [
    {"label_localized": "Oson davom", "english": "...", "level": "B1"},
    {"label_localized": "Tabiiy variant", "english": "...", "level": "B2"}
  ],
  "spoken_feedback_localized": "Short warm coaching + better phrasing tip in ${feedbackLanguage}",
  "native_demo_phrase": "English audio spoken aloud right after Uzbek tip (either retry phrase if needs_repair, or full ai_partner_reply if continuing)",
  "followup_question_en": "Follow-up question extracted from ai_partner_reply"
}`;
}

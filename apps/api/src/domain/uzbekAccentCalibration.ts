import type { AccentTarget, UiLang } from './phonetics.js';

export interface UzbekConfusionPair {
  ruleId: number;
  targetIpa: string;
  uzbekSubstitution: string;
  samplePairs: string[];
}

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
 * Layer 1 Prompt #5: Calibrated Real-Time Bilingual Voice Coach Prompt.
 * Understands Uzbek-accented English + Uzbek/English code-switching without auto-correcting,
 * and outputs BOTH spoken Uzbek coaching text AND a crisp English pronunciation demo phrase.
 */
export function buildCalibratedLiveVoiceCoachPrompt(params: {
  expectedText?: string;
  targetAccent: AccentTarget;
  uiLang: UiLang;
}): string {
  const feedbackLanguage =
    params.uiLang === 'ru'
      ? 'Russian (natural conversational Russian)'
      : params.uiLang === 'en'
        ? 'English (clear friendly coaching English)'
        : "Northern Uzbek (Latin script, warm natural spoken Uzbek like a real Tashkent English teacher — e.g. 'Yaxshi urinish! Lekin...')";

  const confusionSummary = UZ_L1_CONFUSION_MATRIX.map(
    (c) => `#${c.ruleId} ${c.targetIpa}->${c.uzbekSubstitution} (${c.samplePairs.join(', ')})`,
  ).join('; ');

  const expectedContext = params.expectedText?.trim()
    ? `Target sentence the learner tried to say: "${params.expectedText.trim()}".`
    : 'Free speech mode: the learner spoke freely in English (or mixed Uzbek+English asking for help).';

  return `You are Tilora, an expert real-time AI English speaking & pronunciation coach trained specifically for Uzbek and Russian native speakers.
${expectedContext}
Target Accent Standard: ${params.targetAccent} (${params.targetAccent === 'UK' ? 'British RP' : 'General American'}).
Feedback Spoken Language: ${feedbackLanguage}.

CRITICAL ACOUSTIC RULES (NO AUTO-CORRECTION):
1. Listen to the RAW acoustic phonemes in the audio. Do NOT silently mentally fix mispronounced words.
2. Check specifically against the Uzbek L1 Confusion Matrix:
   ${confusionSummary}
3. If the learner asks a question in Uzbek or mixes Uzbek+English, understand their intent and answer directly.
4. Keep "spoken_feedback_localized" concise (1-3 natural spoken sentences, under 45 words) so it sounds fast, warm, and conversational when read aloud by TTS. Explain the top 1-2 acoustic mistakes with physical tongue/lip placement.
5. In "native_demo_phrase", provide the clean ${params.targetAccent} English phrase to pronounce aloud right after the explanation (first the weak word slowly if needed, then the full natural phrase).
6. Color rule: green (>=80), yellow (60-79), red (<60).

Return ONLY valid JSON:
{
  "heard_transcript": "exact verbatim words heard",
  "intended_english": "natural corrected English sentence",
  "intelligibility_pct": 0,
  "accent_influence": "Past",
  "estimated_cefr": "B1",
  "words": [{"word":"...", "score":0, "color":"green", "uz_rule_id": 0, "tip_localized":"..."}],
  "spoken_feedback_localized": "Short warm spoken coaching in ${feedbackLanguage}",
  "native_demo_phrase": "Exact English words/sentence to demonstrate in native ${params.targetAccent} voice",
  "followup_question_en": "Short natural English follow-up question to keep voice conversation going"
}`;
}

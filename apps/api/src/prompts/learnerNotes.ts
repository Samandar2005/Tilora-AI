import type { PromptLearnerMemoryContext } from '../domain/uzbekAccentCalibration.js';

/** What a partner knows about the learner, for the prompt of any kind of talk. Ends with a new line. */
export function learnerNotes(params: {
  memory: Pick<
    PromptLearnerMemoryContext,
    'personaSummary' | 'knownFacts' | 'coachDirective' | 'agenda'
  > | null;
  targetWords: readonly string[];
}): string {
  const { memory, targetWords } = params;
  const agenda = memory?.agenda ?? [];
  return [
    memory &&
      `What you know about the learner (use it naturally, never say that you remember it): ${memory.personaSummary} ${memory.knownFacts.slice(0, 6).join('; ')}. ${memory.coachDirective}`,
    agenda.length > 0 &&
      `In the learner's calendar: ${agenda.join('; ')}. Bring something up only when it fits.`,
    targetWords.length > 0 && `If it fits, use one of these words: ${targetWords.join(', ')}.`,
  ]
    .filter(Boolean)
    .map((line) => `${line}\n`)
    .join('');
}

/** Sentences to say after a speaker, for their tune. Braces mark the word the voice rises on. */
export type MelodyKind = 'statement' | 'yesNo' | 'open' | 'list' | 'contrast' | 'polite';

export interface Melody {
  kind: MelodyKind;
  text: string;
  /** Where the voice goes at the end. */
  end: 'up' | 'down';
}

export const MELODIES: readonly Melody[] = [
  { kind: 'yesNo', text: 'Are you {ready} to go?', end: 'up' },
  { kind: 'statement', text: 'I will {call} you tomorrow morning.', end: 'down' },
  { kind: 'open', text: 'Where do you {live} now?', end: 'down' },
  { kind: 'contrast', text: 'I said {Tuesday}, not Thursday.', end: 'down' },
  { kind: 'list', text: 'We need bread, milk, and {eggs}.', end: 'down' },
  { kind: 'polite', text: 'Could you open the {window}, please?', end: 'up' },
  { kind: 'yesNo', text: 'Did you see my {message}?', end: 'up' },
  { kind: 'statement', text: 'In my opinion, it depends on the {person}.', end: 'down' },
  { kind: 'open', text: 'How long have you {been} here?', end: 'down' },
  { kind: 'contrast', text: 'It is not {cheap}, but it is worth it.', end: 'down' },
  { kind: 'list', text: 'I speak Uzbek, Russian, and {English}.', end: 'down' },
  { kind: 'polite', text: 'Can I ask you a {question}?', end: 'up' },
];

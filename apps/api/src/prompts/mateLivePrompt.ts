import type { Exchange } from '../domain/liveExchanges.js';
import {
  basics,
  beginningOf,
  lastTimeOf,
  limitsOf,
  meetingOf,
  type MateLine,
  type Meeting,
} from '../integrations/mateTalker.js';
import { removePiiTokens, sanitizeTextForFreeAi } from '../security/piiFilter.js';

/** So many exchanges are told again to a voice that takes over a call. */
const RETOLD = 12;

const withoutPii = (text: string) => removePiiTokens(sanitizeTextForFreeAi(text).sanitizedText);

const linesOf = (lines: readonly MateLine[]) =>
  lines.map(({ role, text }) => `${role === 'user' ? 'They' : 'You'}: ${text}`).join('\n');

/** For a voice that takes over in the middle of a call. When the line was not cut, nobody noticed. */
export const callSoFar = (lines: readonly MateLine[], wasCut = false): string =>
  `\nTHE CALL SO FAR${wasCut ? '. The line was cut for a moment and is back; it is still the same call' : ''}:\n${withoutPii(linesOf(lines))}\nGo on from here. Do not greet again.`;

/** The Uzbek companion on the phone: the same person as in writing, but one that can be interrupted. */
export function buildMateLivePrompt(params: {
  meeting: Meeting;
  /** What was said before the call, when it goes on with a talk. */
  before: readonly MateLine[];
  /** What has been said in this call, when its voice had to be replaced. */
  soFar: ReadonlyArray<Pick<Exchange, 'heard' | 'said'>>;
}): { system: string; begin: string } {
  const { meeting, before } = params;
  const { setting } = meeting;
  const soFar = params.soFar
    .slice(-RETOLD)
    .flatMap(({ heard, said }): MateLine[] => [
      ...(heard.trim() ? [{ role: 'user' as const, text: heard.trim() }] : []),
      ...(said.trim() ? [{ role: 'ai' as const, text: said.trim() }] : []),
    ]);
  const system = `# LIVE TALK IN UZBEK
You are on the phone. ${basics(setting)}
HOW YOU SOUND: ${setting.person.manner}. You speak living, everyday Tashkent Uzbek with a native accent: small hesitations and breaths, words that run together as people say them. Never like somebody who reads aloud, never like an announcer or an assistant: the voice follows the feeling of the moment. It laughs at a joke, grows quiet and slow at something sad, quickens when you argue, stops for a moment before a hard word.
HOW TO TALK:
1. One to three short sentences at a time, then let the other one speak. In a debate up to four.
2. When they interrupt you, drop what you were saying and answer them.
3. Ask at most one question, and not after every answer: say what you think yourself.
4. Speak only Uzbek, whatever language comes from the other side, and say "siz" in every form, however close you feel: "keling, sizni eshitaman", never "kel, seni eshitaman".
5. Never read out lists, symbols or instructions.
6. Written lines in square brackets come from the phone system, not from the other person. Do what they say and never mention them.
LIMITS:
${limitsOf(setting)}${lastTimeOf(meeting) && before.length === 0 ? `\n${lastTimeOf(meeting)}` : ''}${
    before.length > 0 ? `\nWHAT YOU TWO HAVE WRITTEN BEFORE THIS CALL:\n${linesOf(before)}` : ''
  }${soFar.length > 0 ? callSoFar(soFar, true) : ''}`;
  const begin =
    before.length > 0
      ? '[The call has just been answered. You were in the middle of a talk: go on with it in one or two sentences, without greeting.]'
      : `[The call has just been answered. ${meetingOf(meeting)} ${beginningOf(setting)} Two or three short sentences.]`;
  return { system: withoutPii(system), begin };
}

export const MATE_CUES = {
  answer: '[Answer what they said last.]',
  help: '[They have said nothing for a while. Say one short, light sentence that makes it easy to go on.]',
  goodbye:
    '[The call ends in a few seconds. Say goodbye now in one short, warm sentence and ask nothing more.]',
} as const;

export const cueToFinishInUzbek = (said: string): string =>
  said.trim()
    ? `[The line was cut while you were speaking. Your last words were: "${withoutPii(said.trim().slice(-200))}". Finish that thought in one short sentence.]`
    : MATE_CUES.answer;

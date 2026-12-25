import type { ScenarioItem, ChatTurnItem as SavedTurn } from '../types.ts';

export interface ExamEvaluation {
  estimated_score: string;
  criteria?: { fluency?: number; lexical?: number; grammar?: number };
  strong_points?: string[];
  top_3_upgrades?: Array<{ you_said: string; c1_upgrade: string; reason: string }>;
}

export interface RoleplayTurn {
  role: 'user' | 'ai';
  text: string;
  hints?: { easy?: string; medium?: string; native?: string };
  examEval?: ExamEvaluation;
}

type DialogueLine = { role: 'user' | 'ai'; text: string };

const MAX_SAVED_TURNS = 30; // the API accepts at most 30 history lines per thread
const MAX_LINE_CHARS = 1000;

/** The conversation so far, for the AI partner. The API keeps only the latest lines it needs. */
export function toDialogueHistory(turns: RoleplayTurn[]): DialogueLine[] {
  return turns
    .slice(-MAX_SAVED_TURNS)
    .map((turn) => ({ role: turn.role, text: turn.text.slice(0, MAX_LINE_CHARS) }));
}

/** Latest part of the conversation in the shape saved threads use. */
export function toSavedRoleplay(
  turns: RoleplayTurn[],
  cefr: string,
  goalsDone: string[] = [],
): { turnsJson: SavedTurn[]; historyJson: DialogueLine[] } {
  const historyJson = toDialogueHistory(turns);
  return {
    historyJson,
    turnsJson: historyJson.map((line, idx) => ({
      id: `rp_${idx}`,
      heardText: line.role === 'user' ? line.text : '',
      intendedEnglish: line.role === 'user' ? line.text : '',
      betterVariant: '',
      upgradeReasonUz: '',
      aiReply: line.role === 'ai' ? line.text : '',
      turnStatus: 'continue_chat',
      retryTarget: '',
      intelligibilityPct: null,
      cefr,
      ...(idx === historyJson.length - 1 && goalsDone.length > 0 ? { goalsDone } : {}),
    })),
  };
}

/** The goals a saved role-play had reached; only those the scene still has. */
export function savedGoals(turnsJson: SavedTurn[], scene: Pick<ScenarioItem, 'goals'>): string[] {
  const saved = turnsJson.at(-1)?.goalsDone ?? [];
  return scene.goals.map((goal) => goal.id).filter((id) => saved.includes(id));
}

/** The other person speaks first. */
export const openingOf = (scene: Pick<ScenarioItem, 'opening'>): RoleplayTurn[] =>
  scene.opening ? [{ role: 'ai', text: scene.opening }] : [];

const lettersOf = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/[^a-z']+/g, ' ')
    .trim()} `;

/** Whether the learner has said a phrase, whatever the punctuation. */
export const isPhraseUsed = (phrase: string, said: readonly string[]): boolean =>
  said.some((text) => lettersOf(text).includes(lettersOf(phrase)));

/** Turns the AI answer into a chat turn: a partner reply, or an exam question with a score. */
export function parseRoleplayAnswer(raw: string): RoleplayTurn {
  try {
    const parsed = JSON.parse(raw) as Partial<ExamEvaluation> & {
      reply?: string;
      hints?: RoleplayTurn['hints'];
    };
    const examEval = parsed.estimated_score
      ? {
          estimated_score: parsed.estimated_score,
          criteria: parsed.criteria,
          strong_points: parsed.strong_points,
          top_3_upgrades: parsed.top_3_upgrades,
        }
      : undefined;
    const text = parsed.reply || parsed.estimated_score;
    if (text) return { role: 'ai', text, hints: parsed.hints, examEval };
  } catch {
    // Plain text reply
  }
  return { role: 'ai', text: raw };
}

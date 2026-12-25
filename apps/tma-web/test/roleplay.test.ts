import { describe, expect, it } from 'vitest';
import {
  parseRoleplayAnswer,
  toDialogueHistory,
  toSavedRoleplay,
  type RoleplayTurn,
} from '../src/lib/roleplay.ts';

const conversation = (lines: number): RoleplayTurn[] =>
  Array.from({ length: lines }, (_x, i) => ({
    role: i % 2 === 0 ? 'ai' : 'user',
    text: `line ${i}`,
  }));

describe('Roleplay conversation', () => {
  it('stays within the API limits however long it gets, keeping the latest lines', () => {
    const saved = toSavedRoleplay(conversation(75), 'B1');
    expect(saved.historyJson).toHaveLength(30);
    expect(saved.turnsJson).toHaveLength(30);
    expect(saved.historyJson.at(-1)).toEqual({ role: 'ai', text: 'line 74' });
    expect(toDialogueHistory([{ role: 'ai', text: 'x'.repeat(5000) }])[0].text).toHaveLength(1000);
  });

  it('does not save the partner’s lines as something the learner said', () => {
    const [partner, learner] = toSavedRoleplay(conversation(2), 'B1').turnsJson;
    expect(partner).toMatchObject({ aiReply: 'line 0', heardText: '', intendedEnglish: '' });
    expect(learner).toMatchObject({ aiReply: '', heardText: 'line 1', intendedEnglish: 'line 1' });
    expect(learner.intelligibilityPct).toBeNull(); // scenes do not rate pronunciation
  });

  it('reads partner replies, exam questions with a score, and plain text', () => {
    expect(parseRoleplayAnswer('{"reply":"Hi","hints":{"easy":"Yes"}}')).toEqual({
      role: 'ai',
      text: 'Hi',
      hints: { easy: 'Yes' },
      examEval: undefined,
    });
    const exam = parseRoleplayAnswer('{"reply":"Why?","estimated_score":"IELTS 6.5"}');
    expect(exam.text).toBe('Why?');
    expect(exam.examEval?.estimated_score).toBe('IELTS 6.5');
    expect(parseRoleplayAnswer('{"estimated_score":"IELTS 6.5"}').text).toBe('IELTS 6.5');
    expect(parseRoleplayAnswer('Just text')).toEqual({ role: 'ai', text: 'Just text' });
  });
});

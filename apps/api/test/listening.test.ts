import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { givesAway } from '../src/domain/selfCorrection.js';
import {
  LiveVoiceAnalysisSchema,
  runDualVoiceCoachTurn,
} from '../src/integrations/liveVoiceCoach.js';
import {
  audioProviderCooldown,
  llmProviderCooldown,
} from '../src/integrations/providerCooldown.js';
import { transcribeWithFallback } from '../src/integrations/sttRouter.js';
import { firstAnswer, geminiRestKey } from '../src/integrations/zeroBudgetRouter.js';

const MAIN = 'gemini-3.5-flash-lite';
const SPARE = 'gemini-3.1-flash-lite';
const KEYS = [
  'GEMINI_API_KEY',
  'GEMINI_API_KEY_DEV',
  'GROQ_API_KEY',
  'DEEPGRAM_API_KEY',
  'AZURE_SPEECH_KEY',
  'CLOUDFLARE_ACCOUNT_ID',
  'FIREWORKS_API_KEY',
] as const;
let savedEnv: Record<string, string>;

type Answer = string | [status: number, message: string] | 'hangs';

/** Whoever listens writes down what stands here for it; everybody else is out of order. */
function listeners(answers: Record<string, Answer>) {
  const asked: string[] = [];
  const bodies: Array<Record<string, any>> = [];
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('groq')) {
      asked.push('groq');
      return Response.json({ text: answers.groq });
    }
    const body = await new Request(input, init).json();
    const model = String(body.model ?? /models\/([^:]+)/.exec(url)?.[1]);
    asked.push(model);
    bodies.push(body);
    const answer = answers[model] ?? [503, 'busy'];
    if (answer === 'hangs') return new Promise<Response>(() => undefined);
    if (typeof answer !== 'string') {
      return Response.json({ error: { message: answer[1] } }, { status: answer[0] });
    }
    return Response.json(
      url.includes('interactions')
        ? { steps: [{ type: 'model_output', content: [{ type: 'text', text: answer }] }] }
        : { candidates: [{ content: { parts: [{ text: answer }] } }] },
    );
  });
  return { asked, bodies };
}
const hear = (over: object = {}) =>
  transcribeWithFallback({ audioBuffer: Buffer.alloc(64, 1), mimeType: 'audio/wav', ...over });

beforeEach(() => {
  savedEnv = Object.fromEntries(KEYS.map((key) => [key, env[key]]));
  for (const key of KEYS) env[key] = '';
  env.GEMINI_API_KEY_DEV = 'test';
  env.GROQ_API_KEY = 'test';
  audioProviderCooldown.clear();
  llmProviderCooldown.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  Object.assign(env, savedEnv);
  audioProviderCooldown.clear();
  llmProviderCooldown.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Who listens to the learner', () => {
  it('is first the model that knows the accent, and it is told to keep the mistakes', async () => {
    const { asked, bodies } = listeners({ [MAIN]: '"He have two childrens."', groq: 'other' });
    expect(await hear()).toMatchObject({
      provider: 'gemini-listener',
      transcript: 'He have two childrens.',
    });
    expect(asked).toEqual([MAIN]);
    expect(bodies[0].store).toBe(false);
    expect(bodies[0].input[0].text).toMatch(/Uzbekistan[\s\S]*keep every mistake/);
  });

  it('hears nothing where nobody speaks', async () => {
    listeners({ [MAIN]: '[silence]', groq: 'Thank you for watching!' });
    expect((await hear()).transcript).toBe('');
  });

  it('is asked in the language of the question', async () => {
    const { bodies } = listeners({
      'gemini-3.5-transcribe': [503, 'busy'],
      [MAIN]: 'Men bora olmayman',
    });
    expect(await hear({ language: 'uz' })).toMatchObject({
      provider: 'gemini-listener',
      transcript: 'Men bora olmayman',
    });
    // Without its name a strong accent is written down as another language
    expect(JSON.stringify(bodies[0])).toContain('uz-UZ');
    expect(bodies[1].input[0].text).toContain('speaks Uzbek');
  });

  it('is joined by the spare model when it is slow, and by the others when both are busy', async () => {
    const slow = listeners({ [MAIN]: 'hangs', [SPARE]: 'I am here' });
    const start = performance.now();
    expect((await hear()).transcript).toBe('I am here');
    expect(performance.now() - start).toBeLessThan(3_500);
    expect(slow.asked).toEqual([MAIN, SPARE]);

    const busy = listeners({ groq: 'I am here' });
    expect((await hear()).provider).toBe('groq-whisper');
    expect(busy.asked.at(-1)).toBe('groq');
  });

  it('shares its limits with the same model when that one writes', async () => {
    const { asked } = listeners({
      [MAIN]: [429, 'Rate limit exceeded (limit: 15 requests per minute). Please retry in 16s.'],
      [SPARE]: 'I am here',
    });
    await hear();
    const { untilMs } = llmProviderCooldown.getEntry(geminiRestKey(MAIN))!;
    expect((untilMs - Date.now()) / 1000).toBeCloseTo(16, 0);
    await hear();
    expect(asked).toEqual([MAIN, SPARE, SPARE]);
  });
});

describe('The first answer', () => {
  const after = <T>(ms: number, value: T) =>
    new Promise<T>((resolve, reject) => {
      setTimeout(() => (value instanceof Error ? reject(value) : resolve(value)), ms);
    });

  it('counts, whoever gives it', async () => {
    const late = vi.fn(() => after(200, 'first'));
    const second = vi.fn(() => after(10, 'second'));
    const third = vi.fn(() => after(10, 'third'));
    expect(await firstAnswer([late, second, third], 40)).toBe('second');
    await after(80, null);
    expect(third).not.toHaveBeenCalled();
    // A slow one that is still quicker than the next is not lost
    expect(await firstAnswer([() => after(60, 'first'), () => after(200, 'second')], 40)).toBe(
      'first',
    );
  });

  it('is looked for at once after a failure, and fails when everybody has', async () => {
    const start = performance.now();
    expect(
      await firstAnswer([() => after(5, new Error('no')), () => after(5, 'second')], 5_000),
    ).toBe('second');
    expect(performance.now() - start).toBeLessThan(1_000);
    await expect(
      firstAnswer([() => after(5, new Error('one')), () => after(5, new Error('two'))], 1),
    ).rejects.toThrow(/one|two/);
  });
});

describe('Advice about sounds', () => {
  const mistakes = [{ said: 'I go', correct: 'I went', why: '', kind: 'grammar' as const }];
  const heard = 'Yesterday I go to the cinema with my friends';

  it('gives an answer away when it names the right form', () => {
    expect(
      givesAway('O‘tgan zamon uchun "go" o‘rniga "went" so‘zini ishlating.', heard, mistakes),
    ).toBe(true);
    expect(givesAway('Tilni tishlar orasiga qo‘ying: with.', heard, mistakes)).toBe(false);
  });

  it('is shown without the answer the learner is still to find', async () => {
    const { analysis } = await runDualVoiceCoachTurn({
      audioBuffer: Buffer.alloc(64, 1),
      mimeType: 'audio/wav',
      targetAccent: 'US',
      uiLang: 'uz_latn',
      skipTts: true,
      analyzeAudioFn: async () =>
        LiveVoiceAnalysisSchema.parse({
          heard_transcript: heard,
          intended_english: 'Yesterday I went to the cinema with my friends',
          intelligibility_pct: 82,
          mistakes,
          words: [
            { word: 'go', score: 65, color: 'yellow', uz_rule_id: 0, tip_localized: '"went" deng' },
            {
              word: 'with',
              score: 60,
              color: 'yellow',
              uz_rule_id: 1,
              tip_localized: 'Tilni tishlar orasiga qo‘ying',
            },
          ],
          pinpoint_fixes: [
            { word: 'went', wrong_part: 'go', how_to_fix_uz: '"go" o‘rniga "went" ishlating' },
            { word: 'with', wrong_part: 'th', how_to_fix_uz: 'Tilni tishlar orasiga qo‘ying' },
          ],
        }),
    });
    expect(analysis.pinpoint_fixes.map((fix) => fix.word)).toEqual(['with']);
    expect(analysis.words.map((word) => word.tip_localized)).toEqual([
      '',
      'Tilni tishlar orasiga qo‘ying',
    ]);
  });
});

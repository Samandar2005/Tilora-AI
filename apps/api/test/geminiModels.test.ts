import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { partnerOf } from '../src/domain/partners.js';
import { parseJsonClean } from '../src/integrations/jsonExtractor.js';
import { ProviderCooldownMap } from '../src/integrations/providerCooldown.js';
import { replyAsPartner } from '../src/integrations/talkPartner.js';
import {
  askedToWaitMs,
  generateWithFallback,
  isFallbackEligibleError,
  ProviderUnavailableError,
  type GenerateOptions,
} from '../src/integrations/zeroBudgetRouter.js';

const MAIN = 'gemini-3.5-flash-lite';
const SPARE = 'gemini-3.1-flash-lite';
const GEMMA = 'gemma-4-31b-it';
const BUSY = [
  503,
  `${MAIN} is currently experiencing high demand. Please try again later.`,
] as const;
const MINUTE_LIMIT = [
  429,
  'You exceeded your current quota, please check your plan and billing details. Please retry in 36.9s.',
] as const;
const DAY_LIMIT = [
  429,
  'Rate limit exceeded (limit: 20 requests per day on Free Tier). Please retry in 12h2m35s or upgrade your tier.',
] as const;
const HANGS = 'hangs';

type Answer = string | readonly [status: number, message: string];

/** Google as the router meets it: every model goes through its own answers and stays with the last one. */
function google(answers: Record<string, Answer[]>) {
  const asked: string[] = [];
  const bodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const body = (await request.json()) as Record<string, unknown>;
    const model = String(body.model ?? /models\/([^:]+)/.exec(request.url)?.[1]);
    asked.push(model);
    bodies.push(body);
    const list = answers[model] ?? [[404, 'no such model']];
    const answer = list.length > 1 ? list.shift()! : list[0];
    if (answer === HANGS) return new Promise<Response>(() => undefined);
    if (typeof answer !== 'string') {
      return Response.json({ error: { message: answer[1] } }, { status: answer[0] });
    }
    return Response.json(
      request.url.includes('interactions')
        ? { steps: [{ type: 'model_output', content: [{ type: 'text', text: answer }] }] }
        : { candidates: [{ content: { parts: [{ text: answer }] } }] },
    );
  });
  return { asked, bodies };
}

let savedKey: string;
let rests: ProviderCooldownMap;
beforeEach(() => {
  savedKey = env.GEMINI_API_KEY_DEV;
  env.GEMINI_API_KEY_DEV = 'test';
  rests = new ProviderCooldownMap('gemini-models');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  env.GEMINI_API_KEY_DEV = savedKey;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ask = (options: GenerateOptions = {}) =>
  generateWithFallback('hi', 'speaking_realtime', { cooldownTracker: rests, ...options });
const rest = (...names: string[]) => {
  for (const name of names) rests.markCooldown(name, 45_000, 'HTTP 503', Date.now(), 'rpm_burst');
};
const restOf = (model: string) => rests.getEntry(`llm:gemini-model:${model}`);

describe('One key is all there is', () => {
  it('asks the spare model while the main one is busy', async () => {
    const { asked } = google({ [MAIN]: [BUSY], [SPARE]: ['fine'] });
    expect(await ask()).toMatchObject({ provider: 'gemini-flash-free', data: 'fine' });
    await ask();
    // The busy one rests, so the second request does not begin with it
    expect(asked).toEqual([MAIN, SPARE, SPARE]);
  });

  it('asks again after a moment when every model is busy', async () => {
    const { asked } = google({ [MAIN]: [BUSY, 'fine'], [SPARE]: [BUSY] });
    expect((await ask()).data).toBe('fine');
    expect(asked).toEqual([MAIN, SPARE, MAIN]);
  });

  it('is not stopped by a rest, since nobody else could answer meanwhile', async () => {
    rest('gemini-flash-free', `llm:gemini-model:${MAIN}`, `llm:gemini-model:${SPARE}`);
    google({ [MAIN]: ['fine'], [SPARE]: ['fine'] });
    const { data, attempts } = await ask();
    expect(data).toBe('fine');
    expect(attempts.filter((a) => a.provider === 'gemini-flash-free').map((a) => a.status)).toEqual(
      ['skipped_cooldown', 'success'],
    );
  });

  it('lets a resting key rest while another service answers', async () => {
    rest('gemini-flash-free');
    const { asked } = google({ [MAIN]: ['fine'] });
    const res = await ask({ adapters: { 'zai-flash': async () => 'from another service' } });
    expect(res.data).toBe('from another service');
    expect(asked).toEqual([]);
  });

  it('moves on to another service at once instead of waiting for a busy model', async () => {
    const { asked } = google({ [MAIN]: [BUSY], [SPARE]: [BUSY] });
    const res = await ask({ adapters: { 'zai-flash': async () => 'from another service' } });
    expect(res.data).toBe('from another service');
    expect(asked).toEqual([MAIN, SPARE]);
  });

  it('takes an answer in another shape to the next model', async () => {
    const { asked } = google({ [MAIN]: ['I am sorry'], [SPARE]: ['{"ok":true}'] });
    const isJson = (raw: string) => raw.startsWith('{');
    expect((await ask({ validateOutput: isJson })).data).toBe('{"ok":true}');
    expect(asked).toEqual([MAIN, SPARE]);
    expect(restOf(MAIN)).toBeNull(); // its next answer can be fine
  });

  it('does not wait long for a slow model', async () => {
    const { asked } = google({ [MAIN]: [HANGS], [SPARE]: ['fine'] });
    const start = performance.now();
    expect((await ask({ timeoutMs: 1_500 })).data).toBe('fine');
    expect(performance.now() - start).toBeLessThan(3_000);
    expect(asked).toEqual([MAIN, SPARE]);
    expect(restOf(MAIN)).not.toBeNull();
  });

  it('rests for as long as Google asks, not for a day because of one minute', async () => {
    google({ [MAIN]: [MINUTE_LIMIT], [SPARE]: [DAY_LIMIT], [GEMMA]: ['fine'] });
    expect((await ask()).data).toBe('fine');
    const minutesOf = (model: string) => (restOf(model)!.untilMs - Date.now()) / 60_000;
    expect(minutesOf(MAIN)).toBeCloseTo(0.6, 1);
    expect(restOf(MAIN)?.category).toBe('rpm_burst');
    expect(minutesOf(SPARE)).toBeCloseTo(722.6, 0);
    expect(restOf(SPARE)?.category).toBe('daily_limit');
  });

  it('does not ask a model again that is at its limit', async () => {
    const { asked } = google({ [MAIN]: [MINUTE_LIMIT], [SPARE]: [BUSY, 'fine'] });
    expect((await ask()).data).toBe('fine');
    expect(asked).toEqual([MAIN, SPARE, SPARE]);
  });

  it('gives up in time when nobody answers', async () => {
    google({ [MAIN]: [BUSY], [SPARE]: [BUSY], [GEMMA]: [HANGS] });
    const start = performance.now();
    await expect(ask({ totalBudgetMs: 4_000 })).rejects.toThrow(/provayderlar/);
    expect(performance.now() - start).toBeLessThan(4_500);
  });
});

describe('What a service says about its limits', () => {
  it.each([
    ['Please retry in 12h2m35s or upgrade your tier.', 43_355_000],
    ['Please try again in 7.66s.', 7_660],
    ['Please try again in 1m26.4s.', 86_400],
    ['please retry in 577ms', 577],
    ['Please try again later.', null],
  ])('%s', (message, ms) => {
    expect(askedToWaitMs(new ProviderUnavailableError(message, { status: 429 }))).toBe(ms);
  });

  it('still knows when the money has run out', () => {
    const err = new ProviderUnavailableError('Credit balance is too low, see billing', {
      status: 429,
    });
    expect(isFallbackEligibleError(err).category).toBe('credit_exhausted');
  });
});

describe('The shape of an answer', () => {
  it('is given to Google together with the request of the partner', async () => {
    const { bodies } = google({ [MAIN]: ['{"reply":"Nice!","ideas":[{"english":"Thanks!"}]}'] });
    const { reply, ideas } = await replyAsPartner({
      partner: partnerOf('emma'),
      heard: 'I baked a cake.',
      context: 'daily_life',
      history: [],
      earlier: [],
      cefrLevel: 'A2',
      targetAccent: 'US',
      uiLang: 'uz_latn',
      memory: null,
      targetWords: [],
      sessionUuid: 'shape',
      generate: (prompt, task, options) =>
        generateWithFallback(prompt, task, { ...options, cooldownTracker: rests }),
    });
    expect(reply).toBe('Nice!');
    expect(ideas.map((idea) => idea.english)).toEqual(['Thanks!']);
    expect(bodies[0].response_format).toMatchObject({
      schema: { type: 'object', required: ['reply', 'ideas'] },
    });
  });

  it('is mended where a model left a stray pair of quotes, as it did on the first day', () => {
    const said =
      '{"reply":"Fresh fruit is the best.","ideas":[{"english":"What fruit?",""},{"english":"Apples."}]}';
    expect(parseJsonClean(said)).toEqual({
      reply: 'Fresh fruit is the best.',
      ideas: [{ english: 'What fruit?' }, { english: 'Apples.' }],
    });
  });
});

import { describe, expect, it, vi } from 'vitest';
import { SCENARIO_SEEDS } from '../src/domain/scenarios.js';
import { reachedGoals, SCENE_DETAILS, SCENE_THINGS } from '../src/domain/scenes.js';
import type { GenerateOptions } from '../src/integrations/zeroBudgetRouter.js';
import { buildRoleplayPrompt } from '../src/prompts/tiloraPrompts.js';
import { buildApp } from '../src/server.js';
import { getTashkentDateKey, QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const LANGS = ['uz_latn', 'uz_cyrl', 'ru', 'en'] as const;
const isExam = (mode: string) => mode === 'IELTS' || mode === 'DTM_CEFR';

const MADE = {
  title: 'Upwork mijozi',
  situation: 'Mijoz bilan birinchi qo‘ng‘iroq.',
  role: 'You are Dana, a shop owner from Chicago who needs a website quickly.',
  speaker: 'woman',
  thing: 'laptop',
  opening: 'Hi! Thanks for taking my call. So, how much would a small website cost?',
  goals: [
    { en: 'asks what the client needs', text: 'Mijozga nima kerakligini so‘rang' },
    { en: 'names a price', text: 'Narxingizni ayting' },
    { en: 'agrees on a start date', text: 'Boshlash kunini kelishing' },
  ],
  phrases: [
    { english: 'It depends on', meaning: '… ga bog‘liq' },
    { english: 'upfront payment', meaning: 'oldindan to‘lov' },
    { english: 'get back to you', meaning: 'keyin javob bermoq' },
  ],
};

async function setup(over: { scene?: object; reply?: () => object; voiceSec?: number } = {}) {
  const store = new InMemoryTiloraStore();
  const generate = vi.fn(async (_prompt: string, _task: string, options?: GenerateOptions) => {
    const system = options?.systemInstruction ?? '';
    const answer = system.startsWith('# SCENE MAKER')
      ? (over.scene ?? MADE)
      : system.startsWith('# TALK SUMMARY')
        ? {
            summary: 'Narxni kelishdingiz.',
            mistakes: [
              {
                said: 'I can to do it',
                correct: 'I can do it',
                why: 'can dan keyin to yo‘q',
                kind: 'grammar',
              },
            ],
            phrases: [],
            next_step: 'Narxni asoslang.',
          }
        : (over.reply?.() ?? {
            reply: 'Great. And when can you start?',
            hints: {},
            estimated_cefr: 'B1',
            goals_done: ['g1', 'g9'],
          });
    const data = JSON.stringify(answer);
    if (options?.validateOutput && !options.validateOutput(data))
      throw new Error('no provider left');
    return {
      provider: 'groq-llama-3.3' as const,
      data,
      sessionUuid: 's',
      latencyMs: 1,
      attempts: [],
    };
  });
  const synthesize = vi.fn(async () => ({
    provider: 'kokoro-82m' as const, audioBuffer: Buffer.from('wav'), mimeType: 'audio/wav', latencyMs: 1,
  })); // prettier-ignore
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null, { freeVoiceSec: over.voiceSec ?? 900 }),
    generateLlmFn: generate,
    synthesizeFn: synthesize,
    analyzeMemoryFn: async () => null,
    measureAudioFn: async () => 6,
    transcribeFn: async () => ({
      provider: 'groq-whisper', transcript: 'What do you need exactly?', latencyMs: 1, sessionUuid: 's',
    }), // prettier-ignore
  });
  const join = async (username: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username, displayName: 'Dilnoza', password: 'test-password' },
    });
    const { token, user } = res.json();
    const headers = { authorization: `Bearer ${token}` };
    return {
      id: user.id as string,
      headers,
      ask: (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) =>
        app.inject({ method, url: `/api/v1${url}`, headers, payload }),
    };
  };
  return { app, store, generate, synthesize, join, learner: await join('learner') };
}

describe('Scenes of the catalogue', () => {
  it('all have an opening line, a voice and, unless they are exam parts, goals and phrases', () => {
    expect(Object.keys(SCENE_DETAILS).sort()).toEqual(SCENARIO_SEEDS.map((s) => s.slug).sort());
    for (const { slug, mode } of SCENARIO_SEEDS) {
      const { opening, goals, phrases } = SCENE_DETAILS[slug];
      expect(opening, slug).toMatch(/[?.]$/);
      expect(opening.length, slug).toBeLessThan(200);
      if (isExam(mode)) {
        expect([goals, phrases]).toEqual([[], []]);
        continue;
      }
      expect(goals.length, slug).toBeGreaterThanOrEqual(3);
      expect(goals.map((g) => g.id)).toEqual(goals.map((_, i) => `g${i + 1}`));
      expect(phrases).toHaveLength(4);
      for (const lang of LANGS) {
        for (const text of [
          ...goals.map((g) => g.text[lang]),
          ...phrases.map((p) => p.meaning[lang]),
        ]) {
          expect(text.trim(), `${slug} ${lang}`).not.toBe('');
          if (lang === 'uz_cyrl' || lang === 'ru')
            expect(text, slug).toMatch(/\p{Script=Cyrillic}/u);
        }
      }
    }
    // Not everybody sounds the same
    expect(new Set(Object.values(SCENE_DETAILS).map((d) => d.speaker)).size).toBe(4);
  });

  it('are listed with their goals, and with own scenes only for their owner', async () => {
    const { app, learner, join } = await setup();
    await learner.ask('POST', '/scenes', { request: 'Ertaga Upwork mijozi bilan gaplashaman' });
    const open = (await app.inject({ method: 'GET', url: '/api/v1/scenarios' })).json();
    expect(open.scenarios).toHaveLength(SCENARIO_SEEDS.length);
    expect(open.own).toEqual([]);
    expect(open.scenarios[2]).toMatchObject({
      slug: 'dispatch-rate-negotiation',
      speaker: 'man',
      isOwn: false,
    });
    const mine = (await learner.ask('GET', '/scenarios')).json();
    expect(mine.own).toHaveLength(1);
    const other = await join('other');
    expect((await other.ask('GET', '/scenarios')).json().own).toEqual([]);
    const { slug } = mine.own[0];
    const turn = { scenarioSlug: slug, userUtterance: 'Hello there' };
    expect((await other.ask('POST', '/chat/turn', turn)).statusCode).toBe(404);
    expect((await other.ask('DELETE', `/scenes/${slug.slice(4)}`)).statusCode).toBe(404);
  });
});

describe('A scene of one’s own', () => {
  it('is made from what the learner writes', async () => {
    const { learner, generate, store } = await setup();
    const res = await learner.ask('POST', '/scenes', {
      request: 'Ertaga Upwork mijozi bilan gaplashaman',
    });
    const { scene } = res.json();
    expect(scene).toMatchObject({
      isOwn: true, isFreeTier: true, thing: 'laptop', speaker: 'woman', cefrTarget: 'A2',
      titleJson: { uz_latn: 'Upwork mijozi', ru: 'Upwork mijozi' },
      opening: MADE.opening,
      goals: [{ id: 'g1', text: { uz_latn: 'Mijozga nima kerakligini so‘rang' } }, { id: 'g2' }, { id: 'g3' }],
    }); // prettier-ignore
    expect(scene.slug).toMatch(/^own:/);
    const [prompt, , options] = generate.mock.calls[0];
    expect(prompt).toContain('Upwork mijozi bilan');
    for (const thing of SCENE_THINGS) expect(options?.systemInstruction).toContain(thing);

    await learner.ask('POST', '/chat/turn', {
      scenarioSlug: scene.slug,
      userUtterance: 'What do you need?',
    });
    const system = generate.mock.calls[1][2]?.systemInstruction ?? '';
    expect(system).toContain('You are Dana');
    expect(system).toContain('g2 = names a price');
    expect((await store.getDailyQuota(learner.id, getTashkentDateKey())).textTurnsUsed).toBe(1);
  });

  it('is refused politely, and costs nothing then', async () => {
    const { learner, store } = await setup({ scene: { refused: true } });
    const res = await learner.ask('POST', '/scenes', {
      request: 'something nobody should practise',
    });
    expect([res.statusCode, res.json().error]).toEqual([422, 'SCENE_REFUSED']);
    expect((await learner.ask('POST', '/scenes', { request: 'hi' })).statusCode).toBe(400);
    expect((await store.getDailyQuota(learner.id, getTashkentDateKey())).textTurnsUsed).toBe(0);
  });

  it('keeps the newest twenty and takes its conversation along when deleted', async () => {
    const { learner, store } = await setup();
    for (let i = 0; i < 21; i += 1) {
      await learner.ask('POST', '/scenes', { request: `Suhbat raqami ${i}: ish haqida` });
    }
    const { own } = (await learner.ask('GET', '/scenarios')).json();
    expect(own).toHaveLength(20);
    const [{ slug }] = own;
    await learner.ask('POST', '/coach/conversations', {
      kind: 'roleplay', title: 'x', contextPreset: slug, historyJson: [], turnsJson: [],
    }); // prettier-ignore
    expect(await store.listChatThreads(learner.id, 'roleplay')).toHaveLength(1);
    expect((await learner.ask('DELETE', `/scenes/${slug.slice(4)}`)).json()).toEqual({
      deleted: true,
    });
    expect(await store.listChatThreads(learner.id, 'roleplay')).toHaveLength(0);
    expect((await learner.ask('GET', '/scenarios')).json().own).toHaveLength(19);
  });
});

describe('Goals', () => {
  it('stay reached, and only goals of the scene count', () => {
    const scene = SCENE_DETAILS['dispatch-rate-negotiation'];
    expect(reachedGoals(scene, [], ['g3', 'g1', 'x', 7])).toEqual(['g1', 'g3']);
    expect(reachedGoals(scene, ['g2'], undefined)).toEqual(['g2']);
    expect(reachedGoals(scene, ['g2'], ['g1'])).toEqual(['g1', 'g2']);
  });

  it('are told to the partner without being given away', () => {
    const { goals } = SCENE_DETAILS['visa-us-f1-student'];
    const build = (over: object) =>
      buildRoleplayPrompt({
        targetAccent: 'US', cefrLevel: 'B1', scenarioTitle: 'Visa', scenarioTasks: 'x', userUtterance: 'Hi', ...over,
      }).systemInstruction; // prettier-ignore
    const prompt = build({ goals, goalsDone: ['g1'] });
    expect(prompt).toContain('g2 = says who pays for the studies');
    expect(prompt).toContain('Done already: g1.');
    expect(prompt).toContain('"goals_done"');
    expect(build({})).not.toContain('goals_done');
    expect(build({})).not.toMatch(/undefined|NaN/);
  });

  it('come back with the answer, typed or spoken', async () => {
    const { app, learner } = await setup();
    const scenarioSlug = 'dispatch-rate-negotiation';
    const typed = await learner.ask('POST', '/chat/turn', {
      scenarioSlug, userUtterance: 'How heavy is the load?', goalsDone: ['g2', 'g77'],
    }); // prettier-ignore
    expect(typed.json().goalsDone).toEqual(['g1', 'g2']);

    const boundary = 'tilora-test';
    const fields = { scenarioSlug, goalsDone: 'g4', historyJson: '[]' };
    const text = Object.entries(fields)
      .map(
        ([name, value]) =>
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      )
      .join('');
    const file = `--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n`;
    const spoken = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/voice-turn',
      headers: { ...learner.headers, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([
        Buffer.from(text + file),
        Buffer.alloc(64, 1),
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
    expect(spoken.json()).toMatchObject({
      transcript: 'What do you need exactly?',
      goalsDone: ['g1', 'g4'],
    });
    // An exam part has none
    const exam = await learner.ask('POST', '/chat/turn', {
      scenarioSlug: 'ielts-part1-hometown', userUtterance: 'I am from Tashkent.',
    }); // prettier-ignore
    expect(exam.json().goalsDone).toEqual([]);
  });
});

describe('Looking back on a scene', () => {
  it('knows the scene, files its mistakes, and is written again when the talk went on', async () => {
    const { learner, generate, store } = await setup();
    const line = (role: 'user' | 'ai', text: string, i: number) => ({
      id: `rp_${i}`, heardText: role === 'user' ? text : '', aiReply: role === 'ai' ? text : '',
    }); // prettier-ignore
    const save = async (texts: string[], id?: string) =>
      (
        await learner.ask('POST', '/coach/conversations', {
          id, kind: 'roleplay', title: 'Upwork', contextPreset: 'it-upwork-client-pricing',
          turnsJson: texts.map((text, i) => line(i % 2 ? 'ai' : 'user', text, i)),
        })
      ).json().thread.id as string; // prettier-ignore
    const id = await save([
      'I can to do it in five weeks',
      'Why five?',
      'Because we need tests',
      'Fine.',
    ]);
    const summary = async () =>
      (await learner.ask('POST', `/coach/conversations/${id}/summary`)).json().summary;
    const count = () =>
      generate.mock.calls.filter((call) => call[2]?.systemInstruction?.startsWith('# TALK SUMMARY'))
        .length;
    expect(await summary()).toMatchObject({
      mistakes: [{ said: 'I can to do it' }],
      lastLine: 'Fine.',
    });
    expect(generate.mock.calls.at(-1)?.[2]?.systemInstruction).toContain(
      'names a price or an hourly rate'.slice(0, 13),
    );
    expect((await store.listMistakes(learner.id))[0]).toMatchObject({ source: 'scene' });
    await summary();
    expect(count()).toBe(1);
    // As many lines as before, because only the latest are kept, but others
    await save(['Why five?', 'Because we need tests', 'Fine.', 'Then we have a deal'], id);
    await summary();
    expect(count()).toBe(2);
  });
});

describe('The voice gateway', () => {
  it('speaks with the voice of the role', async () => {
    const { app, learner, synthesize } = await setup();
    const { env } = await import('../src/config/env.js');
    const before = env.INTERNAL_GATEWAY_SECRET;
    env.INTERNAL_GATEWAY_SECRET = 'a-secret-of-more-than-32-characters!!';
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/internal/voice-turn',
      headers: { 'x-internal-gateway-secret': env.INTERNAL_GATEWAY_SECRET },
      payload: {
        userId: learner.id,
        scenarioSlug: 'dispatch-dot-breakdown',
        audioBase64: Buffer.alloc(64, 1).toString('base64'),
      },
    });
    env.INTERNAL_GATEWAY_SECRET = before;
    expect(res.json()).toMatchObject({
      replyText: 'Great. And when can you start?',
      transcript: 'What do you need exactly?',
    });
    expect(synthesize).toHaveBeenCalledWith(expect.objectContaining({ speaker: 'man2' }));
  });
});

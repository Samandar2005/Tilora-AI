import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { analyzeAndUpdateLearnerMemory } from '../src/integrations/learnerMemoryAi.js';
import { audioProviderCooldown, llmProviderCooldown } from '../src/integrations/providerCooldown.js';
import { prepareSpeechText } from '../src/integrations/ttsRouter.js';
import {
  generateWithFallback,
  type RouterResult,
} from '../src/integrations/zeroBudgetRouter.js';
import {
  registerPiiIdentity,
  restorePii,
  runWithPiiVault,
  sanitizeTextForFreeAi,
} from '../src/security/piiFilter.js';
import { buildApp } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const clean = (text: string) => sanitizeTextForFreeAi(text).sanitizedText;
const cleanFor = (displayName: string, text: string, username: string | null = null) =>
  runWithPiiVault(() => {
    registerPiiIdentity({ displayName, username });
    return clean(text);
  });

describe('Names', () => {
  it.each([
    ['My name is Dilnoza Karimova and I work here', 'My name is [NAME] [NAME_2] and I work here'],
    ['my name is ali and i live alone', 'my name is [NAME] and i live alone'],
    ["Hi, I'm Bekzod, nice to meet you", "Hi, I'm [NAME], nice to meet you"],
    ['Call me Shoh. Shoh is short.', 'Call me [NAME]. [NAME] is short.'],
    ['Mening ismim Gulnora', 'Mening ismim [NAME]'],
    ['Меня зовут Алишер', 'Меня зовут [NAME]'],
  ])('hides an introduced name: %s', (input, expected) => {
    expect(clean(input)).toBe(expected);
  });

  it.each([
    "I'm Uzbek and I speak English",
    'My name is difficult to pronounce',
    'Call me later about the load',
    'I am happy, I will go and he said yes',
    'This is a good idea',
  ])('leaves ordinary sentences alone: %s', (text) => {
    expect(clean(text)).toBe(text);
  });

  it('hides the learner’s own name everywhere, in any case or script', () => {
    expect(cleanFor('Dilnoza Karimova', 'dilnoza here. Ask KARIMOVA, it is Dilnoza’s laptop')).toBe(
      '[NAME] here. Ask [NAME_2], it is [NAME]’s laptop',
    );
    expect(cleanFor('Хуршид', 'Khurshid and Xurshid')).toBe('[NAME] and [NAME]');
    expect(cleanFor("G'ulom", 'Gulom, G‘ulom')).toBe('[NAME], [NAME]');
    expect(cleanFor('Ali', 'ask ali_99 now', 'ali_99')).toBe('ask [NAME_2] now');
  });

  it('does not damage sentences when a profile name is an everyday word', () => {
    const text = 'I will study English in the future, my teacher said';
    expect(cleanFor('Will Future', text, 'english')).toBe(text);
    expect(cleanFor('Will', 'My name is Will and I will win')).toBe(
      'My name is [NAME] and I will win',
    );
  });

  it('restores names in the answer on our side, safely inside JSON', () => {
    runWithPiiVault(() => {
      registerPiiIdentity({ displayName: 'Dilnoza', username: null });
      expect(clean('I am Dilnoza')).toBe('I am [NAME]');
      expect(restorePii('Nice to meet you, [NAME]!')).toBe('Nice to meet you, Dilnoza!');
      clean('my email is "odd"@x.uz and test@x.uz');
      const json = restorePii('{"reply":"[NAME], [REDACTED_EMAIL]"}', { insideJson: true });
      expect(JSON.parse(json).reply).toBe('Dilnoza, test@x.uz');
    });
    expect(restorePii('[NAME]')).toBe('[NAME]'); // another request has no access to the value
  });
});

describe('Documents, addresses and phone numbers', () => {
  it.each([
    ['My passport is AA1234567.', 'My passport is [REDACTED_ID].'],
    ['passport number 123456789', 'passport number [REDACTED_ID]'],
    ['I live at 12 Chilonzor street, Tashkent', 'I live at [REDACTED_ADDRESS], Tashkent'],
    ['My address is Navoiy ko‘chasi 5 and I rent', 'My address is [REDACTED_ADDRESS] and I rent'],
    ['Call +998 90 123-45-67 or 91 765 43 21', 'Call [REDACTED_PHONE] or [REDACTED_PHONE_2]'],
  ])('hides %s', (input, expected) => {
    expect(clean(input)).toBe(expected);
  });

  it.each([
    'I live in Tashkent for 5 years',
    'I live in a big house',
    'I studied there in 2019-2023',
    'The load number is 1234567890 and MC1234567 is my MC',
    'Pickup at 1200 Main Street, Dallas',
    'The rate is 2450 dollars for 1 000 miles',
  ])('keeps useful numbers and places: %s', (text) => {
    expect(clean(text)).toBe(text);
  });
});

describe('Text sent to speech providers', () => {
  it('leaves names and contacts out without breaking the sentence', () => {
    runWithPiiVault(() => {
      registerPiiIdentity({ displayName: 'Dilnoza', username: null });
      expect(prepareSpeechText('Nice to meet you, Dilnoza! How are you?')).toBe(
        'Nice to meet you! How are you?',
      );
      expect(prepareSpeechText('Good luck.')).toBe('Good luck.');
      expect(() => prepareSpeechText('Dilnoza')).toThrow();
    });
  });
});

describe('Requests that leave the server', () => {
  const KEYS = ['GROQ_API_KEY', 'DEEPGRAM_API_KEY', 'TOOKEN_CLUB_API_KEY', 'GEMINI_API_KEY'] as const;
  let saved: Record<string, string>;
  let sent: Array<{ host: string; body: string }>;

  beforeEach(() => {
    saved = Object.fromEntries(KEYS.map((k) => [k, env[k]]));
    for (const k of KEYS) env[k] = '';
    llmProviderCooldown.clear();
    audioProviderCooldown.clear();
    sent = [];
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push({ host: new URL(url).host, body: String(init.body) });
      if (url.includes('/v1/speak')) return new Response('RIFF');
      const content = JSON.stringify({
        reply: 'Nice to meet you, [NAME]! Where do you work?',
        ai_partner_reply: 'Welcome, [NAME]!',
        heard_transcript: 'x',
        estimated_cefr: 'B1',
        persona_summary: '[NAME] works in logistics',
        known_facts: ['Phone [REDACTED_PHONE]', 'Likes chess'],
        words: [],
      });
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }));
    });
  });

  afterEach(() => {
    Object.assign(env, saved);
    llmProviderCooldown.clear();
    audioProviderCooldown.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function signUp() {
    const store = new InMemoryTiloraStore();
    const app = await buildApp({ store, quotaGuard: new QuotaGuard(store, null) });
    const { token, user } = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          username: 'dilnoza_99',
          displayName: 'Dilnoza Karimova',
          password: 'test-password',
        },
      })
    ).json();
    const post = (url: string, payload: object) =>
      app.inject({
        method: 'POST',
        url: `/api/v1${url}`,
        headers: { authorization: `Bearer ${token}` },
        payload,
      });
    return { store, user, post };
  }

  it('never contain the learner’s name, username or phone, while answers still use the name', async () => {
    env.GROQ_API_KEY = 'test';
    env.DEEPGRAM_API_KEY = 'test';
    const { post, store, user } = await signUp();
    const said = 'Hello, Dilnoza Karimova speaking, dilnoza_99, my phone is +998 90 123 45 67';

    const coach = await post('/coach/live-voice-turn', {
      textInput: said,
      conversationContext: 'work_it: Dilnoza at work',
      history: [{ role: 'ai', text: 'Hi Dilnoza' }],
    });
    expect(coach.json().analysis.ai_partner_reply).toBe('Welcome, Dilnoza!');

    const roleplay = await post('/chat/turn', {
      scenarioSlug: 'dispatch-rate-negotiation',
      userUtterance: said,
      history: [{ role: 'ai', text: 'Thanks, Ms. Karimova' }],
    });
    expect(JSON.parse(roleplay.json().responseRaw).reply).toBe(
      'Nice to meet you, Dilnoza! Where do you work?',
    );

    expect((await post('/tts/speak', { text: 'Welcome, Dilnoza!' })).statusCode).toBe(200);
    expect((await post('/memory/analyze', {})).statusCode).toBe(200);
    expect((await post('/vocab/daily/generate', { topic: 'Dilnoza job' })).statusCode).toBe(200);

    expect(new Set(sent.map((r) => r.host))).toEqual(
      new Set(['api.groq.com', 'api.deepgram.com']),
    );
    expect(sent.length).toBeGreaterThanOrEqual(5);
    for (const { body } of sent) expect(body).not.toMatch(/dilnoza|karimova|123 45 67/i);

    const memory = await store.getLearnerMemoryProfile(user.id);
    expect(memory?.personaSummary).toBe('learner works in logistics');
    expect(JSON.stringify(memory)).not.toMatch(/dilnoza|karimova|123 45 67/i);
  });

  it('go to untrusted relays only when they carry no learner memory', async () => {
    env.TOOKEN_CLUB_API_KEY = 'test';
    const { post, store, user } = await signUp();
    expect((await post('/coach/live-voice-turn', { textInput: 'Hello there' })).statusCode).toBe(200);
    expect(sent.map((r) => r.host)).toEqual(['api.tooken.club']);

    sent = [];
    await store.upsertLearnerMemoryProfile({
      userId: user.id,
      personaSummary: 'Works at a bank',
      knownFacts: ['Has two children'],
      strengths: [],
      weaknesses: [],
      recurringInterests: [],
      recommendedFocus: [],
      coachDirective: '',
      summaryLocalized: '',
      analyzedTurnsCount: 1,
    });
    await post('/coach/live-voice-turn', { textInput: 'Hello there' });
    await post('/chat/turn', {
      scenarioSlug: 'dispatch-rate-negotiation',
      userUtterance: 'Hello there',
    });
    await post('/vocab/daily/generate', {});
    expect(sent).toEqual([]);

    // A caller that says nothing about relays gets the safe default
    await generateWithFallback('hi', 'speaking_realtime').catch(() => undefined);
    expect(sent).toEqual([]);
  });
});

describe('Learner memory input', () => {
  it('uses the newest chats and only the learner’s own roleplay lines', async () => {
    const store = new InMemoryTiloraStore();
    const user = await store.createLocalAccount({
      username: 'memory_1',
      displayName: 'M',
      password: 'test-password',
    });
    for (let t = 1; t <= 4; t += 1) {
      await store.upsertChatThread({
        userId: user.id,
        kind: 'roleplay',
        title: `t${t}`,
        historyJson: Array.from({ length: 8 }, (_x, i) => [
          { role: 'user' as const, text: `learner-thread${t} line ${i}` },
          { role: 'ai' as const, text: `partner-thread${t} line ${i}` },
        ]).flat(),
        turnsJson: [],
      });
      await new Promise((r) => setTimeout(r, 3));
    }
    let prompt = '';
    await analyzeAndUpdateLearnerMemory(store, user.id, {
      generateFn: async (p) => {
        prompt = p;
        return { data: '{}' } as RouterResult;
      },
    });
    expect(prompt).toContain('learner-thread4');
    expect(prompt).toContain('learner-thread3');
    expect(prompt).not.toContain('learner-thread1');
    expect(prompt).not.toContain('partner-thread');
  });
});

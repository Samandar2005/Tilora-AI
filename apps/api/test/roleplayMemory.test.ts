import { describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import type { GenerateOptions } from '../src/integrations/zeroBudgetRouter.js';
import { buildApp } from '../src/server.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const history = [
  { role: 'ai' as const, text: 'TQL Logistics, what is your MC number?' },
  { role: 'user' as const, text: 'It is 445566, I want the Dallas load.' },
  { role: 'ai' as const, text: 'I can do 2200 dollars.' },
];

async function setup(answer = '{"reply":"Deal. When can you pick up?"}') {
  const store = new InMemoryTiloraStore();
  const llm = vi.fn(async (_prompt: string, _task: string, _options?: GenerateOptions) => ({
    provider: 'groq-llama-3.3' as const,
    data: answer,
    sessionUuid: 'test',
    latencyMs: 1,
    attempts: [],
  }));
  const app = await buildApp({
    store,
    quotaGuard: new QuotaGuard(store, null),
    generateLlmFn: llm,
    analyzeMemoryFn: async () => null,
    transcribeFn: async () => ({
      provider: 'groq-whisper',
      transcript: 'Can you do 2400?',
      latencyMs: 1,
      sessionUuid: 'test',
    }),
    synthesizeFn: async () => ({
      provider: 'kokoro-82m',
      audioBuffer: Buffer.from('x'),
      mimeType: 'audio/wav',
      latencyMs: 1,
    }),
  });
  const { token, user } = (
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'learner', displayName: 'Learner', password: 'test-password' },
    })
  ).json();
  const lastCall = () => {
    const [prompt, , options] = llm.mock.calls.at(-1)!;
    return { prompt, system: options?.systemInstruction ?? '', options };
  };
  return { app, user, headers: { authorization: `Bearer ${token}` }, lastCall };
}

function expectWholeDialogue(prompt: string, latest: string) {
  const positions = [...history.map((h) => h.text), latest].map((text) => prompt.indexOf(text));
  expect(positions.every((p) => p >= 0)).toBe(true);
  expect([...positions].sort((a, b) => a - b)).toEqual(positions);
}

describe('Roleplay remembers the conversation', () => {
  it('sends earlier lines and the scenario character with a typed turn', async () => {
    const { app, headers, lastCall } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/turn',
      headers,
      payload: {
        scenarioSlug: 'dispatch-rate-negotiation',
        userUtterance: 'Can you do 2400?',
        history,
      },
    });
    expect(res.statusCode).toBe(200);
    expectWholeDialogue(lastCall().prompt, 'Can you do 2400?');
    expect(lastCall().system).toContain('American freight broker at TQL Logistics');
  });

  it('does the same for a spoken turn and for the voice gateway', async () => {
    const { app, user, headers, lastCall } = await setup();
    const boundary = 'tilora-test';
    const field = (name: string, value: string) =>
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    const spoken = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/voice-turn',
      headers: { ...headers, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: `${field('scenarioSlug', 'dispatch-rate-negotiation')}${field('historyJson', JSON.stringify(history))}--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\nxxxx\r\n--${boundary}--\r\n`,
    });
    expect(spoken.statusCode).toBe(200);
    expectWholeDialogue(lastCall().prompt, 'Can you do 2400?');

    const gateway = await app.inject({
      method: 'POST',
      url: '/api/v1/internal/voice-turn',
      headers: { 'x-internal-gateway-secret': env.INTERNAL_GATEWAY_SECRET },
      payload: {
        userId: user.id,
        scenarioSlug: 'dispatch-rate-negotiation',
        audioBase64: Buffer.alloc(64).toString('base64'),
        history,
      },
    });
    expect(gateway.statusCode).toBe(200);
    expectWholeDialogue(lastCall().prompt, 'Can you do 2400?');
    expect(lastCall().system).toContain('American freight broker');
  });

  it('scores an exam on all answers and asks the next question', async () => {
    const { app, headers, lastCall } = await setup(
      '```json\n{"reply":"What do you like about it?","estimated_score":"IELTS 6.0"}\n```',
    );
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/chat/turn',
      headers,
      payload: {
        scenarioSlug: 'ielts-part1-hometown',
        userUtterance: 'It is quiet and green.',
        history: [{ role: 'user', text: 'I am from Samarkand.' }],
      },
    });
    expect(lastCall().prompt).toContain('I am from Samarkand.');
    expect(lastCall().system).toMatch(/ask one new question/i);
    expect(JSON.parse(res.json().responseRaw)).toEqual({
      reply: 'What do you like about it?',
      estimated_score: 'IELTS 6.0',
    });
  });

  it('asks the next provider when an answer has no usable reply', async () => {
    const { app, headers, lastCall } = await setup();
    await app.inject({
      method: 'POST',
      url: '/api/v1/chat/turn',
      headers,
      payload: { scenarioSlug: 'dispatch-rate-negotiation', userUtterance: 'Hi' },
    });
    const validate = lastCall().options?.validateOutput;
    expect(validate?.('{"reply":"Sure."}')).toBe(true);
    expect(validate?.('{"hints":{}}')).toBe(false);
    expect(validate?.('Sorry, I cannot')).toBe(false);
  });
});

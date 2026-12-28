import { afterEach, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { forgetAzureDoor } from '../src/integrations/azureDoor.js';
import { ProviderCooldownMap } from '../src/integrations/providerCooldown.js';
import { generateWithFallback } from '../src/integrations/zeroBudgetRouter.js';

const { AZURE_OPENAI_ENDPOINT } = env;
afterEach(() => {
  env.AZURE_OPENAI_ENDPOINT = AZURE_OPENAI_ENDPOINT;
  vi.unstubAllGlobals();
  forgetAzureDoor();
});

it('asks OpenAI at Azure with the identity of the server when Google is busy', async () => {
  env.AZURE_OPENAI_ENDPOINT = 'https://ai.example/';
  const asked: Array<{ url: string; auth: string; model: string }> = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.includes('169.254.169.254')) {
      return Response.json({ access_token: 'pass', expires_in: '3600' });
    }
    const { model } = JSON.parse(String(init.body)) as { model: string };
    asked.push({ url, auth: new Headers(init.headers).get('authorization') ?? '', model });
    if (model === 'gpt-4o') return new Response('busy', { status: 429 });
    return Response.json({ choices: [{ message: { content: 'Salom' } }] });
  });
  const answer = await generateWithFallback('Salom', 'uz_talk', {
    customChain: ['azure-openai'],
    cooldownTracker: new ProviderCooldownMap('test'),
  });
  expect(answer).toMatchObject({ provider: 'azure-openai', data: 'Salom' });
  const url = 'https://ai.example/openai/v1/chat/completions';
  expect(asked).toEqual([
    { url, auth: 'Bearer pass', model: 'gpt-4o' },
    { url, auth: 'Bearer pass', model: 'gpt-4.1-mini' },
  ]);
});

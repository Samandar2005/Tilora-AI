import { describe, expect, it, vi } from 'vitest';
import { env, getActiveGeminiKey } from '../src/config/env.js';
import { AzureF0QuotaTracker } from '../src/integrations/azureF0.js';
import { parseJsonClean } from '../src/integrations/jsonExtractor.js';
import { ProviderCooldownMap } from '../src/integrations/providerCooldown.js';
import {
  generateWithFallback,
  getLlmProvidersStatusSnapshot,
  LLM_PROVIDER_REGISTRY,
  ProviderNotConfiguredError,
  ProviderUnavailableError,
  resolveChainOrder,
} from '../src/integrations/zeroBudgetRouter.js';

describe('ZeroBudgetRouter & Key Isolation', () => {
  it('selects strictly one Gemini key per APP_ENV and never rotates', () => {
    const keys = {
      GEMINI_API_KEY_DEV: 'dev-key',
      GEMINI_API_KEY_STAGING: 'staging-key',
      GEMINI_API_KEY_PROD: 'prod-key',
      GEMINI_API_KEY_CONTENT: 'content-key',
    };

    expect(getActiveGeminiKey({ ...keys, APP_ENV: 'development' })).toEqual({
      key: 'dev-key',
      role: 'dev',
    });
    expect(getActiveGeminiKey({ ...keys, APP_ENV: 'production' })).toEqual({
      key: 'prod-key',
      role: 'prod',
    });
    expect(getActiveGeminiKey({ ...keys, APP_ENV: 'staging' })).toEqual({
      key: 'staging-key',
      role: 'staging',
    });
    expect(getActiveGeminiKey({ ...keys, APP_ENV: 'content' })).toEqual({
      key: 'content-key',
      role: 'content',
    });
  });

  it('falls back from Gemini (429) -> Groq (503) -> Cerebras (ETIMEDOUT) -> OpenRouter in <500ms', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const res = await generateWithFallback('Analyze my pronunciation', 'uz_feedback', {
      adapters: {
        'gemini-flash-free': async () => {
          throw new ProviderUnavailableError('Rate limit', { status: 429 });
        },
        'groq-llama-3.3': async () => {
          throw new ProviderUnavailableError('Service unavailable', { status: 503 });
        },
        'cerebras-llama': async () => {
          throw new ProviderUnavailableError('Timeout', { code: 'ETIMEDOUT' });
        },
        'openrouter-free': async () => '{"ok":true}',
      },
    });

    expect(res.provider).toBe('openrouter-free');
    expect(res.data).toBe('{"ok":true}');
    expect(res.latencyMs).toBeLessThan(500);
    expect(res.attempts.map((a) => `${a.provider}:${a.status}`)).toEqual([
      'gemini-flash-free:fallback_error',
      'azure-openai:skipped_unconfigured',
      'groq-llama-3.3:fallback_error',
      'cerebras-llama:fallback_error',
      'openrouter-free:success',
    ]);
  });

  it('asks Gemini first, and Groq when Gemini cannot answer', async () => {
    const order: string[] = [];

    const res = await generateWithFallback('Let us negotiate freight rate.', 'en_roleplay', {
      adapters: {
        'groq-llama-3.3': async () => {
          order.push('groq');
          return 'What rate do you have in mind?';
        },
        'gemini-flash-free': async () => {
          order.push('gemini');
          throw new ProviderNotConfiguredError('gemini-flash-free');
        },
      },
    });

    expect(order).toEqual(['gemini', 'groq']);
    expect(res.provider).toBe('groq-llama-3.3');
  });

  it('also falls back cleanly on HTTP 401 (bad key) or 404 (deprecated model)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const res = await generateWithFallback('Ping', 'en_roleplay', {
      adapters: {
        'groq-llama-3.3': async () => {
          throw new ProviderUnavailableError('Model retired', { status: 404 });
        },
        'gemini-flash-free': async () => {
          throw new ProviderUnavailableError('Unauthorized', { status: 401 });
        },
        'cerebras-llama': async () => 'pong',
      },
    });

    expect(res.provider).toBe('cerebras-llama');
    expect(res.data).toBe('pong');
  });

  it('triggers Azure F0 -> Gemini Native Audio switchover at 85% monthly quota', () => {
    const tracker = new AzureF0QuotaTracker(18000, 0.85); // 300 min/month
    tracker.recordUsage(15000);
    expect(tracker.isNearMonthlyLimit()).toBe(false);

    tracker.recordUsage(300); // 15300 / 18000 = 85%
    expect(tracker.isNearMonthlyLimit()).toBe(true);
  });

  it('registers all 19 free & one-time credit providers across 4 routing rows', () => {
    const names = Object.keys(LLM_PROVIDER_REGISTRY);
    expect(names).toHaveLength(19);
    expect(names).toEqual(
      expect.arrayContaining([
        'groq-llama-3.3',
        'cerebras-llama',
        'sambanova',
        'gemini-flash-free',
        'openrouter-free',
        'nvidia-nim',
        'github-models',
        'cloudflare-workers-ai',
        'zai-flash',
        'token-harbor',
        'tooken-club',
        'baseten',
        'alibaba-qwen',
        'scaleway',
        'fireworks-ai',
        'nebius-ai',
        'unikey',
        'opencode-zen',
      ]),
    );
    const snapshot = getLlmProvidersStatusSnapshot(new ProviderCooldownMap('snap'));
    expect(snapshot).toHaveLength(19);
  });

  it('locks 402 credit-exhausted one-time providers in cooldown and skips on subsequent calls', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cooldown = new ProviderCooldownMap('credit-test');
    let tookenCalls = 0;

    const first = await generateWithFallback('Hello partner', 'speaking_realtime', {
      cooldownTracker: cooldown,
      customChain: ['tooken-club', 'baseten'],
      adapters: {
        'tooken-club': async () => {
          tookenCalls += 1;
          throw new ProviderUnavailableError('Payment Required', { status: 402 });
        },
        baseten: async () => 'Baseten overflow reply',
      },
    });
    expect(first.provider).toBe('baseten');
    expect(tookenCalls).toBe(1);
    expect(cooldown.getEntry('tooken-club')?.category).toBe('credit_exhausted');

    // Simulated restart/second call with direct registry policy bypass check:
    expect(cooldown.isCoolingDown('tooken-club')).toBe(true);
  });

  it('blocks NVIDIA NIM in production by policy and protects Cerebras 5 RPM locally', () => {
    const prevEnv = env.APP_ENV;
    const prevAllow = env.NVIDIA_NIM_ALLOW_PROD;
    try {
      env.APP_ENV = 'production';
      env.NVIDIA_NIM_ALLOW_PROD = false;
      expect(LLM_PROVIDER_REGISTRY['nvidia-nim'].isPolicyAllowed()).toEqual({
        allowed: false,
        reason: 'nvidia_nim_prototype_only_in_prod',
      });

      env.APP_ENV = 'development';
      expect(LLM_PROVIDER_REGISTRY['nvidia-nim'].isPolicyAllowed().allowed).toBe(true);
    } finally {
      env.APP_ENV = prevEnv;
      env.NVIDIA_NIM_ALLOW_PROD = prevAllow;
    }

    const rpmGuard = new ProviderCooldownMap('rpm-guard');
    for (let i = 0; i < 5; i += 1) {
      expect(rpmGuard.tryConsumeRpmSlot('cerebras-llama', 5, 10_000 + i * 100)).toBe(true);
    }
    expect(rpmGuard.tryConsumeRpmSlot('cerebras-llama', 5, 15_000)).toBe(false);
    expect(rpmGuard.tryConsumeRpmSlot('cerebras-llama', 5, 75_000)).toBe(true);
  });

  it('auto-downgrades HTTP 400 response_format on OpenAI-compatible providers and strips <think> tags', async () => {
    const prevKey = env.ZAI_API_KEY;
    env.ZAI_API_KEY = 'zai-test-key';

    const seenBodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      seenBodies.push(parsedBody);
      if (parsedBody.response_format) {
        return new Response('response_format json_object unsupported', { status: 400 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '<think>reasoning</think>\n{"reply":"OK","ok":true}' } }],
          usage: { total_tokens: 42 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const res = await generateWithFallback('Return JSON', 'batch_vocab_uz', {
        jsonMode: true,
        customChain: ['zai-flash'],
      });
      expect(res.provider).toBe('zai-flash');
      expect(seenBodies).toHaveLength(2);
      expect(seenBodies[0].response_format).toEqual({ type: 'json_object' });
      expect(seenBodies[1].response_format).toBeUndefined();
      expect(parseJsonClean(res.data)).toEqual({ reply: 'OK', ok: true });
    } finally {
      env.ZAI_API_KEY = prevKey;
      vi.unstubAllGlobals();
    }
  });

  it('preserves Row 4 one-time credits on free_only tasks and strips PII across relays', async () => {
    let seenPrompt = '';
    const batchRes = await generateWithFallback(
      'Generate words for ali@example.com +998901234567 @ali_user',
      'batch_vocab_uz',
      {
        preferTier: 'free_only',
        customChain: ['tooken-club', 'zai-flash'],
        adapters: {
          'tooken-club': async () => {
            throw new ProviderNotConfiguredError('tooken-club');
          },
          'zai-flash': async ({ prompt }) => {
            seenPrompt = prompt;
            return '{"words":[]}';
          },
        },
      },
    );
    expect(batchRes.provider).toBe('zai-flash');
    expect(seenPrompt).not.toContain('ali@example.com');
    expect(seenPrompt).not.toContain('901234567');
    expect(seenPrompt).not.toContain('@ali_user');

    const overflowRes = await generateWithFallback('Peak hour turn', 'speaking_realtime', {
      customChain: ['groq-llama-3.3', 'tooken-club', 'baseten'],
      adapters: {
        'groq-llama-3.3': async () => {
          throw new ProviderUnavailableError('429 TPD', { status: 429 });
        },
        'tooken-club': async () => {
          throw new ProviderUnavailableError('Timeout', { code: 'ETIMEDOUT' });
        },
        baseten: async () => '{"reply":"Recovered via Row 4"}',
      },
    });
    expect(overflowRes.provider).toBe('baseten');
  });

  it('enforces Cloudflare daily neuron budget and Token Harbor weekly cooldown', () => {
    const tracker = new ProviderCooldownMap('cf-th');
    tracker.recordUsage('cloudflare-workers-ai', { success: true, estimatedNeurons: 9_600 }, 50_000);
    expect(
      tracker.isDailyBudgetExceeded('cloudflare-workers-ai', { maxDailyNeurons: 9_500 }, 50_000),
    ).toBe(true);

    expect(LLM_PROVIDER_REGISTRY['token-harbor'].cooldownOn429).toBe('weekly_limit');
  });

  it('orders official/EU credits before untrusted relays and blocks relays on long_context_analysis', async () => {
    const order = resolveChainOrder('speaking_realtime');
    expect(order.indexOf('baseten')).toBeLessThan(order.indexOf('tooken-club'));
    expect(order.indexOf('scaleway')).toBeLessThan(order.indexOf('tooken-club'));

    const prevTookenKey = env.TOOKEN_CLUB_API_KEY;
    const prevChainAnalysis = env.LLM_CHAIN_ANALYSIS;
    env.TOOKEN_CLUB_API_KEY = 'tmp-relay-test-key';
    env.LLM_CHAIN_ANALYSIS = 'tooken-club,baseten';
    try {
      const res = await generateWithFallback('Analyze learner profile', 'long_context_analysis', {
        adapters: {
          baseten: async () => '{"persona_summary":"ok"}',
        },
      });
      expect(res.provider).toBe('baseten');
      const tookenAttempt = res.attempts.find((a) => a.provider === 'tooken-club');
      expect(tookenAttempt?.status).toBe('skipped_policy');
    } finally {
      env.TOOKEN_CLUB_API_KEY = prevTookenKey;
      env.LLM_CHAIN_ANALYSIS = prevChainAnalysis;
    }
  });

  it('quarantines providers after 2 consecutive transient timeouts and tracks latency', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cooldown = new ProviderCooldownMap('transient-quarantine');

    for (let i = 0; i < 2; i += 1) {
      const res = await generateWithFallback('Hello', 'speaking_realtime', {
        cooldownTracker: cooldown,
        customChain: ['zai-flash', 'groq-llama-3.3'],
        adapters: {
          'zai-flash': async () => {
            throw new ProviderUnavailableError('Timeout', { code: 'ETIMEDOUT' });
          },
          'groq-llama-3.3': async () => 'Groq OK',
        },
      });
      expect(res.provider).toBe('groq-llama-3.3');
    }

    expect(cooldown.isCoolingDown('zai-flash')).toBe(true);
    expect(cooldown.getDailyUsage('groq-llama-3.3').avgLatencyMs).toBeGreaterThanOrEqual(0);
  });
});

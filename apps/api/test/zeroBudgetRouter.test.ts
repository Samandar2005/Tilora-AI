import { describe, expect, it, vi } from 'vitest';
import { getActiveGeminiKey } from '../src/config/env.js';
import { AzureF0QuotaTracker } from '../src/integrations/azureF0.js';
import {
  generateWithFallback,
  ProviderNotConfiguredError,
  ProviderUnavailableError,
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
      'groq-llama-3.3:fallback_error',
      'cerebras-llama:fallback_error',
      'openrouter-free:success',
    ]);
  });

  it('uses Groq first for en_roleplay and skips unconfigured providers cleanly', async () => {
    const order: string[] = [];

    const res = await generateWithFallback('Let us negotiate freight rate.', 'en_roleplay', {
      adapters: {
        'groq-llama-3.3': async () => {
          order.push('groq');
          throw new ProviderNotConfiguredError('groq-llama-3.3');
        },
        'gemini-flash-free': async () => {
          order.push('gemini');
          return 'What rate do you have in mind?';
        },
      },
    });

    expect(order).toEqual(['groq', 'gemini']);
    expect(res.provider).toBe('gemini-flash-free');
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
});

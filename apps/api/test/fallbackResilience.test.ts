import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { analyzeAccentWithGeminiNativeAudio } from '../src/integrations/accentAnalyzer.js';
import { audioProviderCooldown } from '../src/integrations/providerCooldown.js';
import { transcribeWithFallback } from '../src/integrations/sttRouter.js';
import { synthesizeWithFallback } from '../src/integrations/ttsRouter.js';
import {
  generateWithFallback,
  isFallbackEligibleError,
  ProviderUnavailableError,
} from '../src/integrations/zeroBudgetRouter.js';

const KEYS = [
  'DEEPGRAM_API_KEY',
  'GROQ_API_KEY',
  'KOKORO_TTS_URL',
  'CLOUDFLARE_ACCOUNT_ID',
  'AZURE_SPEECH_KEY',
  'FIREWORKS_API_KEY',
  'GEMINI_API_KEY',
  'GEMINI_API_KEY_DEV',
] as const;
let savedEnv: Record<string, string>;

beforeEach(() => {
  savedEnv = Object.fromEntries(KEYS.map((k) => [k, env[k]]));
  for (const k of KEYS) env[k] = '';
  audioProviderCooldown.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  Object.assign(env, savedEnv);
  audioProviderCooldown.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** `fetch` stand-in that fails exactly like the real one when its signal is aborted. */
const hangUntilAborted = (init: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
  });

describe('LLM chain continues after any provider failure', () => {
  it.each([
    [
      'unknown host',
      Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }),
    ],
    ['model retired (HTTP 410)', new ProviderUnavailableError('gone', { status: 410 })],
    ['HTML page instead of JSON', new SyntaxError('Unexpected token <')],
    ['aborted fetch', new DOMException('This operation was aborted', 'AbortError')],
    ['unexpected adapter bug', new Error('boom')],
  ])('%s', async (_name, failure) => {
    const res = await generateWithFallback('hi', 'speaking_realtime', {
      adapters: {
        'groq-llama-3.3': async () => {
          throw failure;
        },
        'cerebras-llama': async () => 'ok',
      },
    });
    expect(res.provider).toBe('cerebras-llama');
    const failed = res.attempts.find((attempt) => attempt.provider === 'groq-llama-3.3');
    expect(failed).toMatchObject({ status: 'fallback_error' });
  });

  it('stops waiting for a provider that ignores its timeout', async () => {
    const started = performance.now();
    await expect(
      generateWithFallback('hi', 'speaking_realtime', {
        totalBudgetMs: 700,
        customChain: ['gemini-flash-free'],
        adapters: { 'gemini-flash-free': () => new Promise<string>(() => undefined) },
      }),
    ).rejects.toThrow(/provayderlar/);
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it('classifies real network errors from fetch', async () => {
    const dnsError = await fetch('http://tilora-test.invalid/').catch((e: unknown) => e);
    expect(isFallbackEligibleError(dnsError)).toMatchObject({ eligible: true });

    const server: Server = createServer(() => undefined);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address() as AddressInfo;
    const abortError = await fetch(`http://127.0.0.1:${port}/`, {
      signal: AbortSignal.timeout(30),
    }).catch((e: unknown) => e);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 30);
    const legacyAbortError = await fetch(`http://127.0.0.1:${port}/`, {
      signal: controller.signal,
    }).catch((e: unknown) => e);
    server.closeAllConnections();
    server.close();

    expect(isFallbackEligibleError(abortError)).toEqual({
      eligible: true,
      code: 'TimeoutError',
      shouldCooldown: false,
    });
    expect(isFallbackEligibleError(legacyAbortError)).toMatchObject({
      eligible: true,
      code: 'AbortError',
    });
  });
});

describe('Audio chains continue after a timeout', () => {
  it('moves speech-to-text from a hanging Deepgram to Groq, then skips Deepgram', async () => {
    env.DEEPGRAM_API_KEY = 'test';
    env.GROQ_API_KEY = 'test';
    const hosts: string[] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      hosts.push(new URL(url).host);
      return url.includes('deepgram')
        ? hangUntilAborted(init)
        : Promise.resolve(new Response('{"text":"hello there"}'));
    });
    const run = () =>
      transcribeWithFallback({ audioBuffer: Buffer.alloc(8), mimeType: 'audio/wav', timeoutMs: 40 });

    expect(await run()).toMatchObject({ provider: 'groq-whisper', transcript: 'hello there' });
    await run();
    await run(); // two timeouts in a row quarantine Deepgram
    expect(hosts.filter((h) => h.includes('deepgram'))).toHaveLength(2);
  });

  it('moves text-to-speech from an unreadable response to the next provider', async () => {
    env.KOKORO_TTS_URL = 'http://kokoro.test';
    env.DEEPGRAM_API_KEY = 'test';
    vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
      url.includes('kokoro') ? hangUntilAborted(init) : Promise.resolve(new Response('RIFF')),
    );
    const res = await synthesizeWithFallback({ text: `fallback ${Date.now()}`, timeoutMs: 40 });
    expect(res.provider).toBe('deepgram-aura');
  });

  it('never guesses pronunciation from a transcript when no model can listen', async () => {
    env.GROQ_API_KEY = 'test';
    const urls: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      urls.push(url);
      return Promise.resolve(new Response('{"text":"I sink this is varm"}'));
    });
    await expect(
      analyzeAccentWithGeminiNativeAudio({
        audioBuffer: Buffer.alloc(8),
        mimeType: 'audio/wav',
        expectedTextOrPrompt: 'I think this is warm.',
        targetAccent: 'US',
        uiLang: 'uz_latn',
      }),
    ).rejects.toMatchObject({ statusCode: 503, publicCode: 'PRONUNCIATION_UNAVAILABLE' });
    expect(urls).toEqual([]);
  });
});

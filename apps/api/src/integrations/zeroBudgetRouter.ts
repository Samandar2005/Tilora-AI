import { GoogleGenAI } from '@google/genai';
import { env, getActiveGeminiKey } from '../config/env.js';
import { createAnonymousSessionUuid, sanitizeTextForFreeAi } from '../security/piiFilter.js';

export type CoachTask = 'uz_feedback' | 'en_roleplay' | 'hints_fast';

export type LlmProviderName =
  | 'gemini-flash-free'
  | 'groq-llama-3.3'
  | 'cerebras-llama'
  | 'openrouter-free';

export interface GenerateOptions {
  systemInstruction?: string;
  jsonMode?: boolean;
  jsonSchema?: Record<string, unknown>;
  temperature?: number;
  timeoutMs?: number;
  sessionUuid?: string;
  /** Optional dependency injection for tests simulating 429 / 5xx / ETIMEDOUT */
  adapters?: Partial<Record<LlmProviderName, ProviderCallFn>>;
}

export interface RouterAttempt {
  provider: LlmProviderName;
  status: 'success' | 'fallback_error' | 'skipped_unconfigured';
  errorCode?: string | number;
  durationMs: number;
}

export interface RouterResult {
  provider: LlmProviderName;
  data: string;
  sessionUuid: string;
  latencyMs: number;
  attempts: RouterAttempt[];
}

export type ProviderCallFn = (ctx: {
  prompt: string;
  systemInstruction?: string;
  jsonMode: boolean;
  jsonSchema?: Record<string, unknown>;
  temperature: number;
  timeoutMs: number;
  sessionUuid: string;
}) => Promise<string>;

export class ProviderUnavailableError extends Error {
  public readonly status?: number;
  public readonly code?: string;

  constructor(message: string, opts?: { status?: number; code?: string }) {
    super(message);
    this.name = 'ProviderUnavailableError';
    this.status = opts?.status;
    this.code = opts?.code;
  }
}

export class ProviderNotConfiguredError extends Error {
  constructor(provider: string) {
    super(`Provider not configured: ${provider}`);
    this.name = 'ProviderNotConfiguredError';
  }
}

export function isFallbackEligibleError(err: unknown): { eligible: boolean; code: string | number } {
  if (!err || typeof err !== 'object') {
    return { eligible: false, code: 'UNKNOWN' };
  }
  const e = err as {
    status?: number;
    statusCode?: number;
    code?: string;
    name?: string;
    response?: { status?: number };
    cause?: { code?: string };
  };

  const httpStatus = e.status ?? e.statusCode ?? e.response?.status;
  if (
    typeof httpStatus === 'number' &&
    (httpStatus === 429 ||
      httpStatus === 404 ||
      httpStatus === 401 ||
      httpStatus === 403 ||
      httpStatus >= 500)
  ) {
    return { eligible: true, code: httpStatus };
  }

  const errCode = e.code ?? e.cause?.code ?? e.name;
  if (
    errCode === 'ETIMEDOUT' ||
    errCode === 'ECONNRESET' ||
    errCode === 'ECONNABORTED' ||
    errCode === 'AbortError' ||
    errCode === 'TimeoutError' ||
    errCode === 'APIConnectionTimeoutError' ||
    errCode === 'APIConnectionError'
  ) {
    return { eligible: true, code: errCode };
  }

  return { eligible: false, code: httpStatus ?? errCode ?? 'UNKNOWN' };
}

async function callGeminiFlash(ctx: Parameters<ProviderCallFn>[0]): Promise<string> {
  const { key } = getActiveGeminiKey(env);
  if (!key) {
    throw new ProviderNotConfiguredError('gemini-flash-free');
  }

  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      apiVersion: 'v1beta',
      timeout: Math.max(10_000, ctx.timeoutMs),
    },
  });

  const interaction = await ai.interactions.create({
    model: env.GEMINI_FLASH_MODEL,
    input: ctx.prompt,
    system_instruction: ctx.systemInstruction,
    store: false, // Privacy rule (Section 6.2): do not retain free-tier interactions
    generation_config: {
      temperature: ctx.temperature,
    },
    ...(ctx.jsonMode
      ? {
          response_format: ctx.jsonSchema
            ? {
                type: 'text' as const,
                mime_type: 'application/json' as const,
                schema: ctx.jsonSchema,
              }
            : {
                type: 'text' as const,
                mime_type: 'application/json' as const,
              },
        }
      : {}),
  });

  const text = interaction.output_text;
  if (!text) {
    throw new ProviderUnavailableError('Empty response from Gemini Interactions API', {
      status: 502,
    });
  }
  return text;
}

async function callOpenAiCompatibleProvider(opts: {
  providerName: LlmProviderName;
  endpoint: string;
  apiKey: string;
  model: string;
  extraHeaders?: Record<string, string>;
  ctx: Parameters<ProviderCallFn>[0];
}): Promise<string> {
  if (!opts.apiKey) {
    throw new ProviderNotConfiguredError(opts.providerName);
  }

  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (opts.ctx.systemInstruction) {
    messages.push({ role: 'system', content: opts.ctx.systemInstruction });
  }
  messages.push({ role: 'user', content: opts.ctx.prompt });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.ctx.timeoutMs);

  try {
    const response = await fetch(opts.endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.apiKey}`,
        ...(opts.extraHeaders ?? {}),
      },
      body: JSON.stringify({
        model: opts.model,
        messages,
        temperature: opts.ctx.temperature,
        ...(opts.ctx.jsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
    });

    if (!response.ok) {
      const bodyText = await response.text().catch(() => '');
      throw new ProviderUnavailableError(
        `${opts.providerName} HTTP ${response.status}: ${bodyText.slice(0, 200)}`,
        { status: response.status },
      );
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) {
      throw new ProviderUnavailableError(`Empty content from ${opts.providerName}`, {
        status: 502,
      });
    }
    return content;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ProviderUnavailableError(`${opts.providerName} timed out`, {
        code: 'ETIMEDOUT',
      });
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

const DEFAULT_ADAPTERS: Record<LlmProviderName, ProviderCallFn> = {
  'gemini-flash-free': callGeminiFlash,
  'groq-llama-3.3': (ctx) =>
    callOpenAiCompatibleProvider({
      providerName: 'groq-llama-3.3',
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: env.GROQ_API_KEY,
      model: env.GROQ_LLM_MODEL,
      ctx,
    }),
  'cerebras-llama': (ctx) =>
    callOpenAiCompatibleProvider({
      providerName: 'cerebras-llama',
      endpoint: 'https://api.cerebras.ai/v1/chat/completions',
      apiKey: env.CEREBRAS_API_KEY,
      model: env.CEREBRAS_LLM_MODEL,
      ctx,
    }),
  'openrouter-free': (ctx) =>
    callOpenAiCompatibleProvider({
      providerName: 'openrouter-free',
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: env.OPENROUTER_API_KEY,
      model: env.OPENROUTER_LLM_MODEL,
      extraHeaders: {
        'HTTP-Referer': 'https://tilora.uz',
        'X-Title': 'Tilora AI',
      },
      ctx,
    }),
};

/**
 * $0 Multi-Provider Fallback Router (Section 3.4).
 * Strips PII before dispatching and transitions across providers on 429 / 5xx / timeout.
 */
export async function generateWithFallback(
  prompt: string,
  task: CoachTask,
  options: GenerateOptions = {},
): Promise<RouterResult> {
  const sessionUuid = options.sessionUuid ?? createAnonymousSessionUuid();
  const sanitizedPrompt = sanitizeTextForFreeAi(prompt, sessionUuid).sanitizedText;
  const sanitizedSystem = options.systemInstruction
    ? sanitizeTextForFreeAi(options.systemInstruction, sessionUuid).sanitizedText
    : undefined;

  // Uzbek analysis prefers Gemini first; fast English roleplay/hints prefer Groq first.
  const chainOrder: LlmProviderName[] =
    task === 'uz_feedback'
      ? ['gemini-flash-free', 'groq-llama-3.3', 'cerebras-llama', 'openrouter-free']
      : ['groq-llama-3.3', 'gemini-flash-free', 'cerebras-llama', 'openrouter-free'];

  const attempts: RouterAttempt[] = [];
  const totalStart = performance.now();

  for (const providerName of chainOrder) {
    const adapter = options.adapters?.[providerName] ?? DEFAULT_ADAPTERS[providerName];
    const stepStart = performance.now();

    try {
      const data = await adapter({
        prompt: sanitizedPrompt,
        systemInstruction: sanitizedSystem,
        jsonMode: options.jsonMode ?? false,
        jsonSchema: options.jsonSchema,
        temperature: options.temperature ?? 0.4,
        timeoutMs: options.timeoutMs ?? 12_000,
        sessionUuid,
      });

      const durationMs = Math.round(performance.now() - stepStart);
      attempts.push({ provider: providerName, status: 'success', durationMs });

      return {
        provider: providerName,
        data,
        sessionUuid,
        latencyMs: Math.round(performance.now() - totalStart),
        attempts,
      };
    } catch (err) {
      const durationMs = Math.round(performance.now() - stepStart);

      if (err instanceof ProviderNotConfiguredError) {
        attempts.push({
          provider: providerName,
          status: 'skipped_unconfigured',
          durationMs,
        });
        continue;
      }

      const { eligible, code } = isFallbackEligibleError(err);
      if (eligible) {
        console.warn(
          `[ZeroBudgetRouter] ${providerName} band (${code}), zaxiraga o'tilmoqda...`,
        );
        attempts.push({
          provider: providerName,
          status: 'fallback_error',
          errorCode: code,
          durationMs,
        });
        continue;
      }

      throw err;
    }
  }

  throw new Error(
    "Barcha bepul AI provayderlar vaqtincha band yoki sozlanmagan. 30 soniyadan keyin urinib ko'ring.",
  );
}

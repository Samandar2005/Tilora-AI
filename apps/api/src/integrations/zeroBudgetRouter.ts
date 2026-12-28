import { GoogleGenAI } from '@google/genai';
import { env, getActiveGeminiKey } from '../config/env.js';
import { tokenOfServer } from './azureDoor.js';
import {
  createAnonymousSessionUuid,
  restorePii,
  sanitizeTextForFreeAi,
} from '../security/piiFilter.js';
import {
  computeCooldownDurationMs,
  llmProviderCooldown,
  ProviderCooldownMap,
  type CooldownCategory,
} from './providerCooldown.js';

export type CoachTask =
  | 'uz_feedback'
  | 'en_roleplay'
  | 'hints_fast'
  | 'speaking_realtime'
  /** The corrections of one turn: wanted soon, but written in the learner's language. */
  | 'talk_analysis'
  /** A talk in Uzbek: wanted as soon as in English, but only from models that write Uzbek well. */
  | 'uz_talk'
  | 'long_context_analysis'
  | 'batch_vocab_uz';

export type LlmProviderName =
  | 'gemini-flash-free'
  /** Paid from the credit of the account, and steady when Google is busy. */
  | 'azure-openai'
  | 'groq-llama-3.3'
  | 'cerebras-llama'
  | 'openrouter-free'
  | 'nvidia-nim'
  | 'github-models'
  | 'cloudflare-workers-ai'
  | 'zai-flash'
  | 'token-harbor'
  | 'tooken-club'
  | 'baseten'
  | 'alibaba-qwen'
  | 'scaleway'
  | 'sambanova'
  | 'fireworks-ai'
  | 'nebius-ai'
  | 'unikey'
  | 'opencode-zen';

export type ProviderRow = 1 | 2 | 3 | 4;
export type ProviderBillingMode =
  | 'recurring_free'
  | 'weekly_free'
  | 'one_time_credit'
  | 'promo_ephemeral';
export type ProviderTrustTier =
  | 'official'
  | 'eu_gdpr'
  | 'prototype_only'
  | 'relay_untrusted'
  | 'promo_ephemeral';

export interface GenerateOptions {
  systemInstruction?: string;
  jsonMode?: boolean;
  jsonSchema?: Record<string, unknown>;
  temperature?: number;
  timeoutMs?: number;
  /** Hard wall-clock deadline across fallback attempts so real-time voice never stalls */
  totalBudgetMs?: number;
  sessionUuid?: string;
  /** Skip Row 4 one-time credit buffers for non-critical background jobs */
  preferTier?: 'allow_credit_buffer' | 'free_only';
  /** Allow untrusted relays/ephemeral promos. Only for prompts without learner memory. */
  allowUntrustedRelays?: boolean;
  /** Optional validator; returning false triggers fallback to next healthy provider */
  validateOutput?: (raw: string) => boolean;
  /** Override fallback order explicitly */
  customChain?: LlmProviderName[];
  /** Optional isolated cooldown map for tests */
  cooldownTracker?: ProviderCooldownMap;
  /** Optional dependency injection for tests simulating 429 / 402 / 5xx / ETIMEDOUT */
  adapters?: Partial<Record<LlmProviderName, ProviderCallFn>>;
}

export interface RouterAttempt {
  provider: LlmProviderName;
  status:
    | 'success'
    | 'fallback_error'
    | 'skipped_unconfigured'
    | 'skipped_cooldown'
    | 'skipped_policy';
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
  task: CoachTask;
  cooldownTracker: ProviderCooldownMap;
  /** Whether an answer can be used. A provider with several models asks the next one itself. */
  isUsable?: (raw: string) => boolean;
  /** What is left of the time of the whole chain. */
  budgetMs: number;
  /** Nobody is left to ask after this provider, so it is worth trying longer. */
  isLast: boolean;
}) => Promise<string>;

export class ProviderUnavailableError extends Error {
  public readonly status?: number;
  public readonly code?: string;
  public readonly responseBody?: string;

  constructor(
    message: string,
    opts?: { status?: number; code?: string; responseBody?: string },
  ) {
    super(message);
    this.name = 'ProviderUnavailableError';
    this.status = opts?.status;
    this.code = opts?.code;
    this.responseBody = opts?.responseBody;
  }
}

export class ProviderNotConfiguredError extends Error {
  constructor(provider: string) {
    super(`Provider not configured: ${provider}`);
    this.name = 'ProviderNotConfiguredError';
  }
}

const NETWORK_ERROR_NAMES = new Set([
  'AbortError',
  'TimeoutError',
  'APIConnectionError',
  'APIConnectionTimeoutError',
]);

/** Matches Node/undici codes such as ENOTFOUND, EAI_AGAIN or UND_ERR_CONNECT_TIMEOUT. */
const NETWORK_ERROR_CODE_RE = /^(?:E[A-Z0-9]+|EAI_[A-Z]+|UND_ERR_[A-Z_]+)$/;

const UNIT_MS: Record<string, number> = { h: 3_600_000, m: 60_000, s: 1_000, ms: 1 };

/** How long a service asks to wait: "Please retry in 12h2m35s", "try again in 7.66s". */
export function askedToWaitMs(err: unknown): number | null {
  const { responseBody, message } = (err ?? {}) as { responseBody?: string; message?: string };
  const hint = /(?:retry|try again) in ((?:\d+(?:\.\d+)?(?:ms|h|m|s)\s*)+)/i.exec(
    `${responseBody ?? ''} ${message ?? ''}`,
  )?.[1];
  if (!hint) return null;
  const parts = [...hint.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/gi)];
  return Math.ceil(
    parts.reduce((sum, [, amount, unit]) => sum + Number(amount) * UNIT_MS[unit.toLowerCase()], 0),
  );
}

/** How long to leave a service alone: as long as it asks for, or what is usual for such a failure. */
export const restMs = (err: unknown, category: CooldownCategory): number =>
  Math.min(24 * UNIT_MS.h, askedToWaitMs(err) ?? computeCooldownDurationMs(category));

/** A limit of Google counts for one model, whether it writes or listens, so its rest is shared too. */
export const geminiRestKey = (model: string): string => `llm:gemini-model:${model}`;

/** When every model of a service rests, the service is back as soon as the first of them is. */
export function everyModelRests(
  tracker: ProviderCooldownMap,
  service: string,
  restKeys: string[],
): ProviderUnavailableError | null {
  const now = Date.now();
  const waits = restKeys.map((key) => (tracker.getEntry(key, now)?.untilMs ?? now) - now);
  const soonest = Math.min(...waits);
  if (restKeys.length === 0 || soonest <= 0) return null;
  return new ProviderUnavailableError(`${service} is at its limit, retry in ${soonest}ms`, {
    status: 429,
  });
}

/** A limit that is over within minutes counts by the minute. */
const SHORT_WAIT_MS = 5 * UNIT_MS.m;

/**
 * Classifies a provider failure: which cooldown it deserves and whether it is a known provider-side
 * problem. Provider chains move on after *any* failure; `eligible` never means "stop the chain".
 */
export function isFallbackEligibleError(err: unknown): {
  eligible: boolean;
  code: string | number;
  category?: CooldownCategory;
  shouldCooldown?: boolean;
} {
  if (!err || typeof err !== 'object') {
    return { eligible: false, code: 'UNKNOWN' };
  }
  const e = err as {
    status?: number;
    statusCode?: number;
    code?: unknown; // DOMException (fetch abort) carries a legacy numeric code here
    name?: string;
    message?: string;
    responseBody?: string;
    response?: { status?: number };
    cause?: { code?: unknown };
  };

  const httpStatus = e.status ?? e.statusCode ?? e.response?.status;
  const body = `${e.responseBody ?? ''} ${e.message ?? ''}`.toLowerCase();
  const mentionsCreditExhausted =
    /insufficient_quota|credit balance|out of credits|billing|payment required|quota exhausted|no credits/i.test(
      body,
    );
  const mentionsDailyLimit = /daily|per day|rpd|tpd|neurons/i.test(body);

  if (typeof httpStatus === 'number') {
    if (httpStatus === 402) {
      return {
        eligible: true,
        code: httpStatus,
        category: 'credit_exhausted',
        shouldCooldown: true,
      };
    }
    if (httpStatus === 429) {
      // Google writes "check your plan and billing details" about a limit of one minute as well, but
      // money that has run out does not come back at a certain time
      const wait = askedToWaitMs(err);
      const byWait = wait === null ? null : wait <= SHORT_WAIT_MS ? 'rpm_burst' : 'daily_limit';
      return {
        eligible: true,
        code: httpStatus,
        category:
          byWait ??
          (mentionsCreditExhausted
            ? 'credit_exhausted'
            : mentionsDailyLimit
              ? 'daily_limit'
              : 'rpm_burst'),
        shouldCooldown: true,
      };
    }
    if ([401, 403, 404, 405, 410, 451].includes(httpStatus)) {
      return {
        eligible: true,
        code: httpStatus,
        category: mentionsCreditExhausted ? 'credit_exhausted' : 'auth_or_retired',
        shouldCooldown: true,
      };
    }
    if (httpStatus >= 400 && httpStatus < 500) {
      // Request-level incompatibility or payload limit: fall back without blocking healthy provider
      return {
        eligible: true,
        code: httpStatus,
        shouldCooldown: false,
      };
    }
    if (httpStatus >= 500) {
      return {
        eligible: true,
        code: httpStatus,
        category: 'rpm_burst',
        shouldCooldown: httpStatus === 503 || httpStatus === 502,
      };
    }
  }

  const systemCode = [e.code, e.cause?.code].find((c): c is string => typeof c === 'string');
  const errCode = systemCode ?? e.name;
  if (
    (systemCode && NETWORK_ERROR_CODE_RE.test(systemCode)) ||
    (e.name && NETWORK_ERROR_NAMES.has(e.name)) ||
    /fetch failed|socket hang up/i.test(e.message ?? '')
  ) {
    return { eligible: true, code: errCode ?? 'NETWORK', shouldCooldown: false };
  }

  return { eligible: false, code: httpStatus ?? errCode ?? 'UNKNOWN' };
}

/** Rejects when `work` outlives `ms`, so one slow provider cannot use up more than the chain has. */
export async function withDeadline<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new ProviderUnavailableError(`${label} timed out`, { code: 'ETIMEDOUT' })),
      ms,
    );
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Asks one after another without waiting long for anybody: after `patienceMs` the next one is asked as
 * well, and the first answer counts. Fails when all of them have failed.
 */
export function firstAnswer<T>(
  asks: ReadonlyArray<() => Promise<T>>,
  patienceMs: number,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let next = 0;
    let open = 0;
    let lastErr: unknown = new Error('Nobody was asked');
    let timer: NodeJS.Timeout | undefined;
    const askNext = () => {
      clearTimeout(timer);
      if (next >= asks.length) {
        if (open === 0) reject(lastErr);
        return;
      }
      const ask = asks[next];
      next += 1;
      open += 1;
      if (next < asks.length) timer = setTimeout(askNext, patienceMs);
      ask().then(
        (answer) => {
          clearTimeout(timer);
          next = asks.length;
          resolve(answer);
        },
        (err: unknown) => {
          lastErr = err;
          open -= 1;
          askNext();
        },
      );
    };
    askNext();
  });
}

function parseCsvList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
}

function truncateMiddle(text: string, maxChars?: number): string {
  if (!maxChars || text.length <= maxChars) return text;
  const head = Math.floor(maxChars * 0.65);
  const tail = maxChars - head - 24;
  if (tail <= 0) return text.slice(0, maxChars);
  return `${text.slice(0, head)}\n...[trimmed]...\n${text.slice(-tail)}`;
}

/** Free models are often busy for a moment. With nobody else to ask, they are asked again after this. */
const SECOND_LOOKS_MS = [700, 1_800];

type GeminiCall = Parameters<ProviderCallFn>[0];

async function askGemini(ai: GoogleGenAI, model: string, ctx: GeminiCall): Promise<string> {
  const isGemma = model.toLowerCase().includes('gemma');
  const generateContent = async (): Promise<string> => {
    const { text } = await ai.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text:
                isGemma && ctx.systemInstruction
                  ? `${ctx.systemInstruction}\n\n${ctx.prompt}`
                  : ctx.prompt,
            },
          ],
        },
      ],
      config: {
        temperature: ctx.temperature,
        ...(!isGemma && ctx.systemInstruction ? { systemInstruction: ctx.systemInstruction } : {}),
        ...(ctx.jsonMode && !isGemma ? { responseMimeType: 'application/json' } : {}),
      },
    });
    return text?.trim() ?? '';
  };
  if (isGemma) return generateContent();

  try {
    const { output_text } = await ai.interactions.create(
      {
        model,
        input: ctx.prompt,
        system_instruction: ctx.systemInstruction,
        store: false, // Privacy rule (Section 6.2)
        generation_config: { temperature: ctx.temperature },
        ...(ctx.jsonMode
          ? {
              response_format: {
                type: 'text' as const,
                mime_type: 'application/json' as const,
                ...(ctx.jsonSchema ? { schema: ctx.jsonSchema } : {}),
              },
            }
          : {}),
      },
      { maxRetries: 0 },
    );
    return output_text?.trim() ?? '';
  } catch (err) {
    const { code } = isFallbackEligibleError(err);
    if (code === 400 || code === 404) return generateContent();
    throw err;
  }
}

/**
 * Several models behind one key: each is busy at other moments and has limits of its own. A rest puts
 * a model behind the others, but while Gemini is the last to ask, no model is left out because of it.
 */
async function callGeminiMultiModel(ctx: GeminiCall): Promise<string> {
  const { key } = getActiveGeminiKey(env);
  if (!key) {
    throw new ProviderNotConfiguredError('gemini-flash-free');
  }

  const isAnalysis = ctx.task === 'long_context_analysis' || ctx.task === 'uz_feedback';
  const isRealtime = !isAnalysis && ctx.task !== 'batch_vocab_uz';
  const models = [
    ...new Set(
      (isAnalysis
        ? [env.GEMINI_ANALYSIS_MODEL, env.GEMINI_FLASH_MODEL, env.GEMINI_FLASH_LITE_MODEL]
        : [env.GEMINI_FLASH_LITE_MODEL, env.GEMINI_FLASH_MODEL]
      ).concat(env.GEMINI_SPARE_MODEL),
    ),
  ].filter(Boolean);
  const isResting = (model: string) => ctx.cooldownTracker.isCoolingDown(geminiRestKey(model));

  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      apiVersion: 'v1beta',
      // Google refuses a limit under 10 seconds; a slow model is left behind sooner, see below
      timeout: Math.max(10_000, ctx.timeoutMs),
      retryOptions: { attempts: 1 },
    },
  });

  const patienceMs = isRealtime ? ctx.timeoutMs : Math.max(10_000, ctx.timeoutMs);
  const deadline = performance.now() + ctx.budgetMs;
  const refused = new Set<string>(); // a limit or a closed model: asking again now changes nothing
  let lastErr: unknown = new ProviderUnavailableError('All Gemini models are resting', {
    status: 429,
  });

  const pauses = ctx.isLast ? [0, ...SECOND_LOOKS_MS] : [0];
  for (const [round, pause] of pauses.entries()) {
    const asked = models
      .filter((model) => !refused.has(model) && (ctx.isLast || !isResting(model)))
      .sort((a, b) => Number(isResting(a)) - Number(isResting(b)));
    // Gemma is slow and seldom free, so it comes after everything else
    const gemma = env.GEMINI_GEMMA_MODEL;
    const isGemmasTurn = ctx.isLast ? round === pauses.length - 1 : !isRealtime;
    if (gemma && isGemmasTurn && !isResting(gemma)) asked.push(gemma);
    if (asked.length === 0) continue;
    if (pause > 0) await new Promise((resolve) => setTimeout(resolve, pause));

    for (const model of asked) {
      const leftMs = deadline - performance.now();
      if (leftMs < 1_000) throw lastErr;
      try {
        const text = await withDeadline(
          askGemini(ai, model, ctx),
          Math.min(patienceMs, leftMs),
          model,
        );
        if (!text) throw new ProviderUnavailableError(`${model} said nothing`, { status: 502 });
        if (ctx.isUsable && !ctx.isUsable(text)) {
          throw new ProviderUnavailableError(`${model} answered in another shape`, { status: 422 });
        }
        const estimatedTokens = Math.ceil((ctx.prompt.length + text.length) / 4);
        ctx.cooldownTracker.recordUsage('gemini-flash-free', { success: true, estimatedTokens });
        return text;
      } catch (err) {
        lastErr = err;
        const { code, category = 'rpm_burst' } = isFallbackEligibleError(err);
        console.warn(`[ZeroBudgetRouter] ${model} javob bermadi (${code})`);
        // The next answer of the same model can be fine
        if (code === 422) continue;
        if (typeof code === 'number' && code >= 400 && code < 500) refused.add(model);
        if (code === 400 || code === 413) continue; // about this request, not about the model
        ctx.cooldownTracker.markCooldown(
          geminiRestKey(model),
          restMs(err, category),
          `HTTP ${code}`,
          Date.now(),
          category,
        );
      }
    }
  }
  throw everyModelRests(ctx.cooldownTracker, 'Gemini', models.map(geminiRestKey)) ?? lastErr;
}

async function callSingleOpenAiCompletion(opts: {
  providerName: LlmProviderName;
  endpoint: string;
  apiKey: string;
  model: string;
  extraHeaders?: Record<string, string>;
  maxInputChars?: number;
  supportsJsonObject?: boolean;
  supportsSystemRole?: boolean;
  timeoutCapMs?: number;
  ctx: Parameters<ProviderCallFn>[0];
}): Promise<string> {
  if (!opts.apiKey) {
    throw new ProviderNotConfiguredError(opts.providerName);
  }

  const maxChars = opts.maxInputChars;
  const sysText = opts.ctx.systemInstruction
    ? truncateMiddle(opts.ctx.systemInstruction, maxChars ? Math.floor(maxChars * 0.5) : undefined)
    : undefined;
  const userText = truncateMiddle(
    opts.ctx.prompt,
    maxChars ? Math.max(1000, maxChars - (sysText?.length ?? 0)) : undefined,
  );

  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (sysText) {
    if (opts.supportsSystemRole === false) {
      messages.push({ role: 'user', content: `${sysText}\n\n${userText}` });
    } else {
      messages.push({ role: 'system', content: sysText });
      messages.push({ role: 'user', content: userText });
    }
  } else {
    messages.push({ role: 'user', content: userText });
  }

  const sendAttempt = async (withJsonObject: boolean): Promise<string> => {
    const effectiveTimeout = opts.timeoutCapMs
      ? Math.min(opts.ctx.timeoutMs, opts.timeoutCapMs)
      : opts.ctx.timeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), effectiveTimeout);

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
          ...(withJsonObject ? { response_format: { type: 'json_object' } } : {}),
        }),
      });

      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        throw new ProviderUnavailableError(
          `${opts.providerName} (${opts.model}) HTTP ${response.status}: ${bodyText.slice(0, 200)}`,
          { status: response.status, responseBody: bodyText.slice(0, 500) },
        );
      }

      const payload = (await response.json()) as {
        choices?: Array<{
          message?: {
            content?: string | Array<{ type?: string; text?: string }>;
          };
        }>;
        usage?: { total_tokens?: number };
      };

      const rawContent = payload.choices?.[0]?.message?.content;
      const content = Array.isArray(rawContent)
        ? rawContent
            .map((part) => part.text ?? '')
            .join('')
            .trim()
        : (rawContent ?? '').trim();

      if (!content) {
        throw new ProviderUnavailableError(`Empty content from ${opts.providerName}`, {
          status: 502,
        });
      }

      const estimatedTokens =
        payload.usage?.total_tokens ??
        Math.ceil((userText.length + (sysText?.length ?? 0) + content.length) / 4);
      const estimatedNeurons =
        opts.providerName === 'cloudflare-workers-ai'
          ? Math.max(10, Math.ceil(estimatedTokens * 0.045))
          : 0;

      opts.ctx.cooldownTracker.recordUsage(opts.providerName, {
        success: true,
        estimatedTokens,
        estimatedNeurons,
      });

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
  };

  const wantJsonObject = opts.ctx.jsonMode && opts.supportsJsonObject !== false;
  try {
    return await sendAttempt(wantJsonObject);
  } catch (err) {
    // Auto-downgrade on HTTP 400 when provider rejects `response_format: { type: 'json_object' }`
    if (
      wantJsonObject &&
      err instanceof ProviderUnavailableError &&
      err.status === 400
    ) {
      return sendAttempt(false);
    }
    throw err;
  }
}

async function callOpenAiWithModelFallback(opts: {
  providerName: LlmProviderName;
  endpoint: string;
  apiKey: string;
  models: string[];
  extraHeaders?: Record<string, string>;
  maxInputChars?: number;
  supportsJsonObject?: boolean;
  supportsSystemRole?: boolean;
  timeoutCapMs?: number;
  ctx: Parameters<ProviderCallFn>[0];
}): Promise<string> {
  const models = Array.from(new Set(opts.models.map((m) => m.trim()).filter(Boolean)));
  if (!opts.apiKey || models.length === 0) {
    throw new ProviderNotConfiguredError(opts.providerName);
  }

  const { cooldownTracker: rests, isLast, isUsable } = opts.ctx;
  const restKey = (model: string) => `llm:${opts.providerName}-model:${model}`;
  const awake = models.filter((model) => !rests.isCoolingDown(restKey(model)));
  let lastErr: unknown;
  for (const model of awake.length === 0 && isLast ? models : awake) {
    try {
      const text = await callSingleOpenAiCompletion({ ...opts, model });
      if (isUsable && !isUsable(text)) {
        throw new ProviderUnavailableError(`${model} answered in another shape`, { status: 422 });
      }
      return text;
    } catch (err) {
      lastErr = err;
      const { code, category } = isFallbackEligibleError(err);
      // Auth/credit exhaustion applies to the whole account, so stop trying models on this provider
      if (category === 'credit_exhausted' || code === 401 || code === 403 || code === 402) {
        throw err;
      }
      // Every model has limits of its own, and a model that was closed says nothing about the others
      if (category && models.length > 1) {
        rests.markCooldown(
          restKey(model),
          restMs(err, category),
          `HTTP ${code}`,
          Date.now(),
          category,
        );
      }
    }
  }
  throw everyModelRests(rests, opts.providerName, models.map(restKey)) ?? lastErr;
}

export interface LlmProviderDescriptor {
  name: LlmProviderName;
  displayName: string;
  row: ProviderRow;
  billingMode: ProviderBillingMode;
  trustTier: ProviderTrustTier;
  cooldownOn429: CooldownCategory;
  isConfigured: () => boolean;
  isPolicyAllowed: () => { allowed: boolean; reason?: string };
  getRpmLimit?: () => number | undefined;
  getDailyLimits?: () => { maxDailyRequests?: number; maxDailyNeurons?: number } | undefined;
  call: ProviderCallFn;
}

function isAlibabaExpired(): boolean {
  const raw = env.ALIBABA_QUOTA_EXPIRES_AT.trim();
  if (!raw) return false;
  const ts = Date.parse(raw);
  return Number.isFinite(ts) && Date.now() >= ts;
}

/** Answered in English only. All the others contain explanations in the learner's language. */
const ENGLISH_TASKS: ReadonlySet<CoachTask> = new Set([
  'speaking_realtime',
  'en_roleplay',
  'hints_fast',
]);

export const isAzureOpenAiConfigured = (): boolean => env.AZURE_OPENAI_ENDPOINT.trim() !== '';

export const LLM_PROVIDER_REGISTRY: Record<LlmProviderName, LlmProviderDescriptor> = {
  'azure-openai': {
    name: 'azure-openai',
    displayName: 'Azure OpenAI',
    row: 1,
    billingMode: 'one_time_credit',
    trustTier: 'official',
    cooldownOn429: 'rpm_burst',
    isConfigured: isAzureOpenAiConfigured,
    isPolicyAllowed: () => ({ allowed: true }),
    getDailyLimits: () => ({ maxDailyRequests: env.AZURE_OPENAI_DAILY_REQUESTS }),
    call: async (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'azure-openai',
        endpoint: `${env.AZURE_OPENAI_ENDPOINT.trim().replace(/\/+$/, '')}/openai/v1/chat/completions`,
        apiKey: await tokenOfServer(),
        models: [env.AZURE_OPENAI_MODEL, env.AZURE_OPENAI_FALLBACK_MODEL],
        ctx,
      }),
  },
  'groq-llama-3.3': {
    name: 'groq-llama-3.3',
    displayName: 'Groq',
    row: 1,
    billingMode: 'recurring_free',
    trustTier: 'official',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(env.GROQ_API_KEY.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    getRpmLimit: () => 30,
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'groq-llama-3.3',
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: env.GROQ_API_KEY.trim(),
        models: [
          env.GROQ_LLM_MODEL,
          // The smaller ones talk well, but explain mistakes badly in Uzbek
          ...(ENGLISH_TASKS.has(ctx.task) ? parseCsvList(env.GROQ_FALLBACK_LLM_MODEL) : []),
        ],
        ctx,
      }),
  },
  'cerebras-llama': {
    name: 'cerebras-llama',
    displayName: 'Cerebras',
    row: 1,
    billingMode: 'recurring_free',
    trustTier: 'official',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(env.CEREBRAS_API_KEY.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    getRpmLimit: () => env.CEREBRAS_RPM_LIMIT,
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'cerebras-llama',
        endpoint: 'https://api.cerebras.ai/v1/chat/completions',
        apiKey: env.CEREBRAS_API_KEY.trim(),
        models: [env.CEREBRAS_LLM_MODEL, env.CEREBRAS_FALLBACK_LLM_MODEL],
        ctx,
      }),
  },
  sambanova: {
    name: 'sambanova',
    displayName: 'SambaNova',
    row: 1,
    billingMode: 'one_time_credit',
    trustTier: 'official',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(env.SAMBANOVA_API_KEY.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'sambanova',
        endpoint: env.SAMBANOVA_BASE_URL,
        apiKey: env.SAMBANOVA_API_KEY.trim(),
        models: [env.SAMBANOVA_LLM_MODEL],
        ctx,
      }),
  },
  'gemini-flash-free': {
    name: 'gemini-flash-free',
    displayName: 'Google AI Studio',
    row: 2,
    billingMode: 'recurring_free',
    trustTier: 'official',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(getActiveGeminiKey(env).key),
    isPolicyAllowed: () => ({ allowed: true }),
    call: callGeminiMultiModel,
  },
  'openrouter-free': {
    name: 'openrouter-free',
    displayName: 'OpenRouter',
    row: 3,
    billingMode: 'recurring_free',
    trustTier: 'official',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(env.OPENROUTER_API_KEY.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    getRpmLimit: () => 20,
    getDailyLimits: () => ({ maxDailyRequests: env.OPENROUTER_DAILY_LIMIT }),
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'openrouter-free',
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: env.OPENROUTER_API_KEY.trim(),
        models: [env.OPENROUTER_LLM_MODEL, ...parseCsvList(env.OPENROUTER_FALLBACK_MODELS)],
        extraHeaders: {
          'HTTP-Referer': 'https://tilora.uz',
          'X-Title': 'Tilora AI',
        },
        ctx,
      }),
  },
  'nvidia-nim': {
    name: 'nvidia-nim',
    displayName: 'NVIDIA NIM',
    row: 3,
    billingMode: 'recurring_free',
    trustTier: 'prototype_only',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(env.NVIDIA_NIM_API_KEY.trim()),
    isPolicyAllowed: () =>
      env.APP_ENV === 'production' && !env.NVIDIA_NIM_ALLOW_PROD
        ? { allowed: false, reason: 'nvidia_nim_prototype_only_in_prod' }
        : { allowed: true },
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'nvidia-nim',
        endpoint: env.NVIDIA_NIM_BASE_URL,
        apiKey: env.NVIDIA_NIM_API_KEY.trim(),
        models: [env.NVIDIA_NIM_LLM_MODEL],
        ctx,
      }),
  },
  'github-models': {
    name: 'github-models',
    displayName: 'GitHub Models',
    row: 3,
    billingMode: 'recurring_free',
    trustTier: 'official',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(env.GITHUB_MODELS_TOKEN.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    getRpmLimit: () => env.GITHUB_MODELS_RPM_LIMIT,
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'github-models',
        endpoint: env.GITHUB_MODELS_BASE_URL,
        apiKey: env.GITHUB_MODELS_TOKEN.trim(),
        models: [env.GITHUB_MODELS_LLM_MODEL],
        maxInputChars: 14_000,
        ctx,
      }),
  },
  'cloudflare-workers-ai': {
    name: 'cloudflare-workers-ai',
    displayName: 'Cloudflare Workers AI',
    row: 3,
    billingMode: 'recurring_free',
    trustTier: 'official',
    cooldownOn429: 'daily_limit',
    isConfigured: () =>
      Boolean(env.CLOUDFLARE_ACCOUNT_ID.trim() && env.CLOUDFLARE_AI_TOKEN.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    getDailyLimits: () => ({ maxDailyNeurons: env.CLOUDFLARE_DAILY_NEURON_LIMIT }),
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'cloudflare-workers-ai',
        endpoint: `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID.trim()}/ai/v1/chat/completions`,
        apiKey: env.CLOUDFLARE_AI_TOKEN.trim(),
        models: [env.CLOUDFLARE_AI_LLM_MODEL],
        maxInputChars: 16_000,
        ctx,
      }),
  },
  'zai-flash': {
    name: 'zai-flash',
    displayName: 'Z.ai',
    row: 3,
    billingMode: 'recurring_free',
    trustTier: 'official',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(env.ZAI_API_KEY.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'zai-flash',
        endpoint: env.ZAI_BASE_URL,
        apiKey: env.ZAI_API_KEY.trim(),
        models: [env.ZAI_LLM_MODEL],
        ctx,
      }),
  },
  'token-harbor': {
    name: 'token-harbor',
    displayName: 'Token Harbor',
    row: 3,
    billingMode: 'weekly_free',
    trustTier: 'official',
    cooldownOn429: 'weekly_limit',
    isConfigured: () => Boolean(env.TOKENHARBOR_API_KEY.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    getRpmLimit: () => env.TOKENHARBOR_RPM_LIMIT,
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'token-harbor',
        endpoint: env.TOKENHARBOR_BASE_URL,
        apiKey: env.TOKENHARBOR_API_KEY.trim(),
        models: [env.TOKENHARBOR_LLM_MODEL],
        ctx,
      }),
  },
  'tooken-club': {
    name: 'tooken-club',
    displayName: 'Tooken Club',
    row: 4,
    billingMode: 'one_time_credit',
    trustTier: 'relay_untrusted',
    cooldownOn429: 'credit_exhausted',
    isConfigured: () => Boolean(env.TOOKEN_CLUB_API_KEY.trim()),
    isPolicyAllowed: () =>
      env.APP_ENV === 'production' && !env.TOOKEN_CLUB_ALLOW_PROD
        ? { allowed: false, reason: 'tooken_club_disabled_in_prod' }
        : { allowed: true },
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'tooken-club',
        endpoint: env.TOOKEN_CLUB_BASE_URL,
        apiKey: env.TOOKEN_CLUB_API_KEY.trim(),
        models: [env.TOOKEN_CLUB_LLM_MODEL],
        maxInputChars: 18_000,
        timeoutCapMs: 9_000,
        ctx,
      }),
  },
  baseten: {
    name: 'baseten',
    displayName: 'Baseten',
    row: 4,
    billingMode: 'one_time_credit',
    trustTier: 'official',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(env.BASETEN_API_KEY.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'baseten',
        endpoint: env.BASETEN_BASE_URL,
        apiKey: env.BASETEN_API_KEY.trim(),
        models: [env.BASETEN_LLM_MODEL],
        ctx,
      }),
  },
  'alibaba-qwen': {
    name: 'alibaba-qwen',
    displayName: 'Alibaba Model Studio',
    row: 4,
    billingMode: 'one_time_credit',
    trustTier: 'official',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(env.ALIBABA_DASHSCOPE_API_KEY.trim()),
    isPolicyAllowed: () =>
      isAlibabaExpired()
        ? { allowed: false, reason: 'alibaba_90day_quota_expired' }
        : { allowed: true },
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'alibaba-qwen',
        endpoint: env.ALIBABA_DASHSCOPE_BASE_URL,
        apiKey: env.ALIBABA_DASHSCOPE_API_KEY.trim(),
        models: parseCsvList(env.ALIBABA_QWEN_MODELS),
        ctx,
      }),
  },
  scaleway: {
    name: 'scaleway',
    displayName: 'Scaleway Generative APIs',
    row: 4,
    billingMode: 'one_time_credit',
    trustTier: 'eu_gdpr',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(env.SCALEWAY_API_KEY.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'scaleway',
        endpoint: env.SCALEWAY_BASE_URL,
        apiKey: env.SCALEWAY_API_KEY.trim(),
        models: [env.SCALEWAY_LLM_MODEL],
        ctx,
      }),
  },
  'fireworks-ai': {
    name: 'fireworks-ai',
    displayName: 'Fireworks AI',
    row: 4,
    billingMode: 'one_time_credit',
    trustTier: 'official',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(env.FIREWORKS_API_KEY.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'fireworks-ai',
        endpoint: env.FIREWORKS_BASE_URL,
        apiKey: env.FIREWORKS_API_KEY.trim(),
        models: [env.FIREWORKS_LLM_MODEL],
        ctx,
      }),
  },
  'nebius-ai': {
    name: 'nebius-ai',
    displayName: 'Nebius AI Studio',
    row: 4,
    billingMode: 'one_time_credit',
    trustTier: 'official',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(env.NEBIUS_API_KEY.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'nebius-ai',
        endpoint: env.NEBIUS_BASE_URL,
        apiKey: env.NEBIUS_API_KEY.trim(),
        models: [env.NEBIUS_LLM_MODEL],
        ctx,
      }),
  },
  unikey: {
    name: 'unikey',
    displayName: 'Unikey',
    row: 4,
    billingMode: 'one_time_credit',
    trustTier: 'relay_untrusted',
    cooldownOn429: 'credit_exhausted',
    isConfigured: () => Boolean(env.UNIKEY_API_KEY.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'unikey',
        endpoint: env.UNIKEY_BASE_URL,
        apiKey: env.UNIKEY_API_KEY.trim(),
        models: [env.UNIKEY_LLM_MODEL],
        maxInputChars: 16_000,
        timeoutCapMs: 9_000,
        ctx,
      }),
  },
  'opencode-zen': {
    name: 'opencode-zen',
    displayName: 'OpenCode Zen',
    row: 4,
    billingMode: 'promo_ephemeral',
    trustTier: 'promo_ephemeral',
    cooldownOn429: 'rpm_burst',
    isConfigured: () => Boolean(env.OPENCODE_ZEN_API_KEY.trim()),
    isPolicyAllowed: () => ({ allowed: true }),
    call: (ctx) =>
      callOpenAiWithModelFallback({
        providerName: 'opencode-zen',
        endpoint: env.OPENCODE_ZEN_BASE_URL,
        apiKey: env.OPENCODE_ZEN_API_KEY.trim(),
        models: [env.OPENCODE_ZEN_LLM_MODEL],
        timeoutCapMs: 9_000,
        ctx,
      }),
  },
};

const ROW_4_BUFFER: LlmProviderName[] = [
  'baseten',
  'scaleway',
  'alibaba-qwen',
  'fireworks-ai',
  'nebius-ai',
  'tooken-club',
  'unikey',
  'opencode-zen',
];

/**
 * Gemini comes first wherever somebody waits for an answer: Groq is as quick, but its free models take
 * 100 requests a day each, so they are kept for the moments when Gemini is busy or at its limit.
 */
const REALTIME_CHAIN: LlmProviderName[] = [
  'gemini-flash-free',
  'azure-openai',
  'groq-llama-3.3',
  'cerebras-llama',
  'sambanova',
  'openrouter-free',
  'zai-flash',
  'cloudflare-workers-ai',
  'github-models',
  'token-harbor',
  'nvidia-nim',
  ...ROW_4_BUFFER,
];

/** Explanations in the learner's language. */
const FEEDBACK_CHAIN: LlmProviderName[] = [
  'gemini-flash-free',
  'azure-openai',
  'groq-llama-3.3',
  'cerebras-llama',
  'openrouter-free',
  'zai-flash',
  'nvidia-nim',
  'github-models',
  'cloudflare-workers-ai',
  'token-harbor',
  'sambanova',
  ...ROW_4_BUFFER,
];

const DEFAULT_TASK_CHAINS: Record<CoachTask, LlmProviderName[]> = {
  speaking_realtime: REALTIME_CHAIN,
  en_roleplay: REALTIME_CHAIN,
  hints_fast: REALTIME_CHAIN,
  uz_feedback: FEEDBACK_CHAIN,
  talk_analysis: FEEDBACK_CHAIN,
  uz_talk: FEEDBACK_CHAIN,
  // Deep context & cross-chat memory analysis (Row 2 -> Row 3 high-context -> Row 1 -> Row 4)
  long_context_analysis: [
    'gemini-flash-free',
    'azure-openai',
    'openrouter-free',
    'nvidia-nim',
    'token-harbor',
    'github-models',
    'cloudflare-workers-ai',
    'zai-flash',
    'groq-llama-3.3',
    'cerebras-llama',
    'sambanova',
    ...ROW_4_BUFFER,
  ],
  // Daily vocab & sentence batch generation (offloads off Groq speaking quota)
  batch_vocab_uz: [
    'gemini-flash-free',
    'azure-openai',
    'zai-flash',
    'openrouter-free',
    'github-models',
    'cloudflare-workers-ai',
    'token-harbor',
    'nvidia-nim',
    'groq-llama-3.3',
    'cerebras-llama',
    'sambanova',
    'alibaba-qwen',
    'scaleway',
    'baseten',
    'fireworks-ai',
    'nebius-ai',
    'tooken-club',
    'unikey',
    'opencode-zen',
  ],
};

function isValidProviderName(name: string): name is LlmProviderName {
  return Object.prototype.hasOwnProperty.call(LLM_PROVIDER_REGISTRY, name);
}

export function resolveChainOrder(task: CoachTask, options: GenerateOptions = {}): LlmProviderName[] {
  if (options.customChain && options.customChain.length > 0) {
    return options.customChain;
  }

  let envOverride = '';
  if (task === 'speaking_realtime' || task === 'en_roleplay' || task === 'hints_fast') {
    envOverride = env.LLM_CHAIN_SPEAKING.trim();
  } else if (
    task === 'long_context_analysis' ||
    task === 'uz_feedback' ||
    task === 'talk_analysis' ||
    task === 'uz_talk'
  ) {
    envOverride = env.LLM_CHAIN_ANALYSIS.trim();
  } else if (task === 'batch_vocab_uz') {
    envOverride = env.LLM_CHAIN_BATCH.trim();
  }

  const baseOrder = DEFAULT_TASK_CHAINS[task];
  if (!envOverride) return baseOrder;

  const custom = parseCsvList(envOverride).filter(isValidProviderName);
  if (custom.length === 0) return baseOrder;
  return Array.from(new Set([...custom, ...baseOrder]));
}

export interface ProviderTelemetryItem {
  name: LlmProviderName;
  displayName: string;
  row: ProviderRow;
  billingMode: ProviderBillingMode;
  trustTier: ProviderTrustTier;
  status:
    | 'ready'
    | 'unconfigured'
    | 'env_blocked'
    | 'cooldown_rpm'
    | 'daily_exhausted'
    | 'weekly_exhausted'
    | 'credit_exhausted'
    | 'auth_or_retired';
  policyReason?: string;
  cooldownRemainingSec: number;
  dailyRequests: number;
  dailyErrors: number;
  estimatedTokens: number;
  estimatedNeurons: number;
  avgLatencyMs: number;
}

export function getLlmProvidersStatusSnapshot(
  tracker: ProviderCooldownMap = llmProviderCooldown,
  nowMs: number = Date.now(),
): ProviderTelemetryItem[] {
  return (Object.keys(LLM_PROVIDER_REGISTRY) as LlmProviderName[]).map((name) => {
    const desc = LLM_PROVIDER_REGISTRY[name];
    const usage = tracker.getDailyUsage(name, nowMs);
    const configured = desc.isConfigured();
    const policy = desc.isPolicyAllowed();
    const cooldownEntry = tracker.getEntry(name, nowMs);
    const limits = desc.getDailyLimits?.();
    const budgetExceeded = limits ? tracker.isDailyBudgetExceeded(name, limits, nowMs) : false;

    let status: ProviderTelemetryItem['status'] = 'ready';
    let cooldownRemainingSec = 0;

    if (!configured) {
      status = 'unconfigured';
    } else if (!policy.allowed) {
      status = 'env_blocked';
    } else if (cooldownEntry) {
      cooldownRemainingSec = Math.max(1, Math.ceil((cooldownEntry.untilMs - nowMs) / 1000));
      if (cooldownEntry.category === 'credit_exhausted') status = 'credit_exhausted';
      else if (cooldownEntry.category === 'weekly_limit') status = 'weekly_exhausted';
      else if (cooldownEntry.category === 'daily_limit') status = 'daily_exhausted';
      else if (cooldownEntry.category === 'auth_or_retired') status = 'auth_or_retired';
      else status = 'cooldown_rpm';
    } else if (budgetExceeded) {
      status = 'daily_exhausted';
    }

    return {
      name,
      displayName: desc.displayName,
      row: desc.row,
      billingMode: desc.billingMode,
      trustTier: desc.trustTier,
      status,
      ...(policy.reason ? { policyReason: policy.reason } : {}),
      cooldownRemainingSec,
      dailyRequests: usage.requests,
      dailyErrors: usage.errors,
      estimatedTokens: usage.estimatedTokens,
      estimatedNeurons: usage.estimatedNeurons,
      avgLatencyMs: usage.avgLatencyMs,
    };
  });
}

/**
 * 4-Row Multi-Provider Fallback Router (Tilora Zero-Budget + One-Time Credit Architecture).
 * Strips PII before dispatching, enforces policy & RPM/budget guards, handles 402/400/429/5xx,
 * and falls back across 18 platforms seamlessly.
 */
export async function generateWithFallback(
  prompt: string,
  task: CoachTask,
  options: GenerateOptions = {},
): Promise<RouterResult> {
  const sessionUuid = options.sessionUuid ?? createAnonymousSessionUuid();
  let sanitizedPrompt = sanitizeTextForFreeAi(prompt, sessionUuid).sanitizedText;
  if (sanitizedPrompt.includes('[NAME')) {
    sanitizedPrompt += "\n(Note: [NAME] stands for a person's name. Keep it exactly as written.)";
  }
  const sanitizedSystem = options.systemInstruction
    ? sanitizeTextForFreeAi(options.systemInstruction, sessionUuid).sanitizedText
    : undefined;

  const chainOrder = resolveChainOrder(task, options);
  // Keep unit test mocks isolated unless caller explicitly passes a cooldownTracker
  const tracker =
    options.cooldownTracker ??
    (options.adapters ? new ProviderCooldownMap('isolated-test') : llmProviderCooldown);

  const attempts: RouterAttempt[] = [];
  let lastError: unknown;
  const totalStart = performance.now();
  const isRealtimeTask = ENGLISH_TASKS.has(task) || task === 'talk_analysis' || task === 'uz_talk';
  const totalBudgetMs = options.totalBudgetMs ?? (isRealtimeTask ? 22_000 : 32_000);

  /** Why a provider is not to be asked, or `null`. */
  const reasonToSkip = (name: LlmProviderName): RouterAttempt['status'] | 'not_meant' | null => {
    if (options.adapters?.[name]) return null;
    const desc = LLM_PROVIDER_REGISTRY[name];
    if (options.preferTier === 'free_only' && desc.billingMode === 'one_time_credit') {
      return 'not_meant';
    }
    // Untrusted relays/promos are opt-in: a caller that adds learner memory cannot forget to exclude them
    const isUntrusted =
      desc.trustTier === 'relay_untrusted' || desc.trustTier === 'promo_ephemeral';
    if (isUntrusted && !options.allowUntrustedRelays && !options.customChain) {
      return 'skipped_policy';
    }
    if (!desc.isPolicyAllowed().allowed) return 'skipped_policy';
    if (!desc.isConfigured()) return 'skipped_unconfigured';
    return tracker.isCoolingDown(name) ? 'skipped_cooldown' : null;
  };

  // A rest sends the request to somebody else. Where nobody else has answered, those that rest because
  // of a limit or a busy moment are asked after all: otherwise one refusal would stop the whole app
  const queue = chainOrder.map((name) => ({ name, isSecondLook: false }));
  for (let i = 0; i < queue.length; i += 1) {
    const { name: providerName, isSecondLook } = queue[i];
    const remainingBudgetMs = totalBudgetMs - (performance.now() - totalStart);
    if (remainingBudgetMs <= 500) {
      break;
    }

    const skip = reasonToSkip(providerName);
    if (skip === 'not_meant') continue;
    if (skip && !(isSecondLook && skip === 'skipped_cooldown')) {
      attempts.push({ provider: providerName, status: skip, durationMs: 0 });
      const rest = skip === 'skipped_cooldown' && tracker.getEntry(providerName)?.category;
      if (rest === 'rpm_burst' || rest === 'daily_limit') {
        queue.push({ name: providerName, isSecondLook: true });
      }
      continue;
    }

    const desc = LLM_PROVIDER_REGISTRY[providerName];
    const hasMockAdapter = Boolean(options.adapters?.[providerName]);
    if (!hasMockAdapter) {
      const limits = desc.getDailyLimits?.();
      if (limits && tracker.isDailyBudgetExceeded(providerName, limits)) {
        tracker.markCooldown(
          providerName,
          computeCooldownDurationMs('daily_limit'),
          'Daily request/neuron limit reached',
          Date.now(),
          'daily_limit',
        );
        attempts.push({
          provider: providerName,
          status: 'skipped_cooldown',
          durationMs: 0,
        });
        continue;
      }

      const maxRpm = desc.getRpmLimit?.();
      if (maxRpm && !tracker.tryConsumeRpmSlot(providerName, maxRpm)) {
        attempts.push({
          provider: providerName,
          status: 'skipped_cooldown',
          durationMs: 0,
        });
        continue;
      }
    }

    const adapter = options.adapters?.[providerName] ?? desc.call;
    const stepStart = performance.now();
    const baseTimeout = options.timeoutMs ?? (desc.row === 1 ? 8_000 : 12_000);
    const effectiveTimeoutMs = Math.max(1_500, Math.min(baseTimeout, remainingBudgetMs));

    try {
      const call = adapter({
        prompt: sanitizedPrompt,
        systemInstruction: sanitizedSystem,
        jsonMode: options.jsonMode ?? false,
        jsonSchema: options.jsonSchema,
        temperature: options.temperature ?? 0.4,
        timeoutMs: effectiveTimeoutMs,
        sessionUuid,
        task,
        cooldownTracker: tracker,
        isUsable: options.validateOutput,
        budgetMs: remainingBudgetMs,
        isLast: queue.slice(i + 1).every(({ name }) => reasonToSkip(name) !== null),
      });
      const data = await withDeadline(call, remainingBudgetMs, providerName);

      if (options.validateOutput && !options.validateOutput(data)) {
        throw new ProviderUnavailableError(
          `${providerName} returned output failing validation`,
          { status: 422 },
        );
      }

      const durationMs = Math.round(performance.now() - stepStart);
      tracker.recordLatency(providerName, durationMs);
      attempts.push({ provider: providerName, status: 'success', durationMs });

      return {
        provider: providerName,
        data: restorePii(data, { insideJson: options.jsonMode }),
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

      // A broken provider (bad DNS, HTML instead of JSON, retired model) must never end the chain.
      const { code, category, shouldCooldown } = isFallbackEligibleError(err);
      lastError = err;
      tracker.recordUsage(providerName, { success: false });

      if (shouldCooldown) {
        let effectiveCategory: CooldownCategory = category ?? desc.cooldownOn429;
        if (code === 429 && desc.cooldownOn429 === 'weekly_limit') {
          effectiveCategory = 'weekly_limit';
        } else if (
          code === 429 &&
          desc.billingMode === 'one_time_credit' &&
          effectiveCategory === 'rpm_burst'
        ) {
          effectiveCategory = desc.cooldownOn429;
        }
        tracker.markCooldown(
          providerName,
          restMs(err, effectiveCategory),
          `HTTP ${code}`,
          Date.now(),
          effectiveCategory,
        );
      } else if (code !== 400 && code !== 413 && code !== 422) {
        tracker.recordTransientFailure(providerName, String(code));
      }

      console.warn(`[ZeroBudgetRouter] ${providerName} band (${code}), zaxiraga o'tilmoqda...`);
      attempts.push({
        provider: providerName,
        status: 'fallback_error',
        errorCode: code,
        durationMs,
      });
    }
  }

  throw new Error(
    "Barcha bepul AI provayderlar vaqtincha band yoki sozlanmagan. 30 soniyadan keyin urinib ko'ring.",
    { cause: lastError },
  );
}

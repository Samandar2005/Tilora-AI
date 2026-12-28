import { config as loadDotenv } from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/**
 * Loads `.env` from either the monorepo root or current package directory.
 * Avoids throwing if environment variables are injected externally (e.g. Docker).
 * Tests do not read it: with real keys they would call real services and use up their limits.
 */
export function loadMonorepoEnv(): void {
  if (process.env.VITEST === 'true') return;
  const candidates = [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '..', '..', '.env'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      loadDotenv({ path: candidate });
      break;
    }
  }
}

loadMonorepoEnv();

const envBool = (defaultVal: boolean) =>
  z
    .string()
    .optional()
    .default(defaultVal ? 'true' : 'false')
    .transform((v) => v.trim().toLowerCase() === 'true');

/**
 * Public placeholders for local development only. They are committed to Git, so anyone can sign
 * tokens with them: `assertSafeServerConfig` refuses to start any other environment on them.
 */
export const DEV_JWT_SECRET = 'tilora-dev-jwt-secret-change-in-prod';
export const DEV_GATEWAY_SECRET = 'tilora-dev-gateway-secret-change-in-prod';

/** Treats an empty `KEY=` line in `.env` as "not set" instead of as an empty signing key. */
const secretOrDevDefault = (devDefault: string) =>
  z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? v : devDefault));

const EnvSchema = z.object({
  APP_ENV: z.enum(['development', 'staging', 'production', 'content']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  TILORA_API_PORT: z.coerce.number().int().positive().optional(),
  HOST: z.string().default('0.0.0.0'),

  // 4 separate Gemini accounts per Section 3.3 (never rotate across keys in production)
  GEMINI_API_KEY_DEV: z.string().optional().default(''),
  GEMINI_API_KEY_STAGING: z.string().optional().default(''),
  GEMINI_API_KEY_PROD: z.string().optional().default(''),
  GEMINI_API_KEY_CONTENT: z.string().optional().default(''),
  GEMINI_API_KEY: z.string().optional().default(''),

  // Intra-key Gemini model chain (Google AI Studio)
  GEMINI_ANALYSIS_MODEL: z.string().default('gemini-4-hydrogen'),
  GEMINI_FLASH_MODEL: z.string().default('gemini-3.5-flash-lite'),
  GEMINI_FLASH_LITE_MODEL: z.string().default('gemini-3.5-flash-lite'),
  // Asked when the models above are busy or at their limit; it has limits of its own on the same key
  GEMINI_SPARE_MODEL: z.string().default('gemini-3.1-flash-lite'),
  GEMINI_GEMMA_MODEL: z.string().default('gemma-4-31b-it'),
  GEMINI_TTS_MODEL: z.string().default('gemini-3.8-flash-lite-tts'),
  GEMINI_TRANSCRIBE_MODEL: z.string().default('gemini-3.5-transcribe'),
  GEMINI_LIVE_MODEL: z.string().default('gemini-live-1'),
  /** Speaks Uzbek like a person; the one above stands in for it. */
  GEMINI_UZBEK_LIVE_MODEL: z.string().default('gemini-4-live'),

  TELEGRAM_BOT_USERNAME: z.string().default('tiloraAi_bot'),
  TELEGRAM_BOT_TOKEN: z.string().optional().default(''),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional().default(''),
  TELEGRAM_BOT_POLLING: z.string().optional().default('auto'),
  TELEGRAM_ADMIN_CHAT_ID: z.string().optional().default(''),
  TMA_WEB_URL: z.string().optional().default(''),
  TMA_ALLOWED_ORIGIN: z.string().default('*'),
  /** Reverse proxies in front of the API; needed to see real client IPs in login limits. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),

  // Auth & Inter-Service Secrets
  JWT_SECRET: secretOrDevDefault(DEV_JWT_SECRET),
  INTERNAL_GATEWAY_SECRET: secretOrDevDefault(DEV_GATEWAY_SECRET),
  /** SMTP service for password reset letters, e.g. `smtps://user:password@smtp.example.com:465`. */
  SMTP_URL: z.string().optional().default(''),
  MAIL_FROM: z.string().optional().default(''),
  /** Enables the local PRO QA account (`samandar_pro`); ignored outside APP_ENV=development. */
  SEED_PRO_PASSWORD: z.string().optional().default(''),

  // Free Tier Daily Quota Limits (Section 2.1 & 4.2, Toshkent UTC+5)
  FREE_DAILY_ACCENT_TESTS: z.coerce.number().int().positive().default(1),
  FREE_DAILY_VOICE_SEC: z.coerce.number().int().positive().default(180),
  FREE_DAILY_TEXT_TURNS: z.coerce.number().int().positive().default(40),
  FREE_DAILY_TTS_REQUESTS: z.coerce.number().int().positive().default(300),
  FREE_DAILY_VOCAB_AI: z.coerce.number().int().positive().default(40),
  FREE_DAILY_MEMORY_ANALYSES: z.coerce.number().int().positive().default(5),
  FREE_DAILY_EXAMS: z.coerce.number().int().positive().default(1),
  /** Live talks by voice cost money for every second. */
  FREE_DAILY_LIVE_SEC: z.coerce.number().int().min(0).default(0),
  /** Once for every account without Pro, not every day. */
  FREE_LIVE_TRIAL_SEC: z.coerce.number().int().min(0).default(60),
  /** -1 is without a limit. */
  PRO_DAILY_LIVE_SEC: z.coerce.number().int().min(-1).default(-1),
  /** Lines to the Uzbek companion; Pro has no limit. */
  FREE_DAILY_MATE_TURNS: z.coerce.number().int().positive().default(40),

  // --- Row 1 & Row 3: Daily / Weekly Recurring Free Providers ---
  GROQ_API_KEY: z.string().optional().default(''),
  GROQ_LLM_MODEL: z.string().default('openai/gpt-oss-120b'),
  GROQ_FALLBACK_LLM_MODEL: z.string().default('qwen/qwen3.8-27b,openai/gpt-oss-20b'),
  GROQ_STT_MODEL: z.string().default('whisper-large-v3-turbo'),

  CEREBRAS_API_KEY: z.string().optional().default(''),
  CEREBRAS_LLM_MODEL: z.string().default('gpt-oss-120b'),
  CEREBRAS_FALLBACK_LLM_MODEL: z.string().default('qwen-3.8-27b'),
  CEREBRAS_RPM_LIMIT: z.coerce.number().int().positive().default(5),

  OPENROUTER_API_KEY: z.string().optional().default(''),
  OPENROUTER_LLM_MODEL: z.string().default('nvidia/nemotron-3.5-lightning:free'),
  OPENROUTER_FALLBACK_MODELS: z.string().default('openrouter/free,google/gemma-4-31b-it:free'),
  OPENROUTER_DAILY_LIMIT: z.coerce.number().int().positive().default(50),

  NVIDIA_NIM_API_KEY: z.string().optional().default(''),
  NVIDIA_NIM_BASE_URL: z.string().default('https://integrate.api.nvidia.com/v1/chat/completions'),
  NVIDIA_NIM_LLM_MODEL: z.string().default('deepseek-ai/deepseek-v4.1-flash'),
  NVIDIA_NIM_ALLOW_PROD: envBool(false),

  GITHUB_MODELS_TOKEN: z.string().optional().default(''),
  GITHUB_MODELS_BASE_URL: z.string().default('https://models.github.ai/inference/chat/completions'),
  GITHUB_MODELS_LLM_MODEL: z.string().default('openai/gpt-4o-mini'),
  GITHUB_MODELS_RPM_LIMIT: z.coerce.number().int().positive().default(15),

  CLOUDFLARE_ACCOUNT_ID: z.string().optional().default(''),
  CLOUDFLARE_AI_TOKEN: z.string().optional().default(''),
  CLOUDFLARE_AI_LLM_MODEL: z.string().default('@cf/meta/llama-3.3-70b-instruct-fp8-fast'),
  CLOUDFLARE_AI_STT_MODEL: z.string().default('@cf/openai/whisper-large-v3-turbo'),
  CLOUDFLARE_DAILY_NEURON_LIMIT: z.coerce.number().int().positive().default(9500),

  ZAI_API_KEY: z.string().optional().default(''),
  ZAI_BASE_URL: z.string().default('https://api.z.ai/api/paas/v4/chat/completions'),
  ZAI_LLM_MODEL: z.string().default('glm-4.7-flash'),

  TOKENHARBOR_API_KEY: z.string().optional().default(''),
  TOKENHARBOR_BASE_URL: z.string().default('https://api.tokenharbor.ai/v1/chat/completions'),
  TOKENHARBOR_LLM_MODEL: z.string().default('deepseek-v4.1-flash'),
  TOKENHARBOR_RPM_LIMIT: z.coerce.number().int().positive().default(20),

  // --- Row 4: One-Time Credit / Promo Overflow Buffers ---
  TOOKEN_CLUB_API_KEY: z.string().optional().default(''),
  TOOKEN_CLUB_BASE_URL: z.string().default('https://api.tooken.club/v1/chat/completions'),
  TOOKEN_CLUB_LLM_MODEL: z.string().default('deepseek-v4-flash'),
  TOOKEN_CLUB_ALLOW_PROD: envBool(true),

  BASETEN_API_KEY: z.string().optional().default(''),
  BASETEN_BASE_URL: z.string().default('https://inference.baseten.co/v1/chat/completions'),
  BASETEN_LLM_MODEL: z.string().default('deepseek-ai/DeepSeek-V3-0324'),
  BASETEN_STT_URL: z.string().optional().default(''),
  BASETEN_TTS_URL: z.string().optional().default(''),

  ALIBABA_DASHSCOPE_API_KEY: z.string().optional().default(''),
  ALIBABA_DASHSCOPE_BASE_URL: z
    .string()
    .default('https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions'),
  ALIBABA_QWEN_MODELS: z.string().default('qwen3.8-flash,qwen3.7-max'),
  ALIBABA_QUOTA_EXPIRES_AT: z.string().optional().default(''),

  SCALEWAY_API_KEY: z.string().optional().default(''),
  SCALEWAY_BASE_URL: z.string().default('https://api.scaleway.ai/v1/chat/completions'),
  SCALEWAY_LLM_MODEL: z.string().default('gpt-oss-120b'),

  SAMBANOVA_API_KEY: z.string().optional().default(''),
  SAMBANOVA_BASE_URL: z.string().default('https://api.sambanova.ai/v1/chat/completions'),
  SAMBANOVA_LLM_MODEL: z.string().default('Meta-Llama-3.3-70B-Instruct'),

  FIREWORKS_API_KEY: z.string().optional().default(''),
  FIREWORKS_BASE_URL: z.string().default('https://api.fireworks.ai/inference/v1/chat/completions'),
  FIREWORKS_LLM_MODEL: z.string().default('accounts/fireworks/models/deepseek-v3p1'),
  FIREWORKS_STT_MODEL: z.string().default('whisper-v3-turbo'),

  NEBIUS_API_KEY: z.string().optional().default(''),
  NEBIUS_BASE_URL: z.string().default('https://api.studio.nebius.com/v1/chat/completions'),
  NEBIUS_LLM_MODEL: z.string().default('Qwen/Qwen3-32B'),

  UNIKEY_API_KEY: z.string().optional().default(''),
  UNIKEY_BASE_URL: z.string().default('https://api.unikey.ai/v1/chat/completions'),
  UNIKEY_LLM_MODEL: z.string().default('gpt-4o-mini'),

  OPENCODE_ZEN_API_KEY: z.string().optional().default(''),
  OPENCODE_ZEN_BASE_URL: z.string().default('https://opencode.ai/zen/v1/chat/completions'),
  OPENCODE_ZEN_LLM_MODEL: z.string().default('glm-5.3-flash-free'),

  // Optional CSV overrides for custom routing chains per task
  LLM_CHAIN_SPEAKING: z.string().optional().default(''),
  LLM_CHAIN_ANALYSIS: z.string().optional().default(''),
  LLM_CHAIN_BATCH: z.string().optional().default(''),

  DEEPGRAM_API_KEY: z.string().optional().default(''),

  AZURE_SPEECH_KEY: z.string().optional().default(''),
  AZURE_SPEECH_REGION: z.string().optional().default(''),
  /** A paid Speech service that the server enters with its own identity: there is no key. */
  AZURE_SPEECH_ENDPOINT: z.string().optional().default(''),
  /** OpenAI's models at Azure, entered in the same way. A day of the most requests costs about $6. */
  AZURE_OPENAI_ENDPOINT: z.string().optional().default(''),
  AZURE_OPENAI_MODEL: z.string().default('gpt-4o'),
  AZURE_OPENAI_FALLBACK_MODEL: z.string().default('gpt-4.1-mini'),
  AZURE_OPENAI_DAILY_REQUESTS: z.coerce.number().int().positive().default(1_500),
  /** Clips Azure may listen to at the same time: one with F0, up to a hundred with S0. */
  AZURE_SPEECH_AT_ONCE: z.coerce.number().int().positive().default(1),
  AZURE_F0_MONTHLY_LIMIT_SEC: z.coerce.number().int().positive().default(18000),
  AZURE_F0_SWITCH_THRESHOLD: z.coerce.number().min(0.1).max(1).default(0.85),
  /** Characters Azure's voices may read in a month; then the next service speaks. */
  AZURE_TTS_MONTHLY_CHARS: z.coerce.number().int().positive().default(500_000),
  /** The same for the paid service: a million letters cost up to $22. */
  AZURE_PAID_TTS_MONTHLY_CHARS: z.coerce.number().int().positive().default(4_000_000),

  KOKORO_TTS_URL: z.string().optional().default(''),

  // Stage 1 Infrastructure (Oracle Free VPS / Cloudflare R2)
  DATABASE_URL: z.string().optional().default(''),
  REDIS_URL: z.string().optional().default(''),
  TRAINING_DATA_DIR: z.string().default('training-data'),
  CLOUDFLARE_R2_ENDPOINT: z.string().optional().default(''),
  CLOUDFLARE_R2_BUCKET: z.string().optional().default(''),
  CLOUDFLARE_R2_ACCESS_KEY_ID: z.string().optional().default(''),
  CLOUDFLARE_R2_SECRET_ACCESS_KEY: z.string().optional().default(''),
});

export type TiloraEnv = z.infer<typeof EnvSchema>;

export const env: TiloraEnv = EnvSchema.parse(process.env);

export type GeminiKeyRole = 'dev' | 'staging' | 'prod' | 'content' | 'fallback';

/**
 * Selects strictly ONE Gemini API key corresponding to the active APP_ENV.
 * Never rotates across multiple personal keys at runtime (Section 3.3 compliance).
 */
export function getActiveGeminiKey(
  sourceEnv: Partial<TiloraEnv> = env,
): { key: string; role: GeminiKeyRole } {
  const appEnv = sourceEnv.APP_ENV ?? 'development';

  const roleMap: Record<TiloraEnv['APP_ENV'], { key: string | undefined; role: GeminiKeyRole }> = {
    development: { key: sourceEnv.GEMINI_API_KEY_DEV, role: 'dev' },
    staging: { key: sourceEnv.GEMINI_API_KEY_STAGING, role: 'staging' },
    production: { key: sourceEnv.GEMINI_API_KEY_PROD, role: 'prod' },
    content: { key: sourceEnv.GEMINI_API_KEY_CONTENT, role: 'content' },
  };

  const selected = roleMap[appEnv];
  if (selected.key && selected.key.trim().length > 0) {
    return { key: selected.key.trim(), role: selected.role };
  }

  if (appEnv !== 'production' && sourceEnv.GEMINI_API_KEY?.trim()) {
    return { key: sourceEnv.GEMINI_API_KEY.trim(), role: 'fallback' };
  }

  return { key: '', role: selected.role };
}

import { config as loadDotenv } from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/**
 * Loads `.env` from either the monorepo root or current package directory.
 * Avoids throwing if environment variables are injected externally (e.g. Docker).
 */
export function loadMonorepoEnv(): void {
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

const EnvSchema = z.object({
  APP_ENV: z.enum(['development', 'staging', 'production', 'content']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),

  // 4 separate Gemini accounts per Section 3.3 (never rotate across keys in production)
  GEMINI_API_KEY_DEV: z.string().optional().default(''),
  GEMINI_API_KEY_STAGING: z.string().optional().default(''),
  GEMINI_API_KEY_PROD: z.string().optional().default(''),
  GEMINI_API_KEY_CONTENT: z.string().optional().default(''),
  GEMINI_API_KEY: z.string().optional().default(''),

  GEMINI_FLASH_MODEL: z.string().default('gemini-3.5-flash-lite'),
  GEMINI_FLASH_LITE_MODEL: z.string().default('gemini-3.5-flash-lite'),
  GEMINI_TTS_MODEL: z.string().default('gemini-3.8-flash-lite-tts'),
  GEMINI_TRANSCRIBE_MODEL: z.string().default('gemini-3.5-transcribe'),

  TELEGRAM_BOT_USERNAME: z.string().default('tiloraAi_bot'),
  TELEGRAM_BOT_TOKEN: z.string().optional().default(''),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional().default(''),
  TELEGRAM_BOT_POLLING: z.string().optional().default('auto'),
  TMA_WEB_URL: z.string().optional().default(''),
  TMA_ALLOWED_ORIGIN: z.string().default('*'),

  // Auth & Inter-Service Secrets
  JWT_SECRET: z.string().default('tilora-dev-jwt-secret-change-in-prod'),
  INTERNAL_GATEWAY_SECRET: z.string().default('tilora-dev-gateway-secret-change-in-prod'),

  // Free Tier Daily Quota Limits (Section 2.1 & 4.2, Toshkent UTC+5)
  FREE_DAILY_ACCENT_TESTS: z.coerce.number().int().positive().default(1),
  FREE_DAILY_VOICE_SEC: z.coerce.number().int().positive().default(180),

  // Free Tier Fallback LLM & STT Providers
  GROQ_API_KEY: z.string().optional().default(''),
  GROQ_LLM_MODEL: z.string().default('openai/gpt-oss-120b'),
  GROQ_STT_MODEL: z.string().default('whisper-large-v3-turbo'),

  CEREBRAS_API_KEY: z.string().optional().default(''),
  CEREBRAS_LLM_MODEL: z.string().default('gpt-oss-120b'),

  OPENROUTER_API_KEY: z.string().optional().default(''),
  OPENROUTER_LLM_MODEL: z.string().default('nvidia/nemotron-3.5-lightning:free'),

  DEEPGRAM_API_KEY: z.string().optional().default(''),

  AZURE_SPEECH_KEY: z.string().optional().default(''),
  AZURE_SPEECH_REGION: z.string().optional().default(''),
  AZURE_F0_MONTHLY_LIMIT_SEC: z.coerce.number().int().positive().default(18000),
  AZURE_F0_SWITCH_THRESHOLD: z.coerce.number().min(0.1).max(1).default(0.85),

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

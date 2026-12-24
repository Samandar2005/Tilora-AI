import { DEV_GATEWAY_SECRET, DEV_JWT_SECRET, type TiloraEnv } from './env.js';

export const MIN_SECRET_LENGTH = 32;

type GuardedConfig = Pick<TiloraEnv, 'APP_ENV' | 'JWT_SECRET' | 'INTERNAL_GATEWAY_SECRET'> &
  Partial<
    Pick<TiloraEnv, 'TELEGRAM_BOT_TOKEN' | 'TELEGRAM_BOT_POLLING' | 'TELEGRAM_WEBHOOK_SECRET'>
  >;

/** Characters Telegram accepts in `secret_token` (https://core.telegram.org/bots/api#setwebhook). */
const WEBHOOK_SECRET_RE = /^[A-Za-z0-9_-]{32,256}$/;

/**
 * Lists settings that would let anyone sign their own login token, get a free PRO session or
 * send the bot forged Telegram updates.
 * `APP_ENV=development` opens `/api/v1/auth/dev`, so it is refused inside production builds
 * (the Docker image sets `NODE_ENV=production`).
 */
export function findUnsafeServerConfig(
  config: GuardedConfig,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): string[] {
  const problems: string[] = [];
  const isProductionBuild = nodeEnv === 'production';

  if (config.APP_ENV === 'development') {
    if (!isProductionBuild) return problems;
    problems.push(
      'APP_ENV=development production build ichida taqiqlangan (/api/v1/auth/dev hammaga PRO token beradi). APP_ENV=production yoki staging qiling.',
    );
  }

  for (const name of ['JWT_SECRET', 'INTERNAL_GATEWAY_SECRET'] as const) {
    const value = config[name];
    if (value === DEV_JWT_SECRET || value === DEV_GATEWAY_SECRET) {
      problems.push(`${name} kiritilmagan yoki Git'dagi ochiq dev qiymatida qolgan.`);
    } else if (value.trim().length < MIN_SECRET_LENGTH) {
      problems.push(`${name} juda qisqa (kamida ${MIN_SECRET_LENGTH} belgi kerak).`);
    }
  }

  const usesWebhook =
    Boolean(config.TELEGRAM_BOT_TOKEN?.trim()) && config.TELEGRAM_BOT_POLLING !== 'true';
  if (usesWebhook && !WEBHOOK_SECRET_RE.test(config.TELEGRAM_WEBHOOK_SECRET ?? '')) {
    problems.push(
      "TELEGRAM_WEBHOOK_SECRET kiritilmagan yoki yaroqsiz (32-256 belgi: harf, raqam, _ va -). Usiz bot webhook'i ishlamaydi.",
    );
  }
  return problems;
}

export function assertSafeServerConfig(config: GuardedConfig, nodeEnv?: string): void {
  const problems = findUnsafeServerConfig(config, nodeEnv);
  if (problems.length === 0) return;
  throw new Error(
    `Xavfli sozlama, server ishga tushirilmadi:\n- ${problems.join('\n- ')}\nYangi sir yaratish: openssl rand -hex 32`,
  );
}

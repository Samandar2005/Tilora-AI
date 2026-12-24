import { createHmac, timingSafeEqual } from 'node:crypto';
import type { UiLang } from '../domain/phonetics.js';

export interface TelegramWebAppUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export interface VerifiedTelegramInitData {
  telegramId: bigint;
  authDate: number;
  user: TelegramWebAppUser;
  inferredUiLang: UiLang;
}

export interface TiloraTokenClaims {
  sub: string; // Tilora User.id
  tgId?: string;
  isPro: boolean;
  uiLang: UiLang;
  /** `User.sessionVersion` when the token was issued; tokens from before this field count as 0. */
  sv?: number;
  iat: number;
  exp: number;
}

function mapTelegramLangCode(code?: string): UiLang {
  if (!code) return 'uz_latn';
  const norm = code.toLowerCase();
  if (norm.startsWith('ru')) return 'ru';
  if (norm.startsWith('en')) return 'en';
  if (norm.includes('cyrl')) return 'uz_cyrl';
  return 'uz_latn';
}

/**
 * Verifies official Telegram Mini App `initData` using HMAC-SHA256
 * (`WebAppData` key derivation per Telegram Mini App specification).
 */
export function verifyTelegramInitData(
  initDataRaw: string,
  botToken: string,
  options: { maxAgeSec?: number; nowSec?: number } = {},
): VerifiedTelegramInitData {
  if (!botToken.trim()) {
    throw new Error('TELEGRAM_BOT_TOKEN is not configured');
  }

  const params = new URLSearchParams(initDataRaw);
  const providedHash = params.get('hash');
  if (!providedHash || !/^[0-9a-f]{64}$/i.test(providedHash)) {
    throw new Error('Invalid or missing Telegram initData hash');
  }

  const pairs: string[] = [];
  for (const [key, value] of params.entries()) {
    if (key !== 'hash') {
      pairs.push(`${key}=${value}`);
    }
  }
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expectedHashHex = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const providedBuf = Buffer.from(providedHash.toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedHashHex, 'hex');
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    throw new Error('Telegram initData signature verification failed');
  }

  const authDate = Number(params.get('auth_date') ?? '0');
  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  const maxAgeSec = options.maxAgeSec ?? 86_400; // 24 hours
  if (!Number.isFinite(authDate) || authDate <= 0 || nowSec - authDate > maxAgeSec) {
    throw new Error('Telegram initData expired');
  }

  const userRaw = params.get('user');
  if (!userRaw) {
    throw new Error('Telegram initData missing user payload');
  }

  const user = JSON.parse(userRaw) as TelegramWebAppUser;
  if (!user.id || !Number.isInteger(user.id)) {
    throw new Error('Invalid Telegram user ID in initData');
  }

  return {
    telegramId: BigInt(user.id),
    authDate,
    user,
    inferredUiLang: mapTelegramLangCode(user.language_code),
  };
}

/**
 * Signs a compact HS256 JWT token shared between Node API and Go Voice Gateway.
 */
export function signTiloraToken(
  claims: Omit<TiloraTokenClaims, 'iat' | 'exp'>,
  secret: string,
  ttlSec = 86_400 * 7,
  nowSec: number = Math.floor(Date.now() / 1000),
): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      ...claims,
      iat: nowSec,
      exp: nowSec + ttlSec,
    }),
  ).toString('base64url');

  const sig = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

/**
 * Verifies an HS256 JWT issued by `signTiloraToken`.
 */
export function verifyTiloraToken(
  token: string,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): TiloraTokenClaims {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed bearer token');
  }
  const [header, payload, providedSig] = parts;
  const expectedSig = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('Invalid bearer token signature');
  }

  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as TiloraTokenClaims;
  if (!claims.sub || !claims.exp || claims.exp <= nowSec) {
    throw new Error('Bearer token expired');
  }

  return claims;
}

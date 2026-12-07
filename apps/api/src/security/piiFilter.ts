import { randomUUID } from 'node:crypto';

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const UZ_OR_INTL_PHONE_RE = /(?:\+?\d[\d\s\-()]{7,16}\d)/g;
const TELEGRAM_HANDLE_RE = /(?:^|[\s(,])@[a-zA-Z0-9_]{4,32}\b/g;
const TELEGRAM_ID_TEXT_RE = /\b(?:telegram[_\s]?id|tg[_\s]?id|chat[_\s]?id)\s*[:=]\s*\d{5,15}\b/gi;

const FORBIDDEN_PII_KEYS = new Set([
  'telegramid',
  'telegram_id',
  'phone',
  'phonenumber',
  'phone_number',
  'email',
  'username',
  'displayname',
  'display_name',
  'avatarurl',
  'avatar_url',
  'avatardataurl',
  'password',
  'passwordhash',
  'password_hash',
  'firstname',
  'first_name',
  'lastname',
  'last_name',
  'fullname',
  'full_name',
  'userid',
]);

export interface SanitizedAiPayload {
  sessionUuid: string;
  sanitizedText: string;
  redactionsCount: number;
}

/**
 * Generates an anonymous per-session UUID for external free-tier AI requests
 * so real user identifiers (DB userId, telegramId, phone) never leave the server.
 */
export function createAnonymousSessionUuid(): string {
  return randomUUID();
}

/**
 * Redacts PII patterns (emails, phone numbers, @handles, numeric Telegram IDs)
 * before sending any prompt or transcript to Free Tier AI APIs (Section 6.2).
 */
export function sanitizeTextForFreeAi(
  input: string,
  sessionUuid: string = createAnonymousSessionUuid(),
): SanitizedAiPayload {
  let redactionsCount = 0;

  const replaceAndCount = (text: string, pattern: RegExp, token: string): string => {
    return text.replace(pattern, (match) => {
      redactionsCount += 1;
      // Preserve leading whitespace for handle matches
      if (token === '[REDACTED_HANDLE]' && /^\s/.test(match)) {
        return `${match[0]}${token}`;
      }
      return token;
    });
  };

  let sanitized = input;
  sanitized = replaceAndCount(sanitized, EMAIL_RE, '[REDACTED_EMAIL]');
  sanitized = replaceAndCount(sanitized, TELEGRAM_ID_TEXT_RE, '[REDACTED_TG_ID]');
  sanitized = replaceAndCount(sanitized, TELEGRAM_HANDLE_RE, '[REDACTED_HANDLE]');
  sanitized = replaceAndCount(sanitized, UZ_OR_INTL_PHONE_RE, '[REDACTED_PHONE]');

  return {
    sessionUuid,
    sanitizedText: sanitized,
    redactionsCount,
  };
}

/**
 * Strips forbidden PII object fields recursively and ensures only anonymous
 * metadata is serialized into AI provider payloads.
 */
export function assertAndStripPiiObject<T extends Record<string, unknown>>(
  payload: T,
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(payload)) {
    if (FORBIDDEN_PII_KEYS.has(key.toLowerCase())) {
      continue;
    }
    if (typeof value === 'string') {
      clean[key] = sanitizeTextForFreeAi(value).sanitizedText;
    } else if (Array.isArray(value)) {
      clean[key] = value.map((item) =>
        typeof item === 'string'
          ? sanitizeTextForFreeAi(item).sanitizedText
          : item && typeof item === 'object'
            ? assertAndStripPiiObject(item as Record<string, unknown>)
            : item,
      );
    } else if (value && typeof value === 'object') {
      clean[key] = assertAndStripPiiObject(value as Record<string, unknown>);
    } else {
      clean[key] = value;
    }
  }

  return clean;
}

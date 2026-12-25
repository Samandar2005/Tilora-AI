import type { TranslationPack } from '../i18n/translations.ts';
import { ApiError } from './apiClient.ts';

/**
 * Why there is no microphone. Telegram's web version shows apps in a frame and asks the learner itself,
 * but the frame gets the microphone only when the app is opened again.
 */
export function micText(t: TranslationPack): string {
  const { featurePolicy } = document as Document & {
    featurePolicy?: { allowsFeature: (name: string) => boolean };
  };
  const isFramed = window.self !== window.top;
  return isFramed && featurePolicy?.allowsFeature('microphone') === false
    ? t.micReopen
    : t.micDenied;
}

/** What to tell the learner about a failed request, in their language and without internals. */
export function errorText(err: unknown, t: TranslationPack): string {
  if (err instanceof TypeError) return t.connectionError; // how fetch reports a lost connection
  if (!(err instanceof ApiError)) return t.error;
  if (err.code === 'HTTP_ERROR') return t.connectionError; // a proxy answered instead of the API
  const known: Record<string, string> = {
    INVALID_CREDENTIALS: t.errCredentials,
    INVALID_PASSWORD: t.errPassword,
    TOO_MANY_ATTEMPTS: t.errTooMany,
    RESET_LINK_INVALID: t.errResetLink,
    MAIL_NOT_CONFIGURED: t.errMailOff,
    PRONUNCIATION_UNAVAILABLE: t.errNotRated,
    TALK_TOO_SHORT: t.summaryShort,
    ANSWER_TOO_SHORT: t.errTooShort,
    SCENE_REFUSED: t.errScene,
    ANSWER_TOO_LONG: t.errTooLong,
    WRONG_CODE: t.errWrongCode,
    GROUP_NOT_FOUND: t.errGroupGone,
    HOMEWORK_NOT_FOUND: t.errGroupGone,
    OWN_GROUP: t.errOwnGroup,
    GROUP_FULL: t.errGroupFull,
    TOO_MANY_GROUPS: t.errGroupLimit,
    TOO_MUCH_HOMEWORK: t.errGroupLimit,
    NO_ATTEMPTS_LEFT: t.errNoAttempts,
    WRITE_INSTEAD: t.errWriteInstead,
    NOT_UNDERSTOOD: t.errNotUnderstood,
    HOMEWORK_CLOSED: t.errHomeworkClosed,
    TELEGRAM_OFF: t.errTelegramOff,
    TELEGRAM_TAKEN: t.errTelegramTaken,
    DOOR_GONE: t.tgGone,
  };
  if (known[err.code]) return known[err.code];
  if (err.status === 409) return t.errTaken;
  if (err.status === 422) return t.errNoSpeech;
  if (err.status >= 500 || err.code === 'VALIDATION_ERROR') return t.error;
  return err.message; // written by the API for the learner
}

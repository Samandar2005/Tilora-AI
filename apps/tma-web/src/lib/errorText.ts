import type { TranslationPack } from '../i18n/translations.ts';
import { ApiError } from './apiClient.ts';

/** What to tell the learner about a failed request, in their language and without internals. */
export function errorText(err: unknown, t: TranslationPack): string {
  if (err instanceof TypeError) return t.connectionError; // how fetch reports a lost connection
  if (!(err instanceof ApiError)) return t.error;
  if (err.code === 'HTTP_ERROR') return t.connectionError; // a proxy answered instead of the API
  if (err.status >= 500 || err.code === 'VALIDATION_ERROR') return t.error;
  return err.message; // written by the API for the learner, such as "wrong password"
}

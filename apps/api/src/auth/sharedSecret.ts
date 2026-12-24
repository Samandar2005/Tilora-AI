import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Checks a shared secret sent in a header, in constant time. An unset secret matches nothing,
 * so a missing setting closes the endpoint instead of opening it to everyone.
 */
export function matchesSharedSecret(provided: unknown, expected: string): boolean {
  if (typeof provided !== 'string' || !expected.trim()) return false;
  return timingSafeEqual(digest(provided), digest(expected));
}

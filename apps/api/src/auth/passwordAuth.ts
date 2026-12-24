import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const KEY_LEN = 64;
/** Runs in the thread pool, so a burst of logins cannot freeze other requests. */
const deriveKey = promisify(scrypt) as (
  password: string,
  salt: string,
  keyLen: number,
) => Promise<Buffer>;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Reads a login field as either an email or a username. A username never contains "@", so an
 * account named `victimgmail.com` cannot stand in for the email `victim@gmail.com`.
 */
export function parseLoginIdentifier(raw: string): { email: string } | { username: string } {
  return raw.includes('@') ? { email: normalizeEmail(raw) } : { username: normalizeUsername(raw) };
}

/**
 * Hashes a user password with a per-user random salt using Node's native scrypt KDF.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await deriveKey(password, salt, KEY_LEN)).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Verifies a password against a stored `scrypt$<salt>$<hash>` string in constant time.
 */
export async function verifyPassword(
  password: string,
  storedHash: string | null | undefined,
): Promise<boolean> {
  if (!storedHash) {
    // Same work as a real check, so response time does not reveal whether an account exists
    await deriveKey(password, 'no-such-account', KEY_LEN);
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const derived = await deriveKey(password, salt, KEY_LEN);
    const expected = Buffer.from(expectedHex, 'hex');
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

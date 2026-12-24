import { createHmac, timingSafeEqual } from 'node:crypto';

export const PASSWORD_RESET_TTL_SEC = 30 * 60;

/** The parts of an account a reset link is bound to. */
export interface PasswordResetSubject {
  userId: string;
  passwordHash: string;
  sessionVersion: number;
}

/**
 * The key contains the current password hash, so a link stops working once the password changes:
 * it is valid for one reset and nothing has to be stored for it.
 */
function signature(payload: string, subject: PasswordResetSubject, secret: string): Buffer {
  const key = createHmac('sha256', secret)
    .update(`password-reset:${subject.sessionVersion}:${subject.passwordHash}`)
    .digest();
  return createHmac('sha256', key).update(payload).digest();
}

export function signPasswordResetToken(
  subject: PasswordResetSubject,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): string {
  const payload = Buffer.from(
    JSON.stringify({ sub: subject.userId, exp: nowSec + PASSWORD_RESET_TTL_SEC }),
  ).toString('base64url');
  return `${payload}.${signature(payload, subject, secret).toString('base64url')}`;
}

/** Whose link this claims to be. Not trusted until `isPasswordResetTokenValid` has agreed. */
export function readPasswordResetUserId(token: string): string | null {
  try {
    const { sub } = JSON.parse(Buffer.from(token.split('.')[0] ?? '', 'base64url').toString()) as {
      sub?: unknown;
    };
    return typeof sub === 'string' && sub ? sub : null;
  } catch {
    return null;
  }
}

export function isPasswordResetTokenValid(
  token: string,
  subject: PasswordResetSubject,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): boolean {
  const [payload, given, ...rest] = token.split('.');
  if (!payload || !given || rest.length > 0) return false;
  const expected = signature(payload, subject, secret);
  const actual = Buffer.from(given, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false;
  const { sub, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
    sub: string;
    exp: number;
  };
  return sub === subject.userId && exp > nowSec;
}

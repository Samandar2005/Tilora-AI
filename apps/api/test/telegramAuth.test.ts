import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  signTiloraToken,
  verifyTelegramInitData,
  verifyTiloraToken,
} from '../src/auth/telegramAuth.js';

function buildSignedInitData(
  botToken: string,
  userObj: Record<string, unknown>,
  authDateSec: number,
): string {
  const params = new URLSearchParams();
  params.set('auth_date', String(authDateSec));
  params.set('query_id', 'AAHdF6IQAAAAAN0XohDhrOrc');
  params.set('user', JSON.stringify(userObj));

  const pairs = Array.from(params.entries())
    .map(([k, v]) => `${k}=${v}`)
    .sort();
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secretKey).update(pairs.join('\n')).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

describe('Telegram initData Auth & JWT', () => {
  const botToken = '999999999:AAFakeBotTokenForUnitTestingOnly';

  it('verifies valid Telegram WebApp initData and maps Russian/Uzbek language', () => {
    const nowSec = 1_796_600_000;
    const initData = buildSignedInitData(
      botToken,
      { id: 123456789, first_name: 'Samandar', language_code: 'ru' },
      nowSec - 60,
    );

    const verified = verifyTelegramInitData(initData, botToken, { nowSec });
    expect(verified.telegramId).toBe(123456789n);
    expect(verified.inferredUiLang).toBe('ru');
  });

  it('rejects tampered signature and expired initData', () => {
    const nowSec = 1_796_600_000;
    const initData = buildSignedInitData(
      botToken,
      { id: 123456789, first_name: 'Samandar', language_code: 'uz' },
      nowSec - 60,
    );

    expect(() =>
      verifyTelegramInitData(initData.replace(/hash=[0-9a-f]+/, `hash=${'0'.repeat(64)}`), botToken, {
        nowSec,
      }),
    ).toThrow(/signature/i);

    const oldInitData = buildSignedInitData(
      botToken,
      { id: 123456789, language_code: 'uz' },
      nowSec - 100_000,
    );
    expect(() => verifyTelegramInitData(oldInitData, botToken, { nowSec })).toThrow(/expired/i);
  });

  it('signs and verifies Tilora HS256 JWT tokens', () => {
    const nowSec = 1_796_600_000;
    const token = signTiloraToken(
      { sub: 'usr_123', tgId: '777', isPro: false, uiLang: 'uz_latn' },
      'super-secret',
      3600,
      nowSec,
    );

    const claims = verifyTiloraToken(token, 'super-secret', nowSec + 100);
    expect(claims.sub).toBe('usr_123');
    expect(claims.isPro).toBe(false);

    expect(() => verifyTiloraToken(token, 'wrong-secret', nowSec + 100)).toThrow(/signature/i);
    expect(() => verifyTiloraToken(token, 'super-secret', nowSec + 4000)).toThrow(/expired/i);
  });
});

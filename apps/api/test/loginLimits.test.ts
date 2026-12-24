import type { Redis } from 'ioredis';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { buildApp } from '../src/server.js';
import { AttemptLimiter } from '../src/services/attemptLimiter.js';
import { QuotaGuard } from '../src/services/quotaGuard.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const savedHops = env.TRUST_PROXY_HOPS;
afterEach(() => {
  env.TRUST_PROXY_HOPS = savedHops;
  vi.useRealTimers();
});

async function setup() {
  const store = new InMemoryTiloraStore();
  const app = await buildApp({ store, quotaGuard: new QuotaGuard(store, null) });
  const register = (username: string, email = '', remoteAddress = '10.0.0.1') =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      remoteAddress,
      payload: { username, email, displayName: username, password: 'right-password' },
    });
  const login = (
    identifier: string,
    password: string,
    remoteAddress = '10.0.0.1',
    headers: Record<string, string> = {},
  ) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      remoteAddress,
      headers,
      payload: { identifier, password },
    });
  return { register, login };
}

describe('Password guessing', () => {
  it('stops after five wrong passwords, even when the next one is right', async () => {
    const { register, login } = await setup();
    await register('victim');
    for (let i = 0; i < 5; i += 1) expect((await login('victim', `wrong${i}`)).statusCode).toBe(401);
    const blocked = await login('victim', 'right-password');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error).toBe('TOO_MANY_ATTEMPTS');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(800);
  });

  it('counts parallel guesses and spelling variants of one username together', async () => {
    const { register, login } = await setup();
    await register('victim');
    const variants = ['victim', 'VICTIM', ' victim ', 'v!ictim', 'vic tim'];
    const responses = await Promise.all(
      Array.from({ length: 25 }, (_x, i) => login(variants[i % variants.length], `wrong${i}`)),
    );
    expect(responses.filter((r) => r.statusCode === 401)).toHaveLength(5);
    expect(responses.filter((r) => r.statusCode === 429)).toHaveLength(20);
  });

  it('does not let one address lock the owner out elsewhere, but stops a distributed attack', async () => {
    const { register, login } = await setup();
    await register('victim');
    for (let i = 0; i < 60; i += 1) await login('victim', `wrong${i}`, '10.6.6.6');
    expect((await login('victim', 'right-password', '10.0.0.2')).statusCode).toBe(200);

    const codes: number[] = [];
    for (let i = 0; i < 40; i += 1) {
      codes.push((await login('victim', `wrong${i}`, `10.7.0.${i}`)).statusCode);
    }
    expect(codes.filter((c) => c === 401)).toHaveLength(30);
  });

  it('starts counting again after a correct password and after the window ends', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { register, login } = await setup();
    await register('learner');
    for (let round = 0; round < 3; round += 1) {
      for (let i = 0; i < 4; i += 1) await login('learner', 'typo');
      expect((await login('learner', 'right-password')).statusCode).toBe(200);
    }
    for (let i = 0; i < 6; i += 1) await login('learner', 'typo');
    expect((await login('learner', 'right-password')).statusCode).toBe(429);
    vi.setSystemTime(Date.now() + 15 * 60_000 + 1_000);
    expect((await login('learner', 'right-password')).statusCode).toBe(200);
  });

  it('limits one address trying many accounts, using the real client address behind a proxy', async () => {
    const spray = async (login: Awaited<ReturnType<typeof setup>>['login'], ipOf: (i: number) => string) => {
      const responses = await Promise.all(
        Array.from({ length: 110 }, (_x, i) =>
          login(`user${i}`, 'Password1', '172.18.0.1', { 'x-forwarded-for': ipOf(i) }),
        ),
      );
      return responses.filter((r) => r.statusCode === 429).length;
    };
    env.TRUST_PROXY_HOPS = 1;
    expect(await spray((await setup()).login, () => '203.0.113.9')).toBe(10);
    expect(await spray((await setup()).login, (i) => `203.0.113.${i}`)).toBe(0);
    // An unconfigured proxy must not make all learners share one limit
    env.TRUST_PROXY_HOPS = 0;
    expect(await spray((await setup()).login, () => '203.0.113.9')).toBe(0);
  }, 30_000);
});

describe('Login identifiers', () => {
  it('keeps an email login working when someone registers a look-alike username', async () => {
    const { register, login } = await setup();
    expect((await register('owner', 'victim@gmail.com')).statusCode).toBe(200);
    expect((await register('victimgmail.com')).statusCode).toBe(200);
    const res = await login('Victim@Gmail.com', 'right-password');
    expect(res.statusCode).toBe(200);
    expect(res.json().user.username).toBe('owner');
  });
});

describe('AttemptLimiter with Redis', () => {
  it('uses the shared counter, and memory when Redis is down', async () => {
    let count = 5;
    const exec = vi.fn(async (): Promise<unknown> => [[null, null], [null, (count += 1)], [null, 42]]);
    const chain = { set: vi.fn(), incr: vi.fn(), ttl: vi.fn(), exec };
    chain.set.mockReturnValue(chain);
    chain.incr.mockReturnValue(chain);
    chain.ttl.mockReturnValue(chain);
    const limiter = new AttemptLimiter({ multi: () => chain } as unknown as Redis);

    expect(await limiter.hit('k', 5, 60)).toEqual({ allowed: false, retryAfterSec: 42 });
    expect(chain.set).toHaveBeenCalledWith('tilora:attempts:k', 0, 'EX', 60, 'NX');

    exec.mockRejectedValue(new Error('connection lost'));
    expect((await limiter.hit('k', 1, 60)).allowed).toBe(true);
    expect((await limiter.hit('k', 1, 60)).allowed).toBe(false);
  });
});

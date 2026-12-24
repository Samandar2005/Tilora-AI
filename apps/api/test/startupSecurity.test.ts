import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEV_GATEWAY_SECRET, DEV_JWT_SECRET } from '../src/config/env.js';
import { assertSafeServerConfig, findUnsafeServerConfig } from '../src/config/startupGuard.js';
import { ensureDefaultProAccount, SEEDED_PRO_ACCOUNT } from '../src/services/accountService.js';
import { InMemoryTiloraStore } from '../src/store/tiloraStore.js';

const JWT = 'a'.repeat(64);
const GATEWAY = 'b'.repeat(64);
const safe = { APP_ENV: 'production', JWT_SECRET: JWT, INTERNAL_GATEWAY_SECRET: GATEWAY } as const;

describe('Startup guard: public secrets and dev mode never reach a server', () => {
  it('accepts strong secrets, and dev defaults only for local development', () => {
    expect(findUnsafeServerConfig(safe, 'production')).toEqual([]);
    expect(
      findUnsafeServerConfig(
        {
          APP_ENV: 'development',
          JWT_SECRET: DEV_JWT_SECRET,
          INTERNAL_GATEWAY_SECRET: DEV_GATEWAY_SECRET,
        },
        undefined,
      ),
    ).toEqual([]);
  });

  it.each(['staging', 'production', 'content'] as const)('rejects public secrets in %s', (APP_ENV) => {
    const problems = findUnsafeServerConfig(
      { APP_ENV, JWT_SECRET: DEV_JWT_SECRET, INTERNAL_GATEWAY_SECRET: DEV_GATEWAY_SECRET },
      undefined,
    );
    expect(problems).toHaveLength(2);
    expect(problems.join()).toContain('JWT_SECRET');
    expect(problems.join()).toContain('INTERNAL_GATEWAY_SECRET');
  });

  it('rejects short secrets and a dev secret reused under the other name', () => {
    expect(findUnsafeServerConfig({ ...safe, JWT_SECRET: 'short' }, 'production')).toHaveLength(1);
    expect(
      findUnsafeServerConfig({ ...safe, JWT_SECRET: DEV_GATEWAY_SECRET }, 'production'),
    ).toHaveLength(1);
  });

  it('rejects APP_ENV=development inside a production build even with strong secrets', () => {
    expect(() =>
      assertSafeServerConfig({ ...safe, APP_ENV: 'development' }, 'production'),
    ).toThrow(/auth\/dev/);
  });

  it('requires a webhook secret for a server bot, but not for polling or a server without a bot', () => {
    const bot = { ...safe, TELEGRAM_BOT_TOKEN: 'test-token', TELEGRAM_BOT_POLLING: 'auto' };
    expect(findUnsafeServerConfig(bot, 'production').join()).toContain('TELEGRAM_WEBHOOK_SECRET');
    for (const bad of ['short', `${'a'.repeat(40)}!`, ' '.repeat(40)]) {
      expect(
        findUnsafeServerConfig({ ...bot, TELEGRAM_WEBHOOK_SECRET: bad }, 'production'),
      ).toHaveLength(1);
    }
    expect(
      findUnsafeServerConfig({ ...bot, TELEGRAM_WEBHOOK_SECRET: 'c'.repeat(64) }, 'production'),
    ).toEqual([]);
    expect(findUnsafeServerConfig({ ...bot, TELEGRAM_BOT_POLLING: 'true' }, 'production')).toEqual(
      [],
    );
    expect(findUnsafeServerConfig({ ...bot, APP_ENV: 'development' }, undefined)).toEqual([]);
  });

  // Runs the real entry point so that removing the guard from `bootstrap()` fails the suite.
  it.each([
    ['empty JWT_SECRET in production', { APP_ENV: 'production', JWT_SECRET: '', NODE_ENV: '' }],
    [
      'bot token without a webhook secret',
      {
        APP_ENV: 'production',
        JWT_SECRET: JWT,
        NODE_ENV: 'production',
        TELEGRAM_BOT_TOKEN: 'test-token',
        TELEGRAM_BOT_POLLING: 'auto',
        TELEGRAM_WEBHOOK_SECRET: '',
      },
    ],
    [
      '.env.example copied into the Docker image',
      { APP_ENV: 'development', JWT_SECRET: DEV_JWT_SECRET, NODE_ENV: 'production' },
    ],
  ])(
    'the server process refuses to start: %s',
    async (_name, vars) => {
      const { code, stderr } = await new Promise<{ code: unknown; stderr: string }>((done) => {
        execFile(
          process.execPath,
          ['--import', 'tsx', 'src/index.ts'],
          {
            cwd: fileURLToPath(new URL('..', import.meta.url)),
            timeout: 20_000,
            env: {
              ...process.env,
              INTERNAL_GATEWAY_SECRET: GATEWAY,
              DATABASE_URL: '',
              REDIS_URL: '',
              TELEGRAM_BOT_TOKEN: '',
              HOST: '127.0.0.1',
              TILORA_API_PORT: '39117',
              ...vars,
            },
          },
          (err, _stdout, errOut) => done({ code: err?.code ?? null, stderr: errOut }),
        );
      });
      expect(stderr).toContain('Xavfli sozlama');
      expect(code).toBe(1);
    },
    30_000,
  );
});

describe('PRO QA account is local-only and has no built-in password', () => {
  it.each([
    ['production', 'some-password'],
    ['staging', 'some-password'],
    ['development', ''],
  ] as const)('creates nothing for APP_ENV=%s, SEED_PRO_PASSWORD="%s"', async (APP_ENV, password) => {
    const store = new InMemoryTiloraStore();
    expect(await ensureDefaultProAccount(store, { APP_ENV, SEED_PRO_PASSWORD: password })).toBeNull();
    expect(await store.authenticateLocalAccount(SEEDED_PRO_ACCOUNT.username, password)).toBeNull();
    expect(SEEDED_PRO_ACCOUNT).not.toHaveProperty('password');
  });
});

describe('Deployment files', () => {
  const readRepoFile = (path: string) =>
    readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), 'utf8');

  it('passes the root .env to every docker compose call in the deploy workflow', () => {
    const calls = readRepoFile('.github/workflows/deploy.yml')
      .split(/\r?\n/)
      .filter((line) => line.includes('docker compose'));
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call).toContain('--env-file .env');
  });

  it('builds the web app with a checked API address before publishing it', () => {
    const job = readRepoFile('.github/workflows/deploy.yml').split('deploy-tma-cloudflare:')[1];
    const steps = [
      'https://?*) ;;',
      'npm ci',
      'npm --workspace @tilora/tma-web run build',
      'pages deploy apps/tma-web/dist',
    ].map((text) => job.indexOf(text));
    expect(steps.every((position) => position > 0)).toBe(true);
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
    expect(job).toContain('VITE_API_BASE_URL: ${{ vars.VITE_API_BASE_URL }}');
  });

  it('has no fallback for secrets in compose and ignores the local APP_ENV', () => {
    const compose = readRepoFile('infra/docker-compose.oracle.yml');
    for (const name of ['JWT_SECRET', 'INTERNAL_GATEWAY_SECRET', 'POSTGRES_PASSWORD']) {
      const uses = compose.match(new RegExp(`\\$\\{${name}[^}]*\\}`, 'g')) ?? [];
      expect(uses, name).toHaveLength(2);
      for (const use of uses) expect(use).toContain(`\${${name}:?`);
    }
    expect(compose).not.toContain('${APP_ENV');
  });
});

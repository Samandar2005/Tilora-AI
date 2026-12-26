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

  it.each(['staging', 'production', 'content'] as const)(
    'rejects public secrets in %s',
    (APP_ENV) => {
      const problems = findUnsafeServerConfig(
        { APP_ENV, JWT_SECRET: DEV_JWT_SECRET, INTERNAL_GATEWAY_SECRET: DEV_GATEWAY_SECRET },
        undefined,
      );
      expect(problems).toHaveLength(2);
      expect(problems.join()).toContain('JWT_SECRET');
      expect(problems.join()).toContain('INTERNAL_GATEWAY_SECRET');
    },
  );

  it('rejects short secrets and a dev secret reused under the other name', () => {
    expect(findUnsafeServerConfig({ ...safe, JWT_SECRET: 'short' }, 'production')).toHaveLength(1);
    expect(
      findUnsafeServerConfig({ ...safe, JWT_SECRET: DEV_GATEWAY_SECRET }, 'production'),
    ).toHaveLength(1);
  });

  it('rejects APP_ENV=development inside a production build even with strong secrets', () => {
    expect(() => assertSafeServerConfig({ ...safe, APP_ENV: 'development' }, 'production')).toThrow(
      /auth\/dev/,
    );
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
  ] as const)(
    'creates nothing for APP_ENV=%s, SEED_PRO_PASSWORD="%s"',
    async (APP_ENV, password) => {
      const store = new InMemoryTiloraStore();
      expect(
        await ensureDefaultProAccount(store, { APP_ENV, SEED_PRO_PASSWORD: password }),
      ).toBeNull();
      expect(
        await store.authenticateLocalAccount(SEEDED_PRO_ACCOUNT.username, password),
      ).toBeNull();
      expect(SEEDED_PRO_ACCOUNT).not.toHaveProperty('password');
    },
  );
});

describe('Deployment files', () => {
  const readRepoFile = (path: string) =>
    readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), 'utf8');

  it('has no fallback for secrets in compose and ignores the local APP_ENV', () => {
    const compose = readRepoFile('infra/docker-compose.server.yml');
    for (const name of ['JWT_SECRET', 'INTERNAL_GATEWAY_SECRET', 'POSTGRES_PASSWORD']) {
      const uses = compose.match(new RegExp(`\\$\\{${name}[^}]*\\}`, 'g')) ?? [];
      expect(uses, name).toHaveLength(2);
      for (const use of uses) expect(use).toContain(`\${${name}:?`);
    }
    expect(compose).not.toContain('${APP_ENV');
  });

  it('open nothing but the web server to the internet', () => {
    const compose = readRepoFile('infra/docker-compose.server.yml');
    const ports = [...compose.matchAll(/- "((?:[\d.]+:)?\d+:\d+(?:\/udp)?)"/g)].map(
      ([, port]) => port,
    );
    expect(ports.filter((port) => !port.startsWith('127.0.0.1:'))).toEqual([
      '80:80',
      '443:443',
      '443:443/udp',
    ]);
    const caddy = readRepoFile('infra/caddy/Caddyfile');
    expect(caddy.indexOf('respond 404')).toBeLessThan(caddy.indexOf('reverse_proxy api:3000'));
  });

  it('let a new server make every secret by itself', () => {
    const setup = readRepoFile('infra/server/setup.sh');
    for (const name of [
      'JWT_SECRET',
      'INTERNAL_GATEWAY_SECRET',
      'POSTGRES_PASSWORD',
      'TELEGRAM_WEBHOOK_SECRET',
    ]) {
      expect(setup).toContain(`${name}=$(openssl rand -hex 32)`);
    }
  });

  it('hand a word to the shell of the server as one word, whatever is in it', async () => {
    const { quoted } = (await import(
      new URL('../../../infra/server/run.mjs', import.meta.url).href
    )) as { quoted: (word: string) => string };
    expect(quoted('Ali Valiyev')).toBe("'Ali Valiyev'");
    expect(quoted("O'ktam; rm -rf / $(id)")).toBe("'O'\\''ktam; rm -rf / $(id)'");
  });

  it('gives every build of the app that is handed out a higher number', async () => {
    const { nextVersion } = (await import(
      new URL('../../../infra/server/release-app.mjs', import.meta.url).href
    )) as {
      nextVersion: (pubspec: string) => { version: string; number: number; pubspec: string };
    };
    const now = readFileSync(new URL('../../mobile/pubspec.yaml', import.meta.url), 'utf8');
    const next = nextVersion(now);
    expect(next.pubspec).toContain(`version: ${next.version}+${next.number}`);
    expect(nextVersion(next.pubspec).number).toBe(next.number + 1);
    expect(next.pubspec.replace(/^version:.*$/m, '')).toBe(now.replace(/^version:.*$/m, ''));
  });

  it('send the server its keys, and nothing of this computer', async () => {
    const { keysFor } = (await import(
      new URL('../../../infra/server/send-keys.mjs', import.meta.url).href
    )) as { keysFor: (env: string) => Map<string, string> };
    const keys = keysFor(
      [
        '# GROQ_API_KEY=old',
        'APP_ENV=development',
        'GEMINI_API_KEY_DEV=dev',
        'GEMINI_API_KEY_PROD=prod ',
        'AZURE_SPEECH_KEY=azure==',
        'JWT_SECRET=mine',
        'DATABASE_URL=postgresql://here',
        'TILORA_SERVER=somebody@somewhere',
        'GROQ_API_KEY=',
        'SMTP_URL=""',
        'GEMINI_ANALYSIS_MODEL=lite\r',
      ].join('\n'),
    );
    expect([...keys.values()]).toEqual([
      'GEMINI_API_KEY_PROD=prod',
      'AZURE_SPEECH_KEY=azure==',
      'GEMINI_ANALYSIS_MODEL=lite',
    ]);
  });

  it('let only the owner sign in to the server, with a key', () => {
    const { resources } = JSON.parse(readRepoFile('infra/azure/server.json'));
    const of = (type: string) =>
      resources.find((item: { type: string }) => item.type.endsWith(type)).properties;
    const ssh = of('networkSecurityGroups').securityRules.filter(
      (rule: { properties: { destinationPortRange?: string } }) =>
        rule.properties.destinationPortRange === '22',
    );
    expect(ssh).toHaveLength(1);
    expect(ssh[0].properties.sourceAddressPrefix).toBe("[parameters('sshFrom')]");
    const linux = of('virtualMachines').osProfile.linuxConfiguration;
    expect(linux.disablePasswordAuthentication).toBe(true);
  });
});

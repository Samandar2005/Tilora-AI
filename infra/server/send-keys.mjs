// Sends the keys of the AI services from the .env of this computer to the server, which starts the API
// again with them:  npm run server:keys
//
// Only names are shown. What belongs to this computer, or to the server itself, stays where it is.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENV_FILE = fileURLToPath(new URL('../../.env', import.meta.url));
const NOT_FOR_THE_SERVER =
  /^(APP_ENV|HOST|PORT|TILORA_.*|DATABASE_URL|TEST_DATABASE_URL|REDIS_URL|POSTGRES_.*|KOKORO_TTS_URL|SITE_DOMAIN|TMA_.*|TRUST_PROXY_HOPS|JWT_SECRET|INTERNAL_GATEWAY_SECRET|SEED_.*|GEMINI_API_KEY|GEMINI_API_KEY_(DEV|STAGING|CONTENT))$/;

/** The lines of a .env that are for the server: those with a value, once each. */
export function keysFor(env) {
  const lines = new Map();
  for (const line of env.split(/\r?\n/)) {
    const [, name, value] = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line) ?? [];
    if (!name || !value || value === '""' || NOT_FOR_THE_SERVER.test(name)) continue;
    lines.set(name, `${name}=${value}`);
  }
  return lines;
}

/** Where the server is: TILORA_SERVER=tilora@tilora.swedencentral.cloudapp.azure.com */
const serverIn = (env) => /^\s*TILORA_SERVER\s*=\s*(\S+)/m.exec(env)?.[1];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = readFileSync(ENV_FILE, 'utf8');
  const server = process.argv[2] ?? serverIn(env);
  const keys = keysFor(env);
  if (!server) {
    console.error(
      '.env da TILORA_SERVER yo‘q (masalan tilora@tilora.swedencentral.cloudapp.azure.com).',
    );
    process.exit(1);
  }
  if (keys.size === 0) {
    console.error('.env da serverga yuboriladigan kalit topilmadi.');
    process.exit(1);
  }
  console.log(`Serverga yuborilmoqda (qiymatlar ko‘rsatilmaydi): ${[...keys.keys()].join(', ')}`);
  const ssh = spawn(
    'ssh',
    [
      '-i', join(homedir(), '.ssh', 'tilora_azure'),
      '-o', 'StrictHostKeyChecking=accept-new',
      '-o', 'ConnectTimeout=15',
      server,
      'sudo bash /opt/tilora/app/infra/server/take-keys.sh',
    ], // prettier-ignore
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  ssh.stdin.end(`${[...keys.values()].join('\n')}\n`);
  ssh.on('close', (code) => {
    if (code === 0) console.log('Tayyor.');
    else if (code !== 255) console.log(`Yuborilmadi (${code}).`);
    else {
      console.log(
        'Serverga ulanib bo‘lmadi. Internet manzilingiz o‘zgargan bo‘lsa, Azure portalida ruxsat bering: tilora serveri -> Networking -> ssh-owner.',
      );
    }
    process.exit(code ?? 1);
  });
}

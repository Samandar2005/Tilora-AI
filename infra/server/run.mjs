// Manages the live server from the owner's computer. TILORA_SERVER in .env names it, and SSH has to be
// open to this computer (the rule ssh-owner in the Azure portal).
//
//   npm run server:status                       how it is doing; changes nothing
//   npm run server:accounts -- list             accounts and Pro, see accounts.sh
//   npm run server:backup                       a fresh copy of the database, brought to .data/nusxalar
//   npm run server:run -- docker ps             any other command, as root
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, renameSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serverAddress } from './send-keys.mjs';

const SCRIPTS = '/opt/tilora/app/infra/server';
const COPIES = fileURLToPath(new URL('../../.data/nusxalar/', import.meta.url));

/** One word for the shell of the server, whatever is in it. */
export const quoted = (word) => `'${word.replaceAll("'", `'\\''`)}'`;

function onServer(command, output = 'inherit') {
  const ssh = spawn(
    'ssh',
    [
      '-i', join(homedir(), '.ssh', 'tilora_azure'),
      '-o', 'StrictHostKeyChecking=accept-new',
      '-o', 'ConnectTimeout=15',
      serverAddress(),
      command,
    ], // prettier-ignore
    { stdio: ['ignore', output, 'inherit'] },
  );
  const ended = new Promise((resolve) => ssh.on('close', (code) => resolve(code ?? 1)));
  return { ssh, ended };
}

const actions = {
  status: () => onServer(`sudo bash ${SCRIPTS}/status.sh`).ended,
  accounts: (words) =>
    onServer(`sudo bash ${SCRIPTS}/accounts.sh ${words.map(quoted).join(' ')}`).ended,
  run: (words) => onServer(`sudo bash -c ${quoted(words.join(' '))}`).ended,

  async backup() {
    mkdirSync(COPIES, { recursive: true });
    const name = `tilora-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.sql.gz`;
    const { ssh, ended } = onServer(
      `sudo bash -c ${quoted(`bash ${SCRIPTS}/backup.sh manual && cat "$(ls -1t /opt/tilora/backups/manual-* | head -1)"`)}`,
      'pipe',
    );
    ssh.stdout.pipe(createWriteStream(`${COPIES}${name}.part`));
    const code = await ended;
    if (code !== 0) return code;
    renameSync(`${COPIES}${name}.part`, `${COPIES}${name}`);
    console.log(`Nusxa: ${COPIES}${name} (${Math.ceil(statSync(COPIES + name).size / 1024)} KB)`);
    console.log("Unda odamlarning ma'lumoti bor: hech kimga yubormang va GitHub'ga qo'ymang.");
    return 0;
  },
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [action, ...words] = process.argv.slice(2);
  const code = await actions[action](words);
  if (code === 255) {
    console.error(
      'Serverga ulanib bo‘lmadi. Internet manzilingiz o‘zgargan bo‘lsa, Azure portalida ruxsat bering: tilora serveri -> Networking -> ssh-owner. Server noldan ochilgan bo‘lsa: ssh-keygen -R <domen>.',
    );
  }
  process.exit(code);
}

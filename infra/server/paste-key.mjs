// Puts a key that was copied on the server:  npm run server:paste
//
// Copy the key, or the whole message it stands in, and run this. The key is tried with its service first
// and is shown nowhere. It is not written into the .env here: a copy on this computer has its own keys.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sendToServer, serverAddress } from './send-keys.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const askTelegram = async (token, method) =>
  (await (await fetch(`https://api.telegram.org/bot${token}/${method}`)).json()).result;

/** What a key looks like, and how to see whether it works. `check` returns whose key it is, or nothing. */
const SERVICES = [
  {
    name: 'TELEGRAM_BOT_TOKEN',
    title: 'Telegram bot tokeni',
    form: /(?<![\w:])\d{6,12}:[\w-]{30,60}(?![\w-])/,
    check: async (token) => {
      const bot = await askTelegram(token, 'getMe');
      return bot && `@${bot.username}`;
    },
  },
  {
    name: 'GROQ_API_KEY',
    title: 'Groq kaliti',
    form: /(?<![\w-])gsk_[A-Za-z0-9]{20,}/,
    check: async (key) => {
      const res = await fetch('https://api.groq.com/openai/v1/models', {
        headers: { Authorization: `Bearer ${key}` },
      });
      return res.ok && 'ishlaydi';
    },
  },
];

/** The keys in a copied text, by the names the server knows them under. */
export const findKeys = (text) =>
  SERVICES.flatMap((service) => {
    const key = service.form.exec(text)?.[0];
    return key ? [{ service, key }] : [];
  });

function copied() {
  return process.platform === 'win32'
    ? execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-Clipboard -Raw'], {
        encoding: 'utf8',
      })
    : execFileSync('pbpaste', { encoding: 'utf8' });
}

/** So that the key is not pasted somewhere by accident. */
function forgetCopied() {
  if (process.platform !== 'win32') return;
  try {
    execFileSync('cmd.exe', ['/c', 'type nul | clip'], { stdio: 'ignore' });
  } catch {
    // The key is on the server already, and that is what counts
  }
}

/** The server tells Telegram its address once it has started with the token. */
async function isBotConnected(token, host) {
  for (let i = 0; i < 30; i += 1) {
    const info = await askTelegram(token, 'getWebhookInfo').catch(() => null);
    if (info?.url?.includes(host)) return true;
    await sleep(1000);
  }
  return false;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = serverAddress();
  const found = findKeys(copied());
  if (found.length === 0) {
    console.log(
      'Nusxalangan matnda Telegram tokeni yoki Groq kaliti topilmadi. Uni belgilab Ctrl+C bosing va buyruqni qayta ishga tushiring.',
    );
    process.exit(1);
  }
  const working = [];
  for (const { service, key } of found) {
    const owner = await service
      .check(key)
      .catch(() => 'hozir tekshirib bo‘lmadi, server o‘zi tekshiradi');
    console.log(`${service.title}: ${owner || 'ishlamadi, yuborilmaydi'}`);
    if (owner) working.push({ service, key });
  }
  if (working.length === 0) process.exit(1);

  console.log('Serverga yuborilmoqda...');
  if (
    !(await sendToServer(
      server,
      working.map(({ service, key }) => `${service.name}=${key}`),
    ))
  ) {
    process.exit(1);
  }
  forgetCopied();
  const token = working.find(({ service }) => service.name === 'TELEGRAM_BOT_TOKEN')?.key;
  if (token && !(await isBotConnected(token, server.split('@').at(-1)))) {
    console.log('Kalit yetib bordi, lekin bot hali ulanmadi. Menga ayting, tekshiraman.');
    process.exit(1);
  }
  console.log(token ? 'Tayyor: bot serverda ishlayapti.' : 'Tayyor.');
}

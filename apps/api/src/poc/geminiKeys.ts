import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';
import {
  AZURE_VOICE_MIME,
  isAzureF0Configured,
  synthesizeWithAzureF0,
} from '../integrations/azureF0.js';
import { openGeminiLive, type LiveVoice } from '../integrations/geminiLive.js';
import { findGeminiKeys, GEMINI_ROLES, withGeminiKeys } from './keyFile.js';

/**
 * Which Gemini keys work, and for what? Asks every model of the project once with each key.
 *
 *   npm run poc:keys                 the keys that are in `.env`
 *   npm run poc:keys -- --paste      keys that were copied: tests them and puts them into `.env`
 *
 * A key is never printed; it is shown by its last four characters.
 */
const ENV_FILE = resolve(fileURLToPath(import.meta.url), '../../../../../.env');
const TIMEOUT_MS = 25_000;
const SENTENCE = 'I think this weather is very good for walking.';

interface Result {
  ok: boolean;
  note: string;
}

const nameOf = (key: string) => `…${key.slice(-4)}`;

/** Says what went wrong, in Uzbek and without the key. */
function explain(err: unknown, key: string): Result {
  const message = (err instanceof Error ? err.message : String(err)).replaceAll(key, '***');
  const status =
    (err as { status?: number }).status ?? Number(/\b(4\d\d|5\d\d)\b/.exec(message)?.[1] ?? 0);
  const isFree = /free_tier/i.test(message);
  if (status === 400 && /api key/i.test(message)) return { ok: false, note: 'kalit noto‘g‘ri' };
  if (status === 401 || status === 403) return { ok: false, note: `ruxsat yo‘q (${status})` };
  if (status === 404) return { ok: false, note: 'bu model kalitga ochiq emas (404)' };
  if (status === 429) {
    return {
      ok: false,
      note: `limit tugagan yoki berilmagan (429${isFree ? ', bepul tarif' : ''})`,
    };
  }
  return { ok: false, note: message.replace(/\s+/g, ' ').slice(0, 110) };
}

const inTime = <T>(work: Promise<T>): Promise<T> =>
  Promise.race([
    work,
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => reject(new Error('javob kelmadi')), TIMEOUT_MS).unref();
    }),
  ]);

/** Calls with one key, and waits for the first sound. */
async function callOnce(key: string): Promise<string> {
  env.APP_ENV = 'development';
  env.GEMINI_API_KEY_DEV = key;
  let voice: LiveVoice | undefined;
  try {
    return await new Promise<string>((resolveCall, reject) => {
      const nothing = () => undefined;
      openGeminiLive(
        { system: 'Say one short sentence.', targetAccent: 'US', speaker: 'woman' },
        {
          onAudio: () => resolveCall('ovoz keldi'),
          onInterrupted: nothing,
          onHeard: nothing,
          onSaid: nothing,
          onTurnEnd: nothing,
          onClosed: (reason) => reject(new Error(reason)),
        },
      ).then((opened) => {
        voice = opened;
        opened.sendText('Say hello.');
      }, reject);
    });
  } finally {
    voice?.close();
  }
}

async function check(key: string, clip: Buffer | null): Promise<Map<string, Result>> {
  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: { apiVersion: 'v1beta', timeout: TIMEOUT_MS, retryOptions: { attempts: 1 } },
  });
  const answer = async (model: string) => {
    if (model.startsWith('gemma')) {
      const { text } = await ai.models.generateContent({ model, contents: 'Reply with: ok' });
      return text;
    }
    const { output_text } = await ai.interactions.create(
      { model, input: 'Reply with: ok', store: false },
      { maxRetries: 0 },
    );
    return output_text;
  };
  const speak = async () => {
    const { output_audio } = await ai.interactions.create(
      {
        model: env.GEMINI_TTS_MODEL,
        store: false,
        input: [{ type: 'user_input', content: [{ type: 'text', text: 'Hello!' }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: 'Kore' }] },
      },
      { maxRetries: 0 },
    );
    return output_audio?.data && 'ovoz keldi';
  };
  const hear = async () => {
    const inlineData = { mimeType: AZURE_VOICE_MIME, data: clip!.toString('base64') };
    const { text } = await ai.models.generateContent({
      model: env.GEMINI_TRANSCRIBE_MODEL,
      contents: [{ role: 'user', parts: [{ text: 'Transcribe verbatim.' }, { inlineData }] }],
    });
    return text?.trim();
  };

  const texts = [
    env.GEMINI_ANALYSIS_MODEL,
    env.GEMINI_FLASH_MODEL,
    env.GEMINI_FLASH_LITE_MODEL,
    env.GEMINI_SPARE_MODEL,
    env.GEMINI_GEMMA_MODEL,
  ];
  const jobs: Array<[string, () => Promise<string | undefined>]> = [
    ...[...new Set(texts)].map((model): [string, () => Promise<string | undefined>] => [
      `matn: ${model}`,
      () => answer(model),
    ]),
    [`ovoz: ${env.GEMINI_TTS_MODEL}`, speak],
    ...(clip ? [[`eshitish: ${env.GEMINI_TRANSCRIBE_MODEL}`, hear] as (typeof jobs)[number]] : []),
    [`jonli suhbat: ${env.GEMINI_LIVE_MODEL}`, () => callOnce(key)],
  ];
  const results = await Promise.all(
    jobs.map(async ([name, job]): Promise<[string, Result]> => {
      try {
        const said = await inTime(job());
        return [
          name,
          said ? { ok: true, note: said.slice(0, 60) } : { ok: false, note: 'bo‘sh javob' },
        ];
      } catch (err) {
        return [name, explain(err, key)];
      }
    }),
  );
  return new Map(results);
}

function copiedText(): string {
  const shell = process.platform === 'win32' ? 'powershell.exe' : 'pbpaste';
  const how = process.platform === 'win32' ? ['-NoProfile', '-Command', 'Get-Clipboard -Raw'] : [];
  return execFileSync(shell, how, { encoding: 'utf8' });
}

const isPasted = process.argv.includes('--paste');
const keys = isPasted
  ? findGeminiKeys(copiedText())
  : GEMINI_ROLES.map((role) => env[`GEMINI_API_KEY_${role}`].trim()).filter(Boolean);

if (keys.length === 0) {
  console.log(
    isPasted
      ? 'Nusxalangan matnda Gemini kaliti topilmadi. Kalitlarni belgilab, Ctrl+C bosing va buyruqni qayta ishga tushiring.'
      : '.env da Gemini kaliti yo‘q.',
  );
  process.exit(0);
}

console.log(`${keys.length} ta kalit topildi, tekshirilmoqda (1-2 daqiqa)...`);
const clip = isAzureF0Configured()
  ? await synthesizeWithAzureF0({ text: SENTENCE, targetAccent: 'US' }).catch(() => null)
  : null;
if (!clip) console.log('Azure ovozi yo‘q, shuning uchun "eshitish" tekshirilmaydi.');

const checked: Array<{ key: string; works: number }> = [];
for (const [i, key] of [...new Set(keys)].entries()) {
  const results = await check(key, clip);
  const works = [...results.values()].filter((result) => result.ok).length;
  checked.push({ key, works });
  console.log(`\n${i + 1}-kalit (${nameOf(key)}): ${works}/${results.size} ishladi`);
  for (const [name, { ok, note }] of results)
    console.log(`  ${ok ? 'HA  ' : 'YO‘Q'} ${name}: ${note}`);
}

if (isPasted) {
  const working = checked
    .filter(({ works }) => works > 0)
    .sort((a, b) => b.works - a.works)
    .map(({ key }) => key);
  if (working.length === 0) console.log('\nBirortasi ishlamadi, .env o‘zgartirilmadi.');
  else {
    const before = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, 'utf8') : '';
    writeFileSync(ENV_FILE, withGeminiKeys(before, working));
    console.log('\n.env ga yozildi:');
    for (const [i, key] of working.slice(0, GEMINI_ROLES.length).entries()) {
      console.log(`  GEMINI_API_KEY_${GEMINI_ROLES[i]}: ${nameOf(key)}`);
    }
  }
}
process.exit(0);

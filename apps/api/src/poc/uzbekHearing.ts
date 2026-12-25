import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { plainWords } from '../domain/mistakes.js';
import { synthesizeLocalizedCoachVoice } from '../integrations/liveVoiceCoach.js';
import { transcribeWithFallback, UZBEK_ORDER } from '../integrations/sttRouter.js';
import { findWords } from '../integrations/talkHelper.js';
import { generateWithFallback } from '../integrations/zeroBudgetRouter.js';

/**
 * Which service understands spoken Uzbek best? Needs the keys in `.env`.
 *
 *   npm run poc:uzbek                    sentences read by an Uzbek voice of the app
 *   npm run poc:uzbek -- C:/my-clips     own recordings: a.wav (or .ogg, .webm, .mp3) next to a.txt
 *
 * A made voice speaks more clearly than people do, so only own recordings tell how good it really
 * is. If the order comes out different, change `UZBEK_ORDER` in `sttRouter.ts`.
 */
const SENTENCES = [
  'Men ertaga kela olmayman, chunki imtihonim bor.',
  'Kecha do‘stlarim bilan toqqa chiqdik.',
  'Bu ishni ikki haftada tugatishga ulguramanmi, bilmayman.',
  'Onam menga har doim ko‘proq kitob o‘qishni maslahat beradi.',
  'Agar vaqtim bo‘lsa, albatta yordam beraman.',
  'Bizning ofisda deadline juda qisqa.',
];
const TYPES: Record<string, string> = {
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.webm': 'audio/webm',
  '.mp3': 'audio/mp3',
};

interface Clip {
  text: string;
  audio: Buffer;
  mimeType: string;
}

/** Share of words that came out wrong, missing or added. */
function wordErrors(expected: string, heard: string): number {
  const words = (text: string) =>
    plainWords(text.replace(/[‘’ʻʼ`']/g, ''))
      .split(' ')
      .filter(Boolean);
  const [a, b] = [words(expected), words(heard)];
  let row = b.map((_, i) => i + 1);
  a.forEach((word, i) => {
    let corner = i;
    let left = i + 1;
    row = row.map((above, j) => {
      const best = Math.min(above + 1, left + 1, corner + (word === b[j] ? 0 : 1));
      corner = above;
      left = best;
      return best;
    });
  });
  return (row.at(-1) ?? a.length) / Math.max(1, a.length);
}

async function clipsToHear(folder: string | undefined): Promise<Clip[]> {
  if (!folder) {
    return Promise.all(
      SENTENCES.map(async (text) => {
        const { buffer, mimeType } = await synthesizeLocalizedCoachVoice({
          text,
          uiLang: 'uz_latn',
          timeoutMs: 20_000,
        });
        return { text, audio: buffer, mimeType };
      }),
    );
  }
  return readdirSync(folder).flatMap((name) => {
    const mimeType = TYPES[extname(name).toLowerCase()];
    if (!mimeType) return [];
    const text = readFileSync(join(folder, name.replace(/\.[^.]+$/, '.txt')), 'utf8').trim();
    return [{ text, audio: readFileSync(join(folder, name)), mimeType }];
  });
}

const clips = await clipsToHear(process.argv[2]).catch((err: unknown) => {
  console.error(`Gaplar tayyorlanmadi: ${err instanceof Error ? err.message : String(err)}`);
  console.error('`.env` ga Gemini kalitini qo‘ying yoki o‘z yozuvlaringiz papkasini bering.');
  process.exit(1);
});
if (clips.length === 0) throw new Error('Papkada ovoz fayli topilmadi (.wav, .ogg, .webm, .mp3).');
console.log(`${clips.length} ta gap, xizmatlar: ${UZBEK_ORDER.join(', ')}\n`);

for (const provider of UZBEK_ORDER) {
  const errors: number[] = [];
  let ms = 0;
  let problem = '';
  for (const clip of clips) {
    try {
      const heard = await transcribeWithFallback({
        audioBuffer: clip.audio,
        mimeType: clip.mimeType,
        language: 'uz',
        order: [provider],
      });
      errors.push(wordErrors(clip.text, heard.transcript));
      ms += heard.latencyMs;
      console.log(`  ${provider}: ${heard.transcript}`);
    } catch (err) {
      const cause = err instanceof Error ? (err.cause ?? err) : err;
      problem = cause instanceof Error ? cause.message : String(cause);
    }
  }
  const wrong = (errors.reduce((sum, it) => sum + it, 0) / Math.max(1, errors.length)) * 100;
  console.log(
    errors.length === 0
      ? `${provider}: ishlamadi (${problem || 'kalit kiritilmagan'})\n`
      : `${provider}: ${errors.length}/${clips.length} gap, so‘zlarning ${wrong.toFixed(0)}% i xato, o‘rtacha ${Math.round(ms / errors.length)} ms\n`,
  );
}

const { phrases, note } = await findWords({
  text: clips[0].text,
  partnerLine: 'So, are you coming tomorrow?',
  context: 'daily_life',
  cefrLevel: 'A2',
  targetAccent: 'US',
  uiLang: 'uz_latn',
  sessionUuid: 'poc',
  generate: generateWithFallback,
});
console.log(`“${clips[0].text}” inglizcha:`);
for (const phrase of phrases) console.log(`  ${phrase.level}: ${phrase.english}`);
if (note) console.log(`  Izoh: ${note}`);

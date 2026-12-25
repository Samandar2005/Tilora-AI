import { parseJsonClean } from '../integrations/jsonExtractor.js';
import { generateWithFallback } from '../integrations/zeroBudgetRouter.js';
import { getTashkentDateKey } from '../services/quotaGuard.js';
import type {
  UserMemoryProfileRecord,
  UserVocabWordRecord,
  VocabExampleSentence,
} from '../store/tiloraStore.js';
import { CEFR_BANDS, normalizeCefrLevel, shiftDateKeyDays } from './cefrProgress.js';
import type { UiLang } from './phonetics.js';

export type VocabReviewGrade = 'hard' | 'good' | 'easy';

export interface Sm2ReviewOutcome {
  grade: VocabReviewGrade;
  easeFactor: number;
  intervalDays: number;
  lastUsedAt: string;
  nextReviewDate: string;
  status: UserVocabWordRecord['status'];
}

/**
 * Computes SuperMemo-2 (SM-2) spacing progression matching Tilora's mobile scheduler,
 * using Tashkent (UTC+5) calendar dates for due scheduling without requiring extra DB columns.
 */
export function computeSm2ReviewUpdate(
  word: Pick<UserVocabWordRecord, 'easeFactor' | 'intervalDays' | 'status' | 'lastUsedAt'>,
  grade: VocabReviewGrade,
  now: Date = new Date(),
): Sm2ReviewOutcome {
  const qualityMap: Record<VocabReviewGrade, number> = {
    hard: 2,
    good: 4,
    easy: 5,
  };
  const q = qualityMap[grade];
  const baseEase =
    typeof word.easeFactor === 'number' && Number.isFinite(word.easeFactor)
      ? Math.max(1.3, Math.min(3.0, word.easeFactor))
      : 2.5;
  const currentInterval =
    typeof word.intervalDays === 'number' && Number.isFinite(word.intervalDays)
      ? Math.max(1, Math.round(word.intervalDays))
      : 1;
  const isFirstReview = !word.lastUsedAt;

  let nextInterval: number;
  if (grade === 'hard') {
    nextInterval = 1;
  } else if (grade === 'good') {
    if (isFirstReview) {
      nextInterval = 2;
    } else if (currentInterval <= 2) {
      nextInterval = 6;
    } else {
      nextInterval = Math.max(1, Math.min(365, Math.round(currentInterval * baseEase)));
    }
  } else {
    if (isFirstReview) {
      nextInterval = 4;
    } else if (currentInterval <= 2) {
      nextInterval = 9;
    } else {
      nextInterval = Math.max(1, Math.min(365, Math.round(currentInterval * baseEase * 1.3)));
    }
  }

  const delta = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
  const nextEase = Math.round(Math.max(1.3, Math.min(3.0, baseEase + delta)) * 100) / 100;

  let nextStatus: UserVocabWordRecord['status'];
  if (grade === 'hard') {
    nextStatus = 'learning';
  } else if (nextInterval >= 14 || (word.status === 'mastered' && grade === 'easy')) {
    nextStatus = 'mastered';
  } else {
    nextStatus = 'learning';
  }

  const todayKey = getTashkentDateKey(now);
  const nextReviewDate = shiftDateKeyDays(todayKey, nextInterval);

  return {
    grade,
    easeFactor: nextEase,
    intervalDays: nextInterval,
    lastUsedAt: now.toISOString(),
    nextReviewDate,
    status: nextStatus,
  };
}

/**
 * When a review was done: now, or earlier when it happened without a connection and is sent later.
 * `null` means that it is counted already: it was sent twice, or the card was reviewed after it.
 */
export function reviewMoment(
  at: string | undefined,
  lastUsedAt: string | null,
  now: Date = new Date(),
): Date | null {
  if (!at) return now;
  const done = Math.min(Date.parse(at), now.getTime());
  return lastUsedAt && done <= Date.parse(lastUsedAt) ? null : new Date(done);
}

export function getVocabNextReviewDateKey(
  word: Pick<UserVocabWordRecord, 'intervalDays' | 'lastUsedAt'>,
  todayKey: string = getTashkentDateKey(),
): string {
  if (!word.lastUsedAt) return todayKey;
  const parsed = new Date(word.lastUsedAt);
  if (Number.isNaN(parsed.getTime())) return todayKey;
  const lastDateKey = getTashkentDateKey(parsed);
  const interval = Math.max(1, Math.round(word.intervalDays || 1));
  return shiftDateKeyDays(lastDateKey, interval);
}

export function isVocabWordDueToday(
  word: Pick<UserVocabWordRecord, 'status' | 'intervalDays' | 'lastUsedAt'>,
  todayKey: string = getTashkentDateKey(),
): boolean {
  if (!word.lastUsedAt) {
    return word.status !== 'mastered';
  }
  return getVocabNextReviewDateKey(word, todayKey) <= todayKey;
}

export interface GeneratedVocabCandidate {
  word: string;
  ipa: string;
  partOfSpeech: string;
  cefrLevel: string;
  topic: string;
  meaningLocalized: string;
}

interface CuratedVocabSeed {
  word: string;
  ipa: string;
  partOfSpeech: string;
  cefrLevel: 'A2' | 'B1' | 'B2' | 'C1';
  topic: string;
  meaning: Record<UiLang, string>;
}

const UI_LANG_LABELS: Record<UiLang, string> = {
  uz_latn: 'Northern Uzbek (Latin script)',
  uz_cyrl: 'Uzbek (Cyrillic script)',
  ru: 'Russian',
  en: 'simple English',
};

const CURATED_VOCAB_BANK: readonly CuratedVocabSeed[] = [
  // Daily Life & Conversation (A2-B2)
  { word: 'routine', ipa: '/ruːˈtiːn/', partOfSpeech: 'noun', cefrLevel: 'A2', topic: 'daily_life', meaning: { uz_latn: 'kundalik tartib, odatiy reja', uz_cyrl: 'кундалик тартиб, одатий режа', ru: 'распорядок дня, рутина', en: 'usual daily schedule or habit' } },
  { word: 'prefer', ipa: '/prɪˈfɜːr/', partOfSpeech: 'verb', cefrLevel: 'A2', topic: 'daily_life', meaning: { uz_latn: 'afzal ko‘rmoq', uz_cyrl: 'афзал кўрмоқ', ru: 'предпочитать', en: 'like one thing better than another' } },
  { word: 'convenient', ipa: '/kənˈviːniənt/', partOfSpeech: 'adjective', cefrLevel: 'B1', topic: 'daily_life', meaning: { uz_latn: 'qulay, mos keladigan', uz_cyrl: 'қулай, мос келадиган', ru: 'удобный', en: 'easy to use or fitting well' } },
  { word: 'schedule', ipa: '/ˈskedʒuːl/', partOfSpeech: 'noun', cefrLevel: 'B1', topic: 'daily_life', meaning: { uz_latn: 'jadval, vaqt rejasi', uz_cyrl: 'жадвал, вақт режаси', ru: 'расписание, график', en: 'plan of times for tasks' } },
  { word: 'mention', ipa: '/ˈmenʃən/', partOfSpeech: 'verb', cefrLevel: 'B1', topic: 'daily_life', meaning: { uz_latn: 'eslatib o‘tmoq, tilga olmoq', uz_cyrl: 'эслатиб ўтмоқ, тилга олмоқ', ru: 'упоминать', en: 'refer to briefly' } },
  { word: 'hesitate', ipa: '/ˈhezɪteɪt/', partOfSpeech: 'verb', cefrLevel: 'B2', topic: 'daily_life', meaning: { uz_latn: 'ikkilanmoq, tortinmoq', uz_cyrl: 'иккиланмоқ, тортинмоқ', ru: 'колебаться, сомневаться', en: 'pause in uncertainty before acting' } },
  { word: 'spontaneous', ipa: '/spɒnˈteɪniəs/', partOfSpeech: 'adjective', cefrLevel: 'C1', topic: 'daily_life', meaning: { uz_latn: 'kutilmaganda, tabiiy ravishda', uz_cyrl: 'кутилмаганда, табиий равишда', ru: 'спонтанный, естественный', en: 'happening naturally without pre-planning' } },
  { word: 'consistent', ipa: '/kənˈsɪstənt/', partOfSpeech: 'adjective', cefrLevel: 'B2', topic: 'daily_life', meaning: { uz_latn: 'izchil, barqaror', uz_cyrl: 'изчил, барқарор', ru: 'последовательный, стабильный', en: 'steady and reliable over time' } },

  // IT & Tech / Work (B1-C1)
  { word: 'scalable', ipa: '/ˈskeɪləbəl/', partOfSpeech: 'adjective', cefrLevel: 'B2', topic: 'IT', meaning: { uz_latn: 'kengayishga moslashuvchan', uz_cyrl: 'кенгайишга мослашувчан', ru: 'масштабируемый', en: 'able to handle growing workload smoothly' } },
  { word: 'deploy', ipa: '/dɪˈplɔɪ/', partOfSpeech: 'verb', cefrLevel: 'B2', topic: 'IT', meaning: { uz_latn: 'ishga tushirmoq (serverga)', uz_cyrl: 'ишга туширмоқ (серверга)', ru: 'развернуть, выкатить в прод', en: 'release software into live environment' } },
  { word: 'maintain', ipa: '/meɪnˈteɪn/', partOfSpeech: 'verb', cefrLevel: 'B1', topic: 'IT', meaning: { uz_latn: 'qo‘llab-quvvatlamoq, saqlab turmoq', uz_cyrl: 'қўллаб-қувватламоқ, сақлаб турмоқ', ru: 'поддерживать', en: 'keep working cleanly in good condition' } },
  { word: 'collaborate', ipa: '/kəˈlæbəreɪt/', partOfSpeech: 'verb', cefrLevel: 'B2', topic: 'IT', meaning: { uz_latn: 'hamkorlikda ishlamoq', uz_cyrl: 'ҳамкорликда ишламоқ', ru: 'сотрудничать', en: 'work jointly on a shared goal' } },
  { word: 'efficient', ipa: '/ɪˈfɪʃənt/', partOfSpeech: 'adjective', cefrLevel: 'B1', topic: 'IT', meaning: { uz_latn: 'samarali, tejamkor', uz_cyrl: 'самарали, тежамкор', ru: 'эффективный', en: 'achieving maximum productivity cleanly' } },
  { word: 'clarify', ipa: '/ˈklærəfaɪ/', partOfSpeech: 'verb', cefrLevel: 'B2', topic: 'IT', meaning: { uz_latn: 'oydinlik kiritmoq', uz_cyrl: 'ойдинлик киритмоқ', ru: 'уточнить, прояснить', en: 'make a statement easier to understand' } },
  { word: 'delegate', ipa: '/ˈdelɪɡeɪt/', partOfSpeech: 'verb', cefrLevel: 'B2', topic: 'IT', meaning: { uz_latn: 'vazifani topshirmoq, taqsimlamoq', uz_cyrl: 'вазифани топширмоқ, тақсимламоқ', ru: 'делегировать задачу', en: 'entrust a task to another person' } },
  { word: 'streamline', ipa: '/ˈstriːmlaɪn/', partOfSpeech: 'verb', cefrLevel: 'C1', topic: 'IT', meaning: { uz_latn: 'jarayonni soddalashtirmoq', uz_cyrl: 'жараённи соддалаштирмоқ', ru: 'оптимизировать процесс', en: 'make a workflow simpler and faster' } },
  { word: 'robust', ipa: '/roʊˈbʌst/', partOfSpeech: 'adjective', cefrLevel: 'C1', topic: 'IT', meaning: { uz_latn: 'mustahkam, barqaror', uz_cyrl: 'мустаҳкам, барқарор', ru: 'надёжный, устойчивый', en: 'strong and resilient under failure' } },
  { word: 'prioritize', ipa: '/praɪˈɒrətaɪz/', partOfSpeech: 'verb', cefrLevel: 'B2', topic: 'IT', meaning: { uz_latn: 'muhimlik tartibiga qo‘ymoq', uz_cyrl: 'муҳимлик тартибига қўймоқ', ru: 'расставлять приоритеты', en: 'treat the most important tasks first' } },

  // IELTS & DTM Academic / Speaking (B1-C1)
  { word: 'crucial', ipa: '/ˈkruːʃəl/', partOfSpeech: 'adjective', cefrLevel: 'B2', topic: 'IELTS', meaning: { uz_latn: 'hal qiluvchi, o‘ta muhim', uz_cyrl: 'ҳал қилувчи, ўта муҳим', ru: 'решающий, критически важный', en: 'of decisive or extreme importance' } },
  { word: 'beneficial', ipa: '/ˌbenɪˈfɪʃəl/', partOfSpeech: 'adjective', cefrLevel: 'B2', topic: 'IELTS', meaning: { uz_latn: 'foydali, manfaatli', uz_cyrl: 'фойдали, манфаатли', ru: 'полезный, выгодный', en: 'producing favorable results' } },
  { word: 'persuade', ipa: '/pərˈsweɪd/', partOfSpeech: 'verb', cefrLevel: 'B1', topic: 'IELTS', meaning: { uz_latn: 'ishontirmoq, ko‘ndirmoq', uz_cyrl: 'ишонтирмоқ, кўндирмоқ', ru: 'убеждать', en: 'cause someone to agree through reasoning' } },
  { word: 'approach', ipa: '/əˈproʊtʃ/', partOfSpeech: 'noun', cefrLevel: 'B1', topic: 'IELTS', meaning: { uz_latn: 'yondashuv, usul', uz_cyrl: 'ёндашув, усул', ru: 'подход, метод', en: 'way of dealing with a situation' } },
  { word: 'significant', ipa: '/sɪɡˈnɪfɪkənt/', partOfSpeech: 'adjective', cefrLevel: 'B2', topic: 'IELTS', meaning: { uz_latn: 'sezilarli, ahamiyatli', uz_cyrl: 'сезиларли, аҳамиятли', ru: 'значительный', en: 'sufficiently great or worthy of attention' } },
  { word: 'adapt', ipa: '/əˈdæpt/', partOfSpeech: 'verb', cefrLevel: 'B1', topic: 'IELTS', meaning: { uz_latn: 'moslashmoq', uz_cyrl: 'мослашмоқ', ru: 'адаптироваться', en: 'adjust easily to new conditions' } },
  { word: 'elaborate', ipa: '/ɪˈlæbəreɪt/', partOfSpeech: 'verb', cefrLevel: 'C1', topic: 'IELTS', meaning: { uz_latn: 'batafsil tushuntirmoq', uz_cyrl: 'батафсил тушунтирмоқ', ru: 'подробно раскрыть мысль', en: 'develop or present in richer detail' } },
  { word: 'resilient', ipa: '/rɪˈzɪliənt/', partOfSpeech: 'adjective', cefrLevel: 'C1', topic: 'IELTS', meaning: { uz_latn: 'bardoshli, tez tiklanuvchi', uz_cyrl: 'бардошли, тез тикланувчи', ru: 'стойкий, жизнестойкий', en: 'able to recover quickly from difficulties' } },
  { word: 'impact', ipa: '/ˈɪmpækt/', partOfSpeech: 'noun', cefrLevel: 'B1', topic: 'IELTS', meaning: { uz_latn: 'ta’sir, natija', uz_cyrl: 'таъсир, натижа', ru: 'влияние, воздействие', en: 'marked effect or influence' } },
  { word: 'perspective', ipa: '/pərˈspektɪv/', partOfSpeech: 'noun', cefrLevel: 'B2', topic: 'IELTS', meaning: { uz_latn: 'nuqtai nazar, qarash', uz_cyrl: 'нуқтаи назар, қараш', ru: 'точка зрения', en: 'particular way of viewing something' } },

  // US Dispatch & Travel/Visa
  { word: 'confirm', ipa: '/kənˈfɜːrm/', partOfSpeech: 'verb', cefrLevel: 'A2', topic: 'DISPATCH', meaning: { uz_latn: 'tasdiqlamoq', uz_cyrl: 'тасдиқламоқ', ru: 'подтвердить', en: 'establish certainty or agreement' } },
  { word: 'detention', ipa: '/dɪˈtenʃən/', partOfSpeech: 'noun', cefrLevel: 'B2', topic: 'DISPATCH', meaning: { uz_latn: 'yuk kutib qolish vaqti', uz_cyrl: 'юк кутиб қолиш вақти', ru: 'простой (компенсация ожидания)', en: 'waiting delay at shipper or receiver' } },
  { word: 'negotiate', ipa: '/nɪˈɡoʊʃieɪt/', partOfSpeech: 'verb', cefrLevel: 'B2', topic: 'DISPATCH', meaning: { uz_latn: 'muzokara qilib kelishmoq', uz_cyrl: 'музокара қилиб келишмоқ', ru: 'договариваться, торговаться', en: 'discuss terms to reach agreement' } },
  { word: 'itinerary', ipa: '/aɪˈtɪnəreri/', partOfSpeech: 'noun', cefrLevel: 'B2', topic: 'VISA', meaning: { uz_latn: 'sayohat yo‘nalish rejasi', uz_cyrl: 'саёҳат йўналиш режаси', ru: 'маршрут поездки', en: 'planned route or journey schedule' } },
  { word: 'purpose', ipa: '/ˈpɜːrpəs/', partOfSpeech: 'noun', cefrLevel: 'A2', topic: 'VISA', meaning: { uz_latn: 'maqsad, sabab', uz_cyrl: 'мақсад, сабаб', ru: 'цель', en: 'reason for which something is done' } },
  { word: 'accommodate', ipa: '/əˈkɒmədeɪt/', partOfSpeech: 'verb', cefrLevel: 'C1', topic: 'VISA', meaning: { uz_latn: 'joylashtirmoq, sharoit qilmoq', uz_cyrl: 'жойлаштирмоқ, шароит қилмоқ', ru: 'разместить, пойти навстречу', en: 'provide lodging or adjust to fit needs' } },
  { word: 'confident', ipa: '/ˈkɒnfɪdənt/', partOfSpeech: 'adjective', cefrLevel: 'B1', topic: 'VISA', meaning: { uz_latn: 'o‘ziga ishongan', uz_cyrl: 'ўзига ишонган', ru: 'уверенный', en: 'feeling sure of one’s ability' } },
];

function cefrDistance(a: string, b: string): number {
  const ia = CEFR_BANDS.findIndex((x) => x.level === normalizeCefrLevel(a));
  const ib = CEFR_BANDS.findIndex((x) => x.level === normalizeCefrLevel(b));
  return Math.abs(ia - ib);
}

/**
 * Generates up to `count` (default 10) personalized daily English vocabulary words
 * aligned with the learner's CEFR level, learning goal / custom topic, and memory profile.
 */
export async function generateDailyVocabularyBatch(params: {
  cefrLevel: string;
  learningGoal: string;
  customTopic?: string;
  uiLang: UiLang;
  existingWords: string[];
  memoryProfile?: UserMemoryProfileRecord | null;
  count?: number;
  generateFn?: typeof generateWithFallback;
}): Promise<GeneratedVocabCandidate[]> {
  const count = Math.max(1, Math.min(15, params.count ?? 10));
  const excluded = new Set(params.existingWords.map((w) => w.trim().toLowerCase()));
  const topicLabel = params.customTopic?.trim() || params.learningGoal || 'IELTS';
  const genFn = params.generateFn ?? generateWithFallback;

  const memoryHint = params.memoryProfile?.personaSummary
    ? `Learner context: ${params.memoryProfile.personaSummary}. Interests: ${params.memoryProfile.recurringInterests.join(', ')}. Weaknesses: ${params.memoryProfile.weaknesses.join(', ')}.`
    : '';

  const prompt = `Select ${count} practical English vocabulary words for a learner at CEFR ${params.cefrLevel} targeting "${topicLabel}".
${memoryHint}
Exclude these already-known words: ${Array.from(excluded).slice(-40).join(', ') || 'none'}.
Return ONLY valid JSON:
{
  "words": [
    {
      "word": "single lowercase English word",
      "ipa": "/.../",
      "partOfSpeech": "verb|noun|adjective|adverb",
      "cefrLevel": "B1|B2|C1",
      "topic": "${topicLabel}",
      "meaningLocalized": "concise meaning in ${UI_LANG_LABELS[params.uiLang]}"
    }
  ]
}`;

  const collected: GeneratedVocabCandidate[] = [];
  const seen = new Set<string>(excluded);

  try {
    const res = await genFn(prompt, 'batch_vocab_uz', {
      jsonMode: true,
      timeoutMs: 12_000,
      preferTier: 'free_only',
      allowUntrustedRelays: !params.memoryProfile,
    });
    const parsed = parseJsonClean(res.data) as { words?: Array<Partial<GeneratedVocabCandidate>> };
    for (const item of parsed.words ?? []) {
      const cleanWord = (item.word ?? '')
        .toLowerCase()
        .replace(/[^a-z' -]/g, '')
        .replace(/ +/g, ' ') // keep the space of phrases such as "figure out"
        .trim();
      if (!cleanWord || cleanWord.length < 3 || seen.has(cleanWord)) continue;
      seen.add(cleanWord);
      collected.push({
        word: cleanWord,
        ipa: (item.ipa ?? '').trim(),
        partOfSpeech: (item.partOfSpeech ?? 'noun').trim(),
        cefrLevel: normalizeCefrLevel(item.cefrLevel ?? params.cefrLevel),
        topic: (item.topic ?? topicLabel).trim(),
        meaningLocalized: (item.meaningLocalized ?? cleanWord).trim(),
      });
      if (collected.length >= count) break;
    }
  } catch {
    // Fall back transparently to curated CEFR + domain bank below
  }

  if (collected.length < count) {
    const sortedFallback = [...CURATED_VOCAB_BANK].sort((a, b) => {
      const aMatch = a.topic.toLowerCase() === topicLabel.toLowerCase() ? 0 : 1;
      const bMatch = b.topic.toLowerCase() === topicLabel.toLowerCase() ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return cefrDistance(a.cefrLevel, params.cefrLevel) - cefrDistance(b.cefrLevel, params.cefrLevel);
    });

    for (const seed of sortedFallback) {
      if (collected.length >= count) break;
      if (seen.has(seed.word)) continue;
      seen.add(seed.word);
      collected.push({
        word: seed.word,
        ipa: seed.ipa,
        partOfSpeech: seed.partOfSpeech,
        cefrLevel: seed.cefrLevel,
        topic: seed.topic,
        meaningLocalized: seed.meaning[params.uiLang],
      });
    }
  }

  return collected.slice(0, count);
}

function buildDeterministicTenSentences(
  word: string,
  meaningLocalized: string,
  topic: string,
  uiLang: UiLang,
): VocabExampleSentence[] {
  const cap = word.charAt(0).toUpperCase() + word.slice(1);
  const trPrefix: Record<UiLang, string> = {
    uz_latn: `"${word}" (${meaningLocalized})`,
    uz_cyrl: `"${word}" (${meaningLocalized})`,
    ru: `"${word}" (${meaningLocalized})`,
    en: `"${word}" — ${meaningLocalized}`,
  };
  const label = trPrefix[uiLang];

  const templates: Array<{ en: string; uz_latn: string; uz_cyrl: string; ru: string; enTr: string }> = [
    {
      en: `In ${topic} discussions, people often mention "${word}" clearly.`,
      uz_latn: `${topic} suhbatlarida odamlar ko‘pincha ${label} so‘zini aniq ishlatishadi.`,
      uz_cyrl: `${topic} суҳбатларида одамлар кўпинча ${label} сўзини аниқ ишлатишади.`,
      ru: `В обсуждениях темы ${topic} часто используют ${label}.`,
      enTr: `Common use of ${label} in ${topic} discussions.`,
    },
    {
      en: `I want to use "${word}" more naturally when I speak English today.`,
      uz_latn: `Bugun inglizcha gapirganda ${label} so‘zini tabiiyroq qo‘llamoqchiman.`,
      uz_cyrl: `Бугун инглизча гапирганда ${label} сўзини табиийроқ қўлламоқчиман.`,
      ru: `Сегодня я хочу естественнее использовать слово ${label} в речи.`,
      enTr: `Personal goal to practice ${label}.`,
    },
    {
      en: `Could you explain what "${word}" means in a real-life conversation?`,
      uz_latn: `Real suhbatda ${label} nimani anglatishini tushuntirib bera olasizmi?`,
      uz_cyrl: `Реал суҳбатда ${label} нимани англатишини тушунтириб бера оласизми?`,
      ru: `Не могли бы вы объяснить значение ${label} в реальном разговоре?`,
      enTr: `Question asking about ${label}.`,
    },
    {
      en: `Yesterday during practice, we talked about "${word}" and how it sounds.`,
      uz_latn: `Kecha mashq paytida ${label} va uning talaffuzi haqida gaplashdik.`,
      uz_cyrl: `Кеча машқ пайтида ${label} ва унинг талаффузи ҳақида гаплашдик.`,
      ru: `Вчера на практике мы разобрали ${label} и его звучание.`,
      enTr: `Past conversation referencing ${label}.`,
    },
    {
      en: `Knowing the word "${word}" helps you express stronger B2 ideas.`,
      uz_latn: `${cap} (${meaningLocalized}) so‘zini bilish B2 darajadagi fikrlarni kuchliroq yetkazishga yordam beradi.`,
      uz_cyrl: `${cap} (${meaningLocalized}) сўзини билиш B2 даражадаги фикрларни кучлироқ етказишга ёрдам беради.`,
      ru: `Знание слова ${label} помогает выражать мысли на уровне B2.`,
      enTr: `Advantage of learning ${label}.`,
    },
    {
      en: `In my daily routine, thinking about "${word}" makes my vocabulary sharper.`,
      uz_latn: `Kundalik mashqlarimda ${label} so‘zini eslash lug‘at boyligimni oshiradi.`,
      uz_cyrl: `Кундалик машқларимда ${label} сўзини эслаш луғат бойлигимни оширади.`,
      ru: `Ежедневное повторение ${label} укрепляет словарный запас.`,
      enTr: `Daily habit practicing ${label}.`,
    },
    {
      en: `Have you heard native speakers use "${word}" in meetings or podcasts?`,
      uz_latn: `Native spikerlar yig‘ilish yoki podkastlarda ${label} so‘zini ishlatganini eshitganmisiz?`,
      uz_cyrl: `Native спикерлар йиғилиш ёки подкастларда ${label} сўзини ишлатганини эшитганмисиз?`,
      ru: `Вы слышали, как носители используют ${label} на встречах и в подкастах?`,
      enTr: `Listening awareness question for ${label}.`,
    },
    {
      en: `Next time I talk with an AI partner, I will include "${word}" in my answer.`,
      uz_latn: `Keyingi gal AI suhbatdosh bilan gaplashganda javobimda ${label} so‘zini albatta ishlataman.`,
      uz_cyrl: `Кейинги гал AI суҳбатдош билан гаплашганда жавобимда ${label} сўзини албатта ишлатаман.`,
      ru: `В следующий раз в диалоге с AI я обязательно вставлю ${label} в ответ.`,
      enTr: `Commitment to reuse ${label} in chat.`,
    },
    {
      en: `Comparing examples with "${word}" shows how flexible English phrasing is.`,
      uz_latn: `${cap} bilan tuzilgan misollarni solishtirish inglizcha iboralarning moslashuvchanligini ko‘rsatadi.`,
      uz_cyrl: `${cap} билан тузилган мисолларни солиштириш инглизча ибораларнинг мослашувчанлигини кўрсатади.`,
      ru: `Сравнение примеров со словом ${label} показывает гибкость английского.`,
      enTr: `Comparing phrasing examples with ${label}.`,
    },
    {
      en: `By practicing ten sentences for "${word}", you lock it into active memory.`,
      uz_latn: `${cap} uchun 10 ta gap mashq qilib, bu so‘zni faol xotirangizga muhrlab qo‘yasiz.`,
      uz_cyrl: `${cap} учун 10 та гап машқ қилиб, бу сўзни фаол хотирангизга муҳрлаб қўясиз.`,
      ru: `Практикуя десять предложений со словом ${label}, вы закрепляете его в активной речи.`,
      enTr: `Locking ${label} into active speaking memory.`,
    },
  ];

  return templates.map((tpl) => ({
    english: tpl.en.replace(`"${word}"`, word),
    localized:
      uiLang === 'uz_cyrl'
        ? tpl.uz_cyrl
        : uiLang === 'ru'
          ? tpl.ru
          : uiLang === 'en'
            ? tpl.enTr
            : tpl.uz_latn,
  }));
}

/**
 * Generates 10 tailored example & practice sentences for a newly learned vocabulary word
 * matched to the learner's CEFR level, goal, and memory profile.
 */
export async function generateTenSentencesForWord(params: {
  word: string;
  partOfSpeech: string;
  meaningLocalized: string;
  cefrLevel: string;
  learningGoal: string;
  uiLang: UiLang;
  memoryProfile?: UserMemoryProfileRecord | null;
  generateFn?: typeof generateWithFallback;
}): Promise<VocabExampleSentence[]> {
  const genFn = params.generateFn ?? generateWithFallback;
  const interests =
    params.memoryProfile?.recurringInterests.slice(0, 3).join(', ') || params.learningGoal;

  const prompt = `Write EXACTLY 10 distinct, natural, spoken-friendly English sentences using the word "${params.word}" (${params.partOfSpeech}: "${params.meaningLocalized}").
Learner CEFR level: ${params.cefrLevel}. Goal/Interests: ${params.learningGoal}, ${interests}.
Vary sentence styles: everyday conversation, work/study scenario, polite question, past experience, future plan, opinion, comparison.
Keep each sentence 7-15 words so learners can speak them aloud comfortably.
Provide clear translation in ${UI_LANG_LABELS[params.uiLang]} for each sentence.
Return ONLY valid JSON:
{
  "sentences": [
    {"english": "...", "localized": "..."}
  ]
}`;

  const collected: VocabExampleSentence[] = [];
  const seen = new Set<string>();

  try {
    const res = await genFn(prompt, 'batch_vocab_uz', {
      jsonMode: true,
      timeoutMs: 12_000,
      preferTier: 'free_only',
      allowUntrustedRelays: !params.memoryProfile,
    });
    const parsed = parseJsonClean(res.data) as {
      sentences?: Array<{ english?: string; localized?: string }>;
    };
    for (const s of parsed.sentences ?? []) {
      const english = (s.english ?? '').trim();
      const localized = (s.localized ?? '').trim();
      if (!english || english.length < 8) continue;
      const norm = english.toLowerCase();
      if (seen.has(norm)) continue;
      seen.add(norm);
      collected.push({ english, localized: localized || params.meaningLocalized });
      if (collected.length >= 10) break;
    }
  } catch {
    // Fallback below guarantees 10 sentences cleanly
  }

  if (collected.length < 10) {
    const fallback = buildDeterministicTenSentences(
      params.word,
      params.meaningLocalized,
      params.learningGoal,
      params.uiLang,
    );
    for (const item of fallback) {
      if (collected.length >= 10) break;
      if (seen.has(item.english.toLowerCase())) continue;
      seen.add(item.english.toLowerCase());
      collected.push(item);
    }
  }

  return collected.slice(0, 10);
}

/**
 * Picks up to 5 active learned words to inject into AI conversation prompts so the
 * partner encourages natural repetition of newly studied vocabulary.
 */
export function selectActiveTargetVocabForChat(
  words: UserVocabWordRecord[],
  maxCount = 5,
  todayKey: string = getTashkentDateKey(),
): UserVocabWordRecord[] {
  return [...words]
    .filter((w) => w.status !== 'mastered' || w.usageCountInChat < w.targetUseCount)
    .sort((a, b) => {
      const aDue = isVocabWordDueToday(a, todayKey) ? 1 : 0;
      const bDue = isVocabWordDueToday(b, todayKey) ? 1 : 0;
      if (aDue !== bDue) return bDue - aDue;
      if (a.usageCountInChat !== b.usageCountInChat) {
        return a.usageCountInChat - b.usageCountInChat;
      }
      return b.assignedDate.localeCompare(a.assignedDate);
    })
    .slice(0, maxCount);
}

/**
 * Detects which learned vocabulary words a user naturally produced in speech or text.
 */
export function detectLearnedWordsUsedInText(
  text: string,
  vocabWords: UserVocabWordRecord[],
): UserVocabWordRecord[] {
  const cleaned = text.trim();
  if (!cleaned || vocabWords.length === 0) return [];

  const matched: UserVocabWordRecord[] = [];
  for (const vw of vocabWords) {
    const escaped = vw.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stem = escaped.endsWith('e') ? `${escaped.slice(0, -1)}e?` : escaped;
    const re = new RegExp(`\\b${stem}(?:s|es|ed|ing|d|ly|tion|ment|able)?\\b`, 'i');
    if (re.test(cleaned)) {
      matched.push(vw);
    }
  }
  return matched;
}

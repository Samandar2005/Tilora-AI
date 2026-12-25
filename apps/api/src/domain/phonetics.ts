export type UiLang = 'uz_latn' | 'uz_cyrl' | 'ru' | 'en';
export type AccentTarget = 'US' | 'UK';

export interface UzbekPhoneticRule {
  id: number;
  code: string;
  ipa: string;
  title: Record<UiLang, string>;
  examples: string[];
  /** For prompts; learners see `commonMistake`. */
  commonMistakeUz: string;
  commonMistake: Record<UiLang, string>;
  tip: Record<UiLang, string>;
}

/**
 * Top-12 Uzbek L1 English pronunciation interference rules (Section 2.2).
 */
export const UZBEK_L1_RULES: readonly UzbekPhoneticRule[] = [
  {
    id: 1,
    code: 'voiceless_th',
    ipa: '/θ/',
    title: {
      uz_latn: '/θ/ (jarangsiz th)',
      uz_cyrl: '/θ/ (жарангсиз th)',
      ru: '/θ/ (глухой th)',
      en: '/θ/ (voiceless th)',
    },
    examples: ['think', 'three', 'month'],
    commonMistakeUz: '«s» yoki «t» (sink, tri)',
    commonMistake: {
      uz_latn: '«s» yoki «t» (sink, tri)',
      uz_cyrl: '«с» ёки «т» (синк, три)',
      ru: '«с» или «т» (sink, tri)',
      en: '“s” or “t” (sink, tree)',
    },
    tip: {
      uz_latn: 'Til uchini old tishlar orasiga yengil qo‘yib, tishlamasdan yumshoq havo chiqaring.',
      uz_cyrl: 'Тил учини олд тишлар орасига енгил қўйиб, тишламасдан юмшоқ ҳаво чиқаринг.',
      ru: 'Слегка поместите кончик языка между передними зубами и мягко выдохните воздух без звука «с» или «т».',
      en: 'Place the tip of your tongue gently between your front teeth and blow soft air without biting.',
    },
  },
  {
    id: 2,
    code: 'voiced_th',
    ipa: '/ð/',
    title: {
      uz_latn: '/ð/ (jarangli th)',
      uz_cyrl: '/ð/ (жарангли th)',
      ru: '/ð/ (звонкий th)',
      en: '/ð/ (voiced th)',
    },
    examples: ['this', 'weather', 'mother'],
    commonMistakeUz: '«z» yoki «d» (zis, mazer)',
    commonMistake: {
      uz_latn: '«z» yoki «d» (zis, mazer)',
      uz_cyrl: '«з» ёки «д» (зис, мазер)',
      ru: '«з» или «д» (zis, mazer)',
      en: '“z” or “d” (zis, mazer)',
    },
    tip: {
      uz_latn: 'Til uchi tishlar orasida, lekin bu safar ovoz paychalari titrashi (jarang) shart.',
      uz_cyrl: 'Тил учи тишлар орасида, лекин бу сафар овоз пайчалари титраши (жаранг) шарт.',
      ru: 'Кончик языка между зубами, как для /θ/, но включите голос — голосовые связки должны вибрировать.',
      en: 'Keep your tongue tip between your teeth like /θ/, but vibrate your vocal cords.',
    },
  },
  {
    id: 3,
    code: 'w_vs_v',
    ipa: '/w/ vs /v/',
    title: {
      uz_latn: '/w/ va /v/ farqi',
      uz_cyrl: '/w/ ва /v/ фарқи',
      ru: 'Различие /w/ и /v/',
      en: '/w/ vs /v/ distinction',
    },
    examples: ['water', 'work', 'very', 'driver'],
    commonMistakeUz: 'Ikkalasini «v» deyish (vork)',
    commonMistake: {
      uz_latn: 'Ikkalasini «v» deyish (vork)',
      uz_cyrl: 'Иккаласини «в» дейиш (ворк)',
      ru: 'Оба звука как «в» (vork)',
      en: '“v” for both (vork)',
    },
    tip: {
      uz_latn: '/w/ da lablar «u» degandek doira bo‘ladi; /v/ da yuqori tish pastki labga tegadi.',
      uz_cyrl: '/w/ да лаблар «у» дегандек доира бўлади; /v/ да юқори тиш пастки лабга тегади.',
      ru: 'Для /w/ округлите губы, как для «у»; для /v/ верхние зубы касаются нижней губы.',
      en: 'Round your lips like “oo” for /w/; touch your upper teeth to your lower lip for /v/.',
    },
  },
  {
    id: 4,
    code: 'h_vs_x',
    ipa: '/h/',
    title: {
      uz_latn: '/h/ va o‘zbekcha /x/',
      uz_cyrl: '/h/ ва ўзбекча /х/',
      ru: 'Мягкий /h/ вместо жёсткого «х»',
      en: 'Soft /h/ vs harsh /x/',
    },
    examples: ['house', 'help', 'hello', 'hotel'],
    commonMistakeUz: 'Qattiq bo‘g‘iz «x» (xaus, xelp)',
    commonMistake: {
      uz_latn: 'Qattiq bo‘g‘iz «x» (xaus, xelp)',
      uz_cyrl: 'Қаттиқ бўғиз «х» (хаус, хелп)',
      ru: 'Жёсткое «х» (хаус, хелп)',
      en: 'A harsh sound from the throat (khaus, khelp)',
    },
    tip: {
      uz_latn: 'Inglizcha /h/ tomoqni qirmaydi — ko‘zoynakni bug‘lagandek yengil nafas chiqarishdir.',
      uz_cyrl: 'Инглизча /h/ томоқни қирмайди — кўзойнакни буғлагандек енгил нафас чиқаришдир.',
      ru: 'Английский /h/ не скребёт горло — это лёгкий выдох, как будто греете очки.',
      en: 'Do not scrape your throat; breathe out softly as if fogging up glasses.',
    },
  },
  {
    id: 5,
    code: 'p_vs_f',
    ipa: '/p/ vs /f/',
    title: {
      uz_latn: '/p/ va /f/ almashishi',
      uz_cyrl: '/p/ ва /f/ алмашиши',
      ru: 'Путаница /p/ и /f/',
      en: '/p/ vs /f/ substitution',
    },
    examples: ['phone', 'coffee', 'photo', 'office'],
    commonMistakeUz: '«f» o‘rniga «p» (pon, kopi)',
    commonMistake: {
      uz_latn: '«f» o‘rniga «p» (pon, kopi)',
      uz_cyrl: '«ф» ўрнига «п» (пон, копи)',
      ru: '«п» вместо «ф» (pon, kopi)',
      en: '“p” instead of “f” (pone, copy)',
    },
    tip: {
      uz_latn: '/f/ da lablarni jipslashtirmang, yuqori tishni pastki labga yengil tekkizing.',
      uz_cyrl: '/f/ да лабларни жипслаштирманг, юқори тишни пастки лабга енгил теккизинг.',
      ru: 'Для /f/ не смыкайте губы — верхние зубы мягко касаются нижней губы.',
      en: 'For /f/, never press both lips together; gently touch top teeth to bottom lip.',
    },
  },
  {
    id: 6,
    code: 'english_r',
    ipa: '/r/',
    title: {
      uz_latn: 'Inglizcha /r/',
      uz_cyrl: 'Инглизча /r/',
      ru: 'Английский /r/',
      en: 'English bunched/retroflex /r/',
    },
    examples: ['red', 'truck', 'broker', 'right'],
    commonMistakeUz: 'Qattiq titroq «r»',
    commonMistake: {
      uz_latn: 'Qattiq titroq «r»',
      uz_cyrl: 'Қаттиқ титроқ «р»',
      ru: 'Раскатистое «р»',
      en: 'A rolled “r”',
    },
    tip: {
      uz_latn: 'Til uchi tanglayga umuman tegmasligi kerak — tilni biroz orqaga qayirib ayting.',
      uz_cyrl: 'Тил учи танглайга умуман тегмаслиги керак — тилни бироз орқага қайириб айтинг.',
      ru: 'Кончик языка вообще не должен касаться нёба — слегка загните его назад без дрожи.',
      en: 'Never tap or trill your tongue against the roof of your mouth; curl it slightly back.',
    },
  },
  {
    id: 7,
    code: 'final_devoicing',
    ipa: '/d, g, b, z/',
    title: {
      uz_latn: 'Oxirgi undosh jarangsizlanishi',
      uz_cyrl: 'Охирги ундош жарангсизланиши',
      ru: 'Оглушение конечных согласных',
      en: 'Final consonant devoicing',
    },
    examples: ['bad', 'bag', 'load', 'bed'],
    commonMistakeUz: 'Jarangli oxirni «t/k/p» qilish (bat, bak)',
    commonMistake: {
      uz_latn: 'Jarangli oxirni «t/k/p» qilish (bat, bak)',
      uz_cyrl: 'Жарангли охирни «т/к/п» қилиш (бат, бак)',
      ru: 'Глухое окончание «т/к/п» (bat, bak)',
      en: 'Ending in “t/k/p” (bat, back)',
    },
    tip: {
      uz_latn: 'So‘z oxiridagi /d, g, b, z/ yumshoq jarangli qolishi kerak — «t/k» qilmang.',
      uz_cyrl: 'Сўз охиридаги /d, g, b, z/ юмшоқ жарангли қолиши керак — «т/к» қилманг.',
      ru: 'Сохраняйте звонкость /d, g, b, z/ в конце слова — не превращайте их в «т/к/п».',
      en: 'Keep final /d, g, b, z/ gently voiced rather than snapping them into /t, k, p/.',
    },
  },
  {
    id: 8,
    code: 'velar_nasal_ng',
    ipa: '/ŋ/',
    title: {
      uz_latn: '/ŋ/ (ng burun tovushi)',
      uz_cyrl: '/ŋ/ (нг бурун товуши)',
      ru: 'Носовой /ŋ/ без «г/к» на конце',
      en: 'Nasal /ŋ/ without trailing /g/ or /k/',
    },
    examples: ['going', 'speaking', 'morning'],
    commonMistakeUz: 'Oxirida «g» yoki «k» qo‘shish',
    commonMistake: {
      uz_latn: 'Oxirida «g» yoki «k» qo‘shish',
      uz_cyrl: 'Охирида «г» ёки «к» қўшиш',
      ru: 'Лишнее «г» или «к» в конце',
      en: 'Adding “g” or “k” at the end',
    },
    tip: {
      uz_latn: 'O‘zbekcha «tong, keng» dagi «ng» bilan bir xil — oxirida «g» ni aslo portlatmang.',
      uz_cyrl: 'Ўзбекча «тонг, кенг» даги «нг» билан бир хил — охирида «г» ни асло портлатманг.',
      ru: 'Как «нг» в узбекском «тонг» — произносите через нос и не добавляйте взрывное «г/к».',
      en: 'Let the sound resonate through your nose and never release a hard /g/ or /k/ at the end.',
    },
  },
  {
    id: 9,
    code: 'ae_vs_e',
    ipa: '/æ/ vs /e/',
    title: {
      uz_latn: '/æ/ va /e/ farqi',
      uz_cyrl: '/æ/ ва /e/ фарқи',
      ru: 'Различие /æ/ и /e/',
      en: '/æ/ vs /e/ vowel contrast',
    },
    examples: ['bad', 'bed', 'man', 'salary'],
    commonMistakeUz: 'Ikkalasini bir xil «e» deyish',
    commonMistake: {
      uz_latn: 'Ikkalasini bir xil «e» deyish',
      uz_cyrl: 'Иккаласини бир хил «э» дейиш',
      ru: 'Оба звука как «э»',
      en: 'The same “e” for both',
    },
    tip: {
      uz_latn: '/æ/ da jag‘ni pastroq tushirib, og‘izni keng ochgan holda «a» va «e» oralig‘ini ayting.',
      uz_cyrl: '/æ/ да жағни пастроқ тушириб, оғизни кенг очган ҳолда «а» ва «э» оралиғини айтинг.',
      ru: 'Для /æ/ опустите челюсть ниже и откройте рот шире — звук между «а» и «э».',
      en: 'Drop your jaw lower and open wide for /æ/ so it does not merge with /e/.',
    },
  },
  {
    id: 10,
    code: 'short_i_vs_long_i',
    ipa: '/ɪ/ vs /i:/',
    title: {
      uz_latn: '/ɪ/ va /i:/ cho‘ziqligi',
      uz_cyrl: '/ɪ/ ва /i:/ чўзиқлиги',
      ru: 'Краткий /ɪ/ и долгий /i:/',
      en: 'Lax /ɪ/ vs tense /i:/ length',
    },
    examples: ['ship', 'sheep', 'live', 'leave'],
    commonMistakeUz: 'Qisqa va cho‘ziqni adashtirish',
    commonMistake: {
      uz_latn: 'Qisqa va cho‘ziqni adashtirish',
      uz_cyrl: 'Қисқа ва чўзиқни адаштириш',
      ru: 'Путаница краткого и долгого звука',
      en: 'Mixing up the short and the long one',
    },
    tip: {
      uz_latn: '/ɪ/ qisqa va bo‘shashgan «i», /i:/ esa lablarni jilmaygandek tortib cho‘zib aytiladi.',
      uz_cyrl: '/ɪ/ қисқа ва бўшашган «и», /i:/ эса лабларни жилмайгандек тортиб чўзиб айтилади.',
      ru: '/ɪ/ — краткий расслабленный звук, а /i:/ тянется с лёгкой улыбкой.',
      en: 'Relax your tongue for short /ɪ/; stretch lips slightly in a smile for long /i:/.',
    },
  },
  {
    id: 11,
    code: 'final_stress',
    ipa: 'ˈstress',
    title: {
      uz_latn: 'So‘z urg‘usini oxiriga qo‘yish',
      uz_cyrl: 'Сўз урғусини охирига қўйиш',
      ru: 'Ударение на последний слог',
      en: 'Incorrect final-syllable word stress',
    },
    examples: ['developer', 'comfortable', 'interesting'],
    commonMistakeUz: 'deveLOPER, comforTABLE',
    commonMistake: {
      uz_latn: 'deveLOPER, comforTABLE',
      uz_cyrl: 'deveLOPER, comforTABLE',
      ru: 'deveLOPER, comforTABLE',
      en: 'deveLOPER, comforTABLE',
    },
    tip: {
      uz_latn: 'Inglizchada urg‘u o‘zgaruvchan: de-VE-lo-per, COMF-ta-bl. Asosiy bo‘g‘inni balandroq ayting.',
      uz_cyrl: 'Инглизчада урғу ўзгарувчан: de-VE-lo-per, COMF-ta-bl. Асосий бўғинни баландроқ айтинг.',
      ru: 'В английском ударение подвижное: de-VE-lo-per, COMF-ta-bl — выделяйте ударный слог.',
      en: 'Stress shifts in English: de-VE-lo-per, COMF-ta-ble. Keep unstressed syllables light.',
    },
  },
  {
    id: 12,
    code: 'schwa_linking',
    ipa: '/ə/ & linking',
    title: {
      uz_latn: 'Schwa /ə/ va so‘zlarni ulash',
      uz_cyrl: 'Schwa /ə/ ва сўзларни улаш',
      ru: 'Безударный /ə/ и связывание слов',
      en: 'Schwa /ə/ reduction & connected linking',
    },
    examples: ['a cup of tea', 'want to', 'going to'],
    commonMistakeUz: 'Dona-dona harflab o‘qish',
    commonMistake: {
      uz_latn: 'Dona-dona harflab o‘qish',
      uz_cyrl: 'Дона-дона ҳарфлаб ўқиш',
      ru: 'Чтение по отдельным словам',
      en: 'Reading word by word',
    },
    tip: {
      uz_latn: 'Urg‘usiz unlilarni yumshoq qisqa «ə» ga tushiring va qo‘shni so‘zlarni ulab gapiring.',
      uz_cyrl: 'Урғусиз унлиларни юмшоқ қисқа «ə» га туширинг ва қўшни сўзларни улаб гапиринг.',
      ru: 'Сокращайте безударные гласные до мягкого /ə/ и связывайте соседние слова без пауз.',
      en: 'Relax unstressed vowels to a quick soft /ə/ and smoothly link words together.',
    },
  },
] as const;

export function getRuleById(ruleId: number): UzbekPhoneticRule | undefined {
  return UZBEK_L1_RULES.find((rule) => rule.id === ruleId);
}

export interface PocDiagnosticSentence {
  id: number;
  domain: 'GENERAL' | 'IELTS' | 'DTM_C1' | 'DISPATCH' | 'VISA' | 'IT';
  targetRules: number[];
  text: string;
}

/**
 * 15 curated PoC diagnostic sentences (Week 2 test suite) covering all Top-12 Uzbek L1 rules
 * across Tilora's core target segments.
 */
export const POC_DIAGNOSTIC_SENTENCES: readonly PocDiagnosticSentence[] = [
  { id: 1, domain: 'GENERAL', targetRules: [1, 2, 12], text: 'I think this weather is rather warm for three months.' },
  { id: 2, domain: 'DISPATCH', targetRules: [3, 6, 7], text: 'The driver will work very hard to deliver the load right on time.' },
  { id: 3, domain: 'GENERAL', targetRules: [4, 5], text: 'Hello, I need help finding a coffee shop near the hotel office.' },
  { id: 4, domain: 'IT', targetRules: [8, 11], text: 'Our software developer is speaking at the morning meeting.' },
  { id: 5, domain: 'IELTS', targetRules: [9, 10], text: 'The man with a bad cold saw a big ship and a white sheep.' },
  { id: 6, domain: 'DISPATCH', targetRules: [3, 5, 6], text: 'Please confirm the freight rate over the phone before the truck leaves.' },
  { id: 7, domain: 'VISA', targetRules: [1, 4, 11], text: 'My father runs a comfortable family business in my hometown.' },
  { id: 8, domain: 'DTM_C1', targetRules: [2, 8, 12], text: 'They are going to discuss another interesting topic together.' },
  { id: 9, domain: 'IT', targetRules: [7, 9, 10], text: 'We had a bad bug yesterday, so we need to leave the office late.' },
  { id: 10, domain: 'GENERAL', targetRules: [5, 12], text: 'Would you like to have a cup of hot coffee with a friend?' },
  { id: 11, domain: 'DISPATCH', targetRules: [6, 7, 11], text: 'The broker offered an extra reward for avoiding road delays.' },
  { id: 12, domain: 'VISA', targetRules: [1, 3, 10], text: 'I want to live and study there for three years with full funding.' },
  { id: 13, domain: 'IELTS', targetRules: [2, 4, 8], text: 'Although housing costs are rising, living here brings high value.' },
  { id: 14, domain: 'DTM_C1', targetRules: [9, 11, 12], text: 'Every candidate deserves an equal salary and a fair opportunity.' },
  { id: 15, domain: 'IT', targetRules: [3, 5, 6], text: 'We verify every voice feature very carefully before release.' },
] as const;

const TEST_SENTENCES_PER_DAY = 3;

/**
 * Sentences for one day's pronunciation test. They change every day until all have been used, and
 * a learner with a weak sound gets a sentence full of it first, also a different one each day.
 */
export function pickTestSentences(
  stats: ReadonlyArray<{ ruleId: number; attempts: number; avgScore: number }>,
  dateKey: string,
): PocDiagnosticSentence[] {
  const all = POC_DIAGNOSTIC_SENTENCES;
  const day = Math.floor(Date.parse(dateKey) / 86_400_000);
  const from = (day * TEST_SENTENCES_PER_DAY) % all.length;
  const ofTheDay = [...all.slice(from), ...all.slice(0, from)];

  const [weakest] = stats
    .filter((s) => s.attempts > 0 && s.avgScore < 80)
    .sort((a, b) => a.avgScore - b.avgScore);
  const withWeakSound = weakest ? all.filter((s) => s.targetRules.includes(weakest.ruleId)) : [];
  const first = withWeakSound.length > 0 ? [withWeakSound[day % withWeakSound.length]] : [];
  return [...new Set([...first, ...ofTheDay])].slice(0, TEST_SENTENCES_PER_DAY);
}

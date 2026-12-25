import type { UiLang } from '../domain/phonetics.js';

/** Everything the bot says. Plain words, as in the app: no jargon, no quota codes. */
export interface BotCopy {
  welcome: string;
  openApp: string;
  quizBtn: string;
  remindBtn: string;
  limitBtn: string;
  soundsBtn: string;
  newTalkBtn: string;
  soundsHeader: string;
  limit: (testsLeft: number, voiceLeft: number, isPro: boolean) => string;
  waitlist: (count: number) => string;
  langUpdated: string;

  newTalk: string;
  tooLong: string;
  noSpeech: string;
  limitReached: string;
  busy: string;
  heard: string;
  clear: (pct: number) => string;
  better: string;
  why: string;
  allGood: string;

  quizAsk: string;
  quizRight: string;
  quizWrong: (chosen: string) => string;
  quizNext: string;
  quizDone: string;
  quizEmpty: string;

  remindAsk: string;
  remindSet: (hour: number) => string;
  remindOff: string;
  remindStop: string;
  /** Words and mistakes that wait today. */
  remind: (words: number, mistakes: number) => string;

  commands: Record<'talk' | 'quiz' | 'remind' | 'limit' | 'sounds' | 'help', string>;
}

const hour = (h: number) => `${String(h).padStart(2, '0')}:00`;

export const BOT_COPY: Record<UiLang, BotCopy> = {
  uz_latn: {
    welcome:
      'Assalomu alaykum, men Tilora AI.\n\nMenga inglizcha ovozli xabar yuboring: javob beraman va xatoingizni tuzataman. Yozib yuborsangiz ham bo‘ladi.\n\nIlovada esa sinov imtihonlari, qiyin tovushlar va so‘zlaringiz bor.',
    openApp: 'Ilovani ochish',
    quizBtn: 'So‘z testi',
    remindBtn: 'Kunlik eslatma',
    limitBtn: 'Bugungi limit',
    soundsBtn: 'Qiyin tovushlar',
    newTalkBtn: 'Yangi suhbat',
    soundsHeader: 'O‘zbeklar uchun qiyin 12 tovush:',
    limit: (tests, voice, pro) =>
      pro
        ? 'Sizda Pro tarif: suhbat va testlar cheklanmagan.'
        : `Bugun sizda qoldi:\n• talaffuz testi: ${tests} ta\n• suhbat: ${voice} soniya`,
    waitlist: (count) =>
      `Pro ro‘yxatida ${count} kishi bor. 60 kishi yig‘ilganda to‘lov ochiladi va xabar beramiz.`,
    langUpdated: 'Til o‘zbekchaga (lotin) o‘zgardi.',
    newTalk: 'Yangi suhbat boshladik. Nima haqida gaplashamiz? Inglizcha ovozli xabar yuboring.',
    tooLong: 'Xabar juda uzun. 2 daqiqagacha bo‘lgan ovozli xabar yuboring.',
    noSpeech: 'Ovozingiz eshitilmadi. Mikrofonga yaqinroq gapirib, qayta yuboring.',
    limitReached:
      'Bugungi bepul suhbat tugadi. Ertaga davom etamiz, ungacha so‘zlarni takrorlashingiz mumkin.',
    busy: 'Hozir javob bera olmadim. Birozdan keyin qayta yuboring.',
    heard: 'Eshitganim',
    clear: (pct) => `Nutqingiz ${pct}% tushunarli.`,
    better: 'Tabiiyroq',
    why: 'Nega?',
    allGood: 'Xato topilmadi.',
    quizAsk: 'Ma’nosi qaysi?',
    quizRight: 'To‘g‘ri',
    quizWrong: (chosen) => `Bu «${chosen}» emas`,
    quizNext: 'Keyingi so‘z',
    quizDone:
      'Bugungi so‘zlar tugadi. Endi ularni suhbatda ishlatib ko‘ring: ovozli xabar yuboring.',
    quizEmpty: 'So‘zlaringiz hali tayyor emas. Birozdan keyin qayta urinib ko‘ring.',
    remindAsk:
      'Har kuni soat nechida eslatay? Kuniga bitta xabar bo‘ladi, istalgan payt o‘chirasiz. Toshkent vaqti bilan.',
    remindSet: (h) => `Kelishdik, har kuni soat ${hour(h)} da eslataman.`,
    remindOff: 'Eslatma o‘chirildi.',
    remindStop: 'Eslatmani o‘chirish',
    remind: (words, mistakes) =>
      `Bugungi mashq vaqti keldi.${words + mistakes > 0 ? `\n\nSizni kutmoqda: ${[words > 0 && `${words} ta so‘z`, mistakes > 0 && `${mistakes} ta xato`].filter(Boolean).join(' va ')}.` : ''}\n\nInglizcha bitta ovozli xabar yuboring: kuningiz qanday o‘tyapti?`,
    commands: {
      talk: 'Yangi suhbat',
      quiz: 'So‘z testi',
      remind: 'Kunlik eslatma',
      limit: 'Bugun qancha qoldi',
      sounds: 'Qiyin 12 tovush',
      help: 'Bot nima qila oladi',
    },
  },
  uz_cyrl: {
    welcome:
      'Ассалому алайкум, мен Tilora AI.\n\nМенга инглизча овозли хабар юборинг: жавоб бераман ва хатоингизни тузатаман. Ёзиб юборсангиз ҳам бўлади.\n\nИловада эса синов имтиҳонлари, қийин товушлар ва сўзларингиз бор.',
    openApp: 'Иловани очиш',
    quizBtn: 'Сўз тести',
    remindBtn: 'Кунлик эслатма',
    limitBtn: 'Бугунги лимит',
    soundsBtn: 'Қийин товушлар',
    newTalkBtn: 'Янги суҳбат',
    soundsHeader: 'Ўзбеклар учун қийин 12 товуш:',
    limit: (tests, voice, pro) =>
      pro
        ? 'Сизда Pro тариф: суҳбат ва тестлар чекланмаган.'
        : `Бугун сизда қолди:\n• талаффуз тести: ${tests} та\n• суҳбат: ${voice} сония`,
    waitlist: (count) =>
      `Pro рўйхатида ${count} киши бор. 60 киши йиғилганда тўлов очилади ва хабар берамиз.`,
    langUpdated: 'Тил ўзбекчага (кирилл) ўзгарди.',
    newTalk: 'Янги суҳбат бошладик. Нима ҳақида гаплашамиз? Инглизча овозли хабар юборинг.',
    tooLong: 'Хабар жуда узун. 2 дақиқагача бўлган овозли хабар юборинг.',
    noSpeech: 'Овозингиз эшитилмади. Микрофонга яқинроқ гапириб, қайта юборинг.',
    limitReached:
      'Бугунги бепул суҳбат тугади. Эртага давом этамиз, унгача сўзларни такрорлашингиз мумкин.',
    busy: 'Ҳозир жавоб бера олмадим. Бироздан кейин қайта юборинг.',
    heard: 'Эшитганим',
    clear: (pct) => `Нутқингиз ${pct}% тушунарли.`,
    better: 'Табиийроқ',
    why: 'Нега?',
    allGood: 'Хато топилмади.',
    quizAsk: 'Маъноси қайси?',
    quizRight: 'Тўғри',
    quizWrong: (chosen) => `Бу «${chosen}» эмас`,
    quizNext: 'Кейинги сўз',
    quizDone: 'Бугунги сўзлар тугади. Энди уларни суҳбатда ишлатиб кўринг: овозли хабар юборинг.',
    quizEmpty: 'Сўзларингиз ҳали тайёр эмас. Бироздан кейин қайта уриниб кўринг.',
    remindAsk:
      'Ҳар куни соат нечида эслатай? Кунига битта хабар бўлади, исталган пайт ўчирасиз. Тошкент вақти билан.',
    remindSet: (h) => `Келишдик, ҳар куни соат ${hour(h)} да эслатаман.`,
    remindOff: 'Эслатма ўчирилди.',
    remindStop: 'Эслатмани ўчириш',
    remind: (words, mistakes) =>
      `Бугунги машқ вақти келди.${words + mistakes > 0 ? `\n\nСизни кутмоқда: ${[words > 0 && `${words} та сўз`, mistakes > 0 && `${mistakes} та хато`].filter(Boolean).join(' ва ')}.` : ''}\n\nИнглизча битта овозли хабар юборинг: кунингиз қандай ўтяпти?`,
    commands: {
      talk: 'Янги суҳбат',
      quiz: 'Сўз тести',
      remind: 'Кунлик эслатма',
      limit: 'Бугун қанча қолди',
      sounds: 'Қийин 12 товуш',
      help: 'Бот нима қила олади',
    },
  },
  ru: {
    welcome:
      'Здравствуйте, я Tilora AI.\n\nПришлите мне голосовое сообщение на английском: я отвечу и исправлю ошибку. Можно и написать.\n\nВ приложении есть пробные экзамены, трудные звуки и ваши слова.',
    openApp: 'Открыть приложение',
    quizBtn: 'Тест по словам',
    remindBtn: 'Напоминание',
    limitBtn: 'Лимит на сегодня',
    soundsBtn: 'Трудные звуки',
    newTalkBtn: 'Новый разговор',
    soundsHeader: '12 трудных звуков:',
    limit: (tests, voice, pro) =>
      pro
        ? 'У вас тариф Pro: разговоры и тесты без ограничений.'
        : `На сегодня осталось:\n• тестов произношения: ${tests}\n• разговора: ${voice} сек.`,
    waitlist: (count) =>
      `В списке на Pro уже ${count} чел. Когда наберётся 60, откроется оплата, и мы сообщим.`,
    langUpdated: 'Язык изменён на Русский.',
    newTalk: 'Начинаем новый разговор. О чём поговорим? Пришлите голосовое на английском.',
    tooLong: 'Сообщение слишком длинное. Пришлите голосовое до 2 минут.',
    noSpeech: 'Голоса не слышно. Говорите ближе к микрофону и пришлите ещё раз.',
    limitReached:
      'Бесплатный разговор на сегодня закончился. Продолжим завтра, а пока можно повторить слова.',
    busy: 'Сейчас не получилось ответить. Пришлите ещё раз чуть позже.',
    heard: 'Я услышал',
    clear: (pct) => `Речь понятна на ${pct}%.`,
    better: 'Естественнее',
    why: 'Почему?',
    allGood: 'Ошибок нет.',
    quizAsk: 'Что это значит?',
    quizRight: 'Верно',
    quizWrong: (chosen) => `Это не «${chosen}»`,
    quizNext: 'Следующее слово',
    quizDone: 'Слова на сегодня закончились. Попробуйте их в разговоре: пришлите голосовое.',
    quizEmpty: 'Слова ещё не готовы. Попробуйте чуть позже.',
    remindAsk:
      'Во сколько напоминать каждый день? Одно сообщение в день, отключить можно в любой момент. Время ташкентское.',
    remindSet: (h) => `Договорились, буду напоминать каждый день в ${hour(h)}.`,
    remindOff: 'Напоминание отключено.',
    remindStop: 'Отключить напоминание',
    remind: (words, mistakes) =>
      `Пора позаниматься.${words + mistakes > 0 ? `\n\nВас ждут: ${[words > 0 && `слов: ${words}`, mistakes > 0 && `ошибок: ${mistakes}`].filter(Boolean).join(', ')}.` : ''}\n\nПришлите одно голосовое на английском: как проходит ваш день?`,
    commands: {
      talk: 'Новый разговор',
      quiz: 'Тест по словам',
      remind: 'Ежедневное напоминание',
      limit: 'Сколько осталось на сегодня',
      sounds: '12 трудных звуков',
      help: 'Что умеет бот',
    },
  },
  en: {
    welcome:
      'Welcome, I am Tilora AI.\n\nSend me a voice message in English: I will answer and fix your mistake. You can write, too.\n\nThe app has mock exams, difficult sounds and your words.',
    openApp: 'Open the app',
    quizBtn: 'Word quiz',
    remindBtn: 'Daily reminder',
    limitBtn: 'Left for today',
    soundsBtn: 'Difficult sounds',
    newTalkBtn: 'New talk',
    soundsHeader: '12 difficult sounds:',
    limit: (tests, voice, pro) =>
      pro
        ? 'You are on Pro: talks and tests are unlimited.'
        : `Left for today:\n• sound tests: ${tests}\n• talking: ${voice} seconds`,
    waitlist: (count) =>
      `${count} people are on the Pro list. Payments open at 60, and we will tell you.`,
    langUpdated: 'The language is now English.',
    newTalk: 'A new talk. What shall we talk about? Send a voice message in English.',
    tooLong: 'That message is too long. Send a voice message of up to 2 minutes.',
    noSpeech: 'I could not hear you. Speak closer to the microphone and send it again.',
    limitReached:
      'Today’s free talk is used up. We go on tomorrow; until then you can review your words.',
    busy: 'I could not answer just now. Please send it again in a moment.',
    heard: 'I heard',
    clear: (pct) => `Your speech was ${pct}% clear.`,
    better: 'More natural',
    why: 'Why?',
    allGood: 'No mistakes found.',
    quizAsk: 'What does it mean?',
    quizRight: 'Right',
    quizWrong: (chosen) => `Not “${chosen}”`,
    quizNext: 'Next word',
    quizDone: 'No more words for today. Now use them: send me a voice message.',
    quizEmpty: 'Your words are not ready yet. Please try again in a moment.',
    remindAsk:
      'When shall I remind you every day? One message a day, and you can stop it at any time. Tashkent time.',
    remindSet: (h) => `Agreed, I will remind you every day at ${hour(h)}.`,
    remindOff: 'The reminder is off.',
    remindStop: 'Stop reminding me',
    remind: (words, mistakes) =>
      `Time to practise.${words + mistakes > 0 ? `\n\nWaiting for you: ${[words > 0 && `${words} word${words === 1 ? '' : 's'}`, mistakes > 0 && `${mistakes} mistake${mistakes === 1 ? '' : 's'}`].filter(Boolean).join(' and ')}.` : ''}\n\nSend one voice message in English: how is your day going?`,
    commands: {
      talk: 'New talk',
      quiz: 'Word quiz',
      remind: 'Daily reminder',
      limit: 'What is left for today',
      sounds: '12 difficult sounds',
      help: 'What the bot can do',
    },
  },
};

export function inferLang(code?: string): UiLang {
  const low = (code ?? '').toLowerCase();
  if (low.startsWith('ru')) return 'ru';
  if (low.startsWith('en')) return 'en';
  return low.includes('cyrl') ? 'uz_cyrl' : 'uz_latn';
}

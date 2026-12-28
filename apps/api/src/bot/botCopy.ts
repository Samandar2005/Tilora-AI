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
  partnerBtn: string;
  partnerAsk: string;
  /** "I did not understand", and "how do I say…?" in the learner's own language. */
  simplerBtn: string;
  howBtn: string;
  howAsk: string;
  howNow: string;
  howAgain: string;
  howWrite: string;
  soundsHeader: string;
  limit: (testsLeft: number, voiceLeft: number, isPro: boolean, mateLeft: number) => string;
  waitlist: (count: number) => string;
  langUpdated: string;

  tooLong: string;
  noSpeech: string;
  limitReached: string;
  busy: string;
  heard: string;
  clear: (pct: number) => string;
  better: string;
  why: string;
  /** Where a mistake is; the answer comes hidden below it. */
  lookAgain: (said: string) => string;
  answer: string;
  fixMine: string;
  fixAsk: string;
  fixRight: string;
  fixAgain: string;
  /** A rule that used to go wrong was right this time. */
  practised: (rule: string) => string;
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
  remind: (words: number, mistakes: number, homework: number) => string;

  /** An invitation to a teacher's group: joining means being seen by them. */
  invite: (teacher: string, group: string) => string;
  joinBtn: string;
  joined: (group: string) => string;
  inviteGone: string;

  /** Signing in on the site or in the app, and giving an account its Telegram: agreed to here. */
  doorLogin: string;
  doorLink: (account: string) => string;
  doorNo: string;
  doorClosed: string;
  doorWrong: string;
  doorGone: string;
  doorOpen: string;
  doorJoined: string;
  doorTaken: string;

  /** The companion: talks in Uzbek. */
  mateBtn: string;
  mateWelcome: string;
  mateFree: string;
  mateOpinion: string;
  mateDebate: string;
  mateLive: string;
  mateFacts: string;
  mateYoung: string;
  mateElders: string;
  mateTopicAsk: string;
  mateDebateAsk: string;
  mateToday: string;
  mateMore: string;
  mateOwn: string;
  mateOwnAsk: string;
  mateSideAsk: string;
  mateFor: string;
  mateAgainst: string;
  mateChange: string;
  mateBack: string;
  mateEnglish: string;
  mateEnd: string;
  mateLearned: string;
  mateForget: string;
  mateForgotten: string;
  mateFactsEmpty: string;
  mateFactsAsk: string;
  mateForgetAll: string;
  mateForgetAsk: string;
  mateForgetSure: string;
  mateLimit: string;
  mateWrite: string;
  mateScore: string;
  mateArgument: string;
  mateProof: string;
  mateAnswering: string;
  mateManner: string;
  mateBest: string;
  mateWeak: string;
  mateStronger: string;
  mateView: string;
  mateThink: string;
  mateToEnglish: string;

  commands: Record<
    'talk' | 'suhbatdosh' | 'partner' | 'how' | 'quiz' | 'remind' | 'limit' | 'sounds' | 'help',
    string
  >;
}

const hour = (h: number) => `${String(h).padStart(2, '0')}:00`;

export const BOT_COPY: Record<UiLang, BotCopy> = {
  uz_latn: {
    welcome:
      'Assalomu alaykum, men Tilora AI.\n\nMenga inglizcha ovozli xabar yuboring: javob beraman va xatoingizni tuzataman. Yozib yuborsangiz ham bo‘ladi.\n\nShunchaki o‘zbekcha gaplashish yoki bahslashish uchun “Suhbatdosh”ni bosing.\n\nIlovada esa sinov imtihonlari, qiyin tovushlar va so‘zlaringiz bor.',
    openApp: 'Ilovani ochish',
    quizBtn: 'So‘z testi',
    remindBtn: 'Kunlik eslatma',
    limitBtn: 'Bugungi limit',
    soundsBtn: 'Qiyin tovushlar',
    newTalkBtn: 'Yangi suhbat',
    partnerBtn: 'Kim bilan gaplashaman?',
    partnerAsk: 'Kim bilan gaplashasiz? Har birining o‘z ovozi va fe’li bor.',
    simplerBtn: 'Tushunmadim',
    howBtn: 'Qanday aytaman?',
    howAsk: 'Nima demoqchisiz? O‘zbekcha ayting yoki yozing, inglizchasini beraman.',
    howNow: 'Endi buni o‘zingiz ayting: ovozli xabar yuboring.',
    howAgain: 'Tushunmadim. Boshqacha qilib aytib ko‘ring.',
    howWrite: 'Hozir o‘zbekcha ovozni tushuna olmadim. Yozib yuboring.',
    soundsHeader: 'O‘zbeklar uchun qiyin 12 tovush:',
    limit: (tests, voice, pro, mate) =>
      pro
        ? 'Sizda Pro tarif: suhbat va testlar cheklanmagan.'
        : `Bugun sizda qoldi:\n• talaffuz testi: ${tests} ta\n• inglizcha suhbat: ${voice} soniya\n• Suhbatdosh: ${mate} ta gap`,
    waitlist: (count) =>
      `Pro ro‘yxatida ${count} kishi bor. 60 kishi yig‘ilganda to‘lov ochiladi va xabar beramiz.`,
    langUpdated: 'Til o‘zbekchaga (lotin) o‘zgardi.',
    tooLong: 'Xabar juda uzun. 2 daqiqagacha bo‘lgan ovozli xabar yuboring.',
    noSpeech: 'Ovozingiz eshitilmadi. Mikrofonga yaqinroq gapirib, qayta yuboring.',
    limitReached:
      'Bugungi bepul suhbat tugadi. Ertaga davom etamiz, ungacha so‘zlarni takrorlashingiz mumkin.',
    busy: 'Hozir javob bera olmadim. Birozdan keyin qayta yuboring.',
    heard: 'Eshitganim',
    clear: (pct) => `Nutqingiz ${pct}% tushunarli.`,
    better: 'Tabiiyroq',
    why: 'Nega?',
    lookAgain: (said) => `Shu yerda xato bor: <b>${said}</b>`,
    answer: 'Javobi',
    fixMine: 'Tuzataman',
    fixAsk: 'To‘g‘risini ayting yoki yozing.',
    fixRight: 'To‘g‘ri, o‘zingiz tuzatdingiz',
    fixAgain: 'Hali emas.',
    practised: (rule) => `Bu safar to‘g‘ri aytdingiz: ${rule}.`,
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
    remind: (words, mistakes, homework) =>
      `Bugungi mashq vaqti keldi.${words + mistakes + homework > 0 ? `\n\nSizni kutmoqda: ${[homework > 0 && `${homework} ta uy vazifasi`, words > 0 && `${words} ta so‘z`, mistakes > 0 && `${mistakes} ta xato`].filter(Boolean).join(', ')}.` : ''}\n\nInglizcha bitta ovozli xabar yuboring: kuningiz qanday o‘tyapti?`,
    invite: (teacher, group) =>
      `${teacher} sizni “${group}” guruhiga taklif qilyapti.\n\nQo‘shilsangiz, ustoz ismingiz, darajangiz, mashq vaqtingiz va uy vazifalaringiz natijasini ko‘radi. Suhbatlaringizni ko‘rmaydi. Guruhdan istalgan payt chiqasiz.`,
    joinBtn: 'Guruhga qo‘shilish',
    joined: (group) =>
      `“${group}” guruhiga qo‘shildingiz. Uy vazifalari ilovaning “Bugun” sahifasida chiqadi.`,
    inviteGone: 'Bu taklif endi ishlamaydi. Ustozingizdan yangi kod so‘rang.',
    doorLogin:
      'Tilora’ga shu Telegram bilan kirmoqchimisiz?\n\nSayt yoki ilovada ko‘ringan raqamni tanlang. Buni siz boshlamagan bo‘lsangiz, rad eting.',
    doorLink: (account) =>
      `“${account}” akkauntiga shu Telegram’ni ulamoqchimisiz?\n\nShunda bot, sayt va ilovada akkauntingiz bitta bo‘ladi. Ekranda ko‘ringan raqamni tanlang.\n\nBu akkaunt sizniki bo‘lmasa, rad eting: ulasangiz, egasi suhbatlaringizni ko‘radi.`,
    doorNo: 'Rad etish',
    doorClosed: 'Rad etildi.',
    doorWrong: 'Raqam boshqa ekan. Sayt yoki ilovada qaytadan boshlang.',
    doorGone: 'Bu havola eskirgan. Sayt yoki ilovada qaytadan boshlang.',
    doorOpen: 'Tayyor. Sayt yoki ilovaga qayting.',
    doorJoined: 'Ulandi. Endi bot, sayt va ilovada akkauntingiz bitta.',
    doorTaken: 'Bu Telegram boshqa akkauntga ulangan.',
    mateBtn: 'Suhbatdosh (o‘zbekcha)',
    mateWelcome:
      'O‘zbek tilida istalgan mavzuda ochiq gaplashamiz: shunchaki suhbat, fikr almashish yoki bahs. Har bir suhbatdoshning o‘z fe’li va ohangi bor. Aytganlaringizni eslab qolaman, ilovada ham shu suhbat davom etadi.',
    mateFree: 'Erkin suhbat',
    mateOpinion: 'Fikr',
    mateDebate: 'Bahs',
    mateLive: 'Jonli suhbat (qo‘ng‘iroq)',
    mateFacts: 'Siz haqingizda bilganlarim',
    mateYoung: 'Yosh suhbatdoshlar',
    mateElders: 'Katta suhbatdoshlar',
    mateTopicAsk: 'Qaysi savol haqida gaplashamiz?',
    mateDebateAsk: 'Nima haqida bahslashamiz?',
    mateToday: 'bugungi savol',
    mateMore: 'Boshqalari',
    mateOwn: 'O‘z mavzuim',
    mateOwnAsk: 'Mavzuni bitta gap bilan yozib yuboring.',
    mateSideAsk: 'Siz qaysi tarafdasiz? Men boshqasini himoya qilaman.',
    mateFor: 'Tarafdorman',
    mateAgainst: 'Qarshiman',
    mateChange: 'Boshqa mavzu',
    mateBack: 'Inglizchaga qaytish',
    mateEnglish: 'Inglizchasi',
    mateEnd: 'Yakunlash',
    mateLearned: 'Eslab qoldim',
    mateForget: 'Unut',
    mateForgotten: 'Unutdim.',
    mateFactsEmpty: 'Hozircha hech narsa. Suhbatda o‘zingiz aytganlarni eslab qolaman.',
    mateFactsAsk: 'Siz haqingizda bilganlarim. Unutishim uchun raqamini bosing.',
    mateForgetAll: 'Hammasini unut',
    mateForgetAsk: 'Hammasini unutsam, qaytarib bo‘lmaydi. Rozimisiz?',
    mateForgetSure: 'Ha, unut',
    mateLimit:
      'Suhbatdosh bilan bugungi bepul suhbat tugadi, ertaga davom etamiz. Inglizcha gaplashish uchun /talk ni bosing.',
    mateWrite: 'Hozir ovozingizni tushuna olmadim. Yozib yuboring.',
    mateScore: 'Bahsdagi natijangiz',
    mateArgument: 'Dalillar',
    mateProof: 'Misol va asoslar',
    mateAnswering: 'E’tirozga javob',
    mateManner: 'Bahs madaniyati',
    mateBest: 'Eng kuchli dalilingiz',
    mateWeak: 'Zaif joyi',
    mateStronger: 'Buni kuchliroq aytish mumkin edi',
    mateView: 'Sizning fikringiz',
    mateThink: 'O‘ylab ko‘ring',
    mateToEnglish: 'Shu mavzuda inglizcha gaplashish',
    commands: {
      talk: 'Yangi suhbat',
      suhbatdosh: 'Suhbatdosh: o‘zbekcha suhbat va bahs',
      partner: 'Inglizcha kim bilan gaplashish',
      how: 'Qanday aytaman?',
      quiz: 'So‘z testi',
      remind: 'Kunlik eslatma',
      limit: 'Bugun qancha qoldi',
      sounds: 'Qiyin 12 tovush',
      help: 'Bot nima qila oladi',
    },
  },
  uz_cyrl: {
    welcome:
      'Ассалому алайкум, мен Tilora AI.\n\nМенга инглизча овозли хабар юборинг: жавоб бераман ва хатоингизни тузатаман. Ёзиб юборсангиз ҳам бўлади.\n\nШунчаки ўзбекча гаплашиш ёки баҳслашиш учун “Суҳбатдош”ни босинг.\n\nИловада эса синов имтиҳонлари, қийин товушлар ва сўзларингиз бор.',
    openApp: 'Иловани очиш',
    quizBtn: 'Сўз тести',
    remindBtn: 'Кунлик эслатма',
    limitBtn: 'Бугунги лимит',
    soundsBtn: 'Қийин товушлар',
    newTalkBtn: 'Янги суҳбат',
    partnerBtn: 'Ким билан гаплашаман?',
    partnerAsk: 'Ким билан гаплашасиз? Ҳар бирининг ўз овози ва феъли бор.',
    simplerBtn: 'Тушунмадим',
    howBtn: 'Қандай айтаман?',
    howAsk: 'Нима демоқчисиз? Ўзбекча айтинг ёки ёзинг, инглизчасини бераман.',
    howNow: 'Энди буни ўзингиз айтинг: овозли хабар юборинг.',
    howAgain: 'Тушунмадим. Бошқача қилиб айтиб кўринг.',
    howWrite: 'Ҳозир ўзбекча овозни тушуна олмадим. Ёзиб юборинг.',
    soundsHeader: 'Ўзбеклар учун қийин 12 товуш:',
    limit: (tests, voice, pro, mate) =>
      pro
        ? 'Сизда Pro тариф: суҳбат ва тестлар чекланмаган.'
        : `Бугун сизда қолди:\n• талаффуз тести: ${tests} та\n• инглизча суҳбат: ${voice} сония\n• Суҳбатдош: ${mate} та гап`,
    waitlist: (count) =>
      `Pro рўйхатида ${count} киши бор. 60 киши йиғилганда тўлов очилади ва хабар берамиз.`,
    langUpdated: 'Тил ўзбекчага (кирилл) ўзгарди.',
    tooLong: 'Хабар жуда узун. 2 дақиқагача бўлган овозли хабар юборинг.',
    noSpeech: 'Овозингиз эшитилмади. Микрофонга яқинроқ гапириб, қайта юборинг.',
    limitReached:
      'Бугунги бепул суҳбат тугади. Эртага давом этамиз, унгача сўзларни такрорлашингиз мумкин.',
    busy: 'Ҳозир жавоб бера олмадим. Бироздан кейин қайта юборинг.',
    heard: 'Эшитганим',
    clear: (pct) => `Нутқингиз ${pct}% тушунарли.`,
    better: 'Табиийроқ',
    why: 'Нега?',
    lookAgain: (said) => `Шу ерда хато бор: <b>${said}</b>`,
    answer: 'Жавоби',
    fixMine: 'Тузатаман',
    fixAsk: 'Тўғрисини айтинг ёки ёзинг.',
    fixRight: 'Тўғри, ўзингиз тузатдингиз',
    fixAgain: 'Ҳали эмас.',
    practised: (rule) => `Бу сафар тўғри айтдингиз: ${rule}.`,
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
    remind: (words, mistakes, homework) =>
      `Бугунги машқ вақти келди.${words + mistakes + homework > 0 ? `\n\nСизни кутмоқда: ${[homework > 0 && `${homework} та уй вазифаси`, words > 0 && `${words} та сўз`, mistakes > 0 && `${mistakes} та хато`].filter(Boolean).join(', ')}.` : ''}\n\nИнглизча битта овозли хабар юборинг: кунингиз қандай ўтяпти?`,
    invite: (teacher, group) =>
      `${teacher} сизни “${group}” гуруҳига таклиф қиляпти.\n\nҚўшилсангиз, устоз исмингиз, даражангиз, машқ вақтингиз ва уй вазифаларингиз натижасини кўради. Суҳбатларингизни кўрмайди. Гуруҳдан исталган пайт чиқасиз.`,
    joinBtn: 'Гуруҳга қўшилиш',
    joined: (group) =>
      `“${group}” гуруҳига қўшилдингиз. Уй вазифалари илованинг “Бугун” саҳифасида чиқади.`,
    inviteGone: 'Бу таклиф энди ишламайди. Устозингиздан янги код сўранг.',
    doorLogin:
      'Tilora’га шу Telegram билан кирмоқчимисиз?\n\nСайт ёки иловада кўринган рақамни танланг. Буни сиз бошламаган бўлсангиз, рад этинг.',
    doorLink: (account) =>
      `“${account}” аккаунтига шу Telegram’ни уламоқчимисиз?\n\nШунда бот, сайт ва иловада аккаунтингиз битта бўлади. Экранда кўринган рақамни танланг.\n\nБу аккаунт сизники бўлмаса, рад этинг: уласангиз, эгаси суҳбатларингизни кўради.`,
    doorNo: 'Рад этиш',
    doorClosed: 'Рад этилди.',
    doorWrong: 'Рақам бошқа экан. Сайт ёки иловада қайтадан бошланг.',
    doorGone: 'Бу ҳавола эскирган. Сайт ёки иловада қайтадан бошланг.',
    doorOpen: 'Тайёр. Сайт ёки иловага қайтинг.',
    doorJoined: 'Уланди. Энди бот, сайт ва иловада аккаунтингиз битта.',
    doorTaken: 'Бу Telegram бошқа аккаунтга уланган.',
    mateBtn: 'Суҳбатдош (ўзбекча)',
    mateWelcome:
      'Ўзбек тилида исталган мавзуда очиқ гаплашамиз: шунчаки суҳбат, фикр алмашиш ёки баҳс. Ҳар бир суҳбатдошнинг ўз феъли ва оҳанги бор. Айтганларингизни эслаб қоламан, иловада ҳам шу суҳбат давом этади.',
    mateFree: 'Эркин суҳбат',
    mateOpinion: 'Фикр',
    mateDebate: 'Баҳс',
    mateLive: 'Жонли суҳбат (қўнғироқ)',
    mateFacts: 'Сиз ҳақингизда билганларим',
    mateYoung: 'Ёш суҳбатдошлар',
    mateElders: 'Катта суҳбатдошлар',
    mateTopicAsk: 'Қайси савол ҳақида гаплашамиз?',
    mateDebateAsk: 'Нима ҳақида баҳслашамиз?',
    mateToday: 'бугунги савол',
    mateMore: 'Бошқалари',
    mateOwn: 'Ўз мавзуим',
    mateOwnAsk: 'Мавзуни битта гап билан ёзиб юборинг.',
    mateSideAsk: 'Сиз қайси тарафдасиз? Мен бошқасини ҳимоя қиламан.',
    mateFor: 'Тарафдорман',
    mateAgainst: 'Қаршиман',
    mateChange: 'Бошқа мавзу',
    mateBack: 'Инглизчага қайтиш',
    mateEnglish: 'Инглизчаси',
    mateEnd: 'Якунлаш',
    mateLearned: 'Эслаб қолдим',
    mateForget: 'Унут',
    mateForgotten: 'Унутдим.',
    mateFactsEmpty: 'Ҳозирча ҳеч нарса. Суҳбатда ўзингиз айтганларни эслаб қоламан.',
    mateFactsAsk: 'Сиз ҳақингизда билганларим. Унутишим учун рақамини босинг.',
    mateForgetAll: 'Ҳаммасини унут',
    mateForgetAsk: 'Ҳаммасини унутсам, қайтариб бўлмайди. Розимисиз?',
    mateForgetSure: 'Ҳа, унут',
    mateLimit:
      'Суҳбатдош билан бугунги бепул суҳбат тугади, эртага давом этамиз. Инглизча гаплашиш учун /talk ни босинг.',
    mateWrite: 'Ҳозир овозингизни тушуна олмадим. Ёзиб юборинг.',
    mateScore: 'Баҳсдаги натижангиз',
    mateArgument: 'Далиллар',
    mateProof: 'Мисол ва асослар',
    mateAnswering: 'Эътирозга жавоб',
    mateManner: 'Баҳс маданияти',
    mateBest: 'Энг кучли далилингиз',
    mateWeak: 'Заиф жойи',
    mateStronger: 'Буни кучлироқ айтиш мумкин эди',
    mateView: 'Сизнинг фикрингиз',
    mateThink: 'Ўйлаб кўринг',
    mateToEnglish: 'Шу мавзуда инглизча гаплашиш',
    commands: {
      talk: 'Янги суҳбат',
      suhbatdosh: 'Суҳбатдош: ўзбекча суҳбат ва баҳс',
      partner: 'Инглизча ким билан гаплашиш',
      how: 'Қандай айтаман?',
      quiz: 'Сўз тести',
      remind: 'Кунлик эслатма',
      limit: 'Бугун қанча қолди',
      sounds: 'Қийин 12 товуш',
      help: 'Бот нима қила олади',
    },
  },
  ru: {
    welcome:
      'Здравствуйте, я Tilora AI.\n\nПришлите мне голосовое сообщение на английском: я отвечу и исправлю ошибку. Можно и написать.\n\nХотите просто поговорить или поспорить на узбекском? Нажмите «Собеседник».\n\nВ приложении есть пробные экзамены, трудные звуки и ваши слова.',
    openApp: 'Открыть приложение',
    quizBtn: 'Тест по словам',
    remindBtn: 'Напоминание',
    limitBtn: 'Лимит на сегодня',
    soundsBtn: 'Трудные звуки',
    newTalkBtn: 'Новый разговор',
    partnerBtn: 'С кем говорить?',
    partnerAsk: 'С кем поговорим? У каждого свой голос и характер.',
    simplerBtn: 'Не понимаю',
    howBtn: 'Как сказать?',
    howAsk: 'Что вы хотите сказать? Скажите или напишите по-русски, я дам английский вариант.',
    howNow: 'Теперь скажите это сами: пришлите голосовое.',
    howAgain: 'Не понял. Попробуйте сказать иначе.',
    howWrite: 'Сейчас не получилось разобрать голос. Напишите текстом.',
    soundsHeader: '12 трудных звуков:',
    limit: (tests, voice, pro, mate) =>
      pro
        ? 'У вас тариф Pro: разговоры и тесты без ограничений.'
        : `На сегодня осталось:\n• тестов произношения: ${tests}\n• разговора: ${voice} сек.\n• реплик с узбекским собеседником: ${mate}`,
    waitlist: (count) =>
      `В списке на Pro уже ${count} чел. Когда наберётся 60, откроется оплата, и мы сообщим.`,
    langUpdated: 'Язык изменён на Русский.',
    tooLong: 'Сообщение слишком длинное. Пришлите голосовое до 2 минут.',
    noSpeech: 'Голоса не слышно. Говорите ближе к микрофону и пришлите ещё раз.',
    limitReached:
      'Бесплатный разговор на сегодня закончился. Продолжим завтра, а пока можно повторить слова.',
    busy: 'Сейчас не получилось ответить. Пришлите ещё раз чуть позже.',
    heard: 'Я услышал',
    clear: (pct) => `Речь понятна на ${pct}%.`,
    better: 'Естественнее',
    why: 'Почему?',
    lookAgain: (said) => `Здесь ошибка: <b>${said}</b>`,
    answer: 'Ответ',
    fixMine: 'Исправлю',
    fixAsk: 'Скажите или напишите правильно.',
    fixRight: 'Верно, вы исправили сами',
    fixAgain: 'Пока нет.',
    practised: (rule) => `На этот раз правильно: ${rule}.`,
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
    remind: (words, mistakes, homework) =>
      `Пора позаниматься.${words + mistakes + homework > 0 ? `\n\nВас ждут: ${[homework > 0 && `домашних заданий: ${homework}`, words > 0 && `слов: ${words}`, mistakes > 0 && `ошибок: ${mistakes}`].filter(Boolean).join(', ')}.` : ''}\n\nПришлите одно голосовое на английском: как проходит ваш день?`,
    invite: (teacher, group) =>
      `${teacher} приглашает вас в группу “${group}”.\n\nПосле вступления преподаватель увидит ваше имя, уровень, время занятий и результаты домашних заданий. Ваши разговоры он не увидит. Выйти из группы можно в любой момент.`,
    joinBtn: 'Вступить в группу',
    joined: (group) =>
      `Вы в группе “${group}”. Домашние задания появятся в приложении на странице “Сегодня”.`,
    inviteGone: 'Это приглашение больше не действует. Попросите у преподавателя новый код.',
    doorLogin:
      'Войти в Tilora с этим Telegram?\n\nВыберите число, которое видите на сайте или в приложении. Если это начали не вы, откажитесь.',
    doorLink: (account) =>
      `Привязать этот Telegram к аккаунту «${account}»?\n\nТогда у бота, сайта и приложения будет один аккаунт. Выберите число, которое видите на экране.\n\nЕсли это не ваш аккаунт, откажитесь: иначе его владелец увидит ваши разговоры.`,
    doorNo: 'Отказаться',
    doorClosed: 'Отклонено.',
    doorWrong: 'Число не совпало. Начните заново на сайте или в приложении.',
    doorGone: 'Эта ссылка устарела. Начните заново на сайте или в приложении.',
    doorOpen: 'Готово. Вернитесь на сайт или в приложение.',
    doorJoined: 'Готово. Теперь у бота, сайта и приложения один аккаунт.',
    doorTaken: 'Этот Telegram привязан к другому аккаунту.',
    mateBtn: 'Собеседник (на узбекском)',
    mateWelcome:
      'Поговорим на узбекском открыто и о чём угодно: просто так, о мнениях или поспорим. У каждого собеседника свой характер и тон. Я запоминаю, что вы рассказываете, и эта же беседа есть в приложении.',
    mateFree: 'Свободно',
    mateOpinion: 'Мнения',
    mateDebate: 'Спор',
    mateLive: 'Живой разговор (звонок)',
    mateFacts: 'Что я о вас знаю',
    mateYoung: 'Молодые собеседники',
    mateElders: 'Старшие собеседники',
    mateTopicAsk: 'О чём поговорим?',
    mateDebateAsk: 'О чём поспорим?',
    mateToday: 'вопрос дня',
    mateMore: 'Другие',
    mateOwn: 'Своя тема',
    mateOwnAsk: 'Напишите тему одним предложением.',
    mateSideAsk: 'На чьей вы стороне? Я буду защищать другую.',
    mateFor: 'За',
    mateAgainst: 'Против',
    mateChange: 'Другая тема',
    mateBack: 'Вернуться к английскому',
    mateEnglish: 'По-английски',
    mateEnd: 'Завершить',
    mateLearned: 'Запомнено',
    mateForget: 'Забыть',
    mateForgotten: 'Забыто.',
    mateFactsEmpty: 'Пока ничего. Я запоминаю то, что вы сами рассказываете.',
    mateFactsAsk: 'Что я о вас знаю. Нажмите номер, и я это забуду.',
    mateForgetAll: 'Забыть всё',
    mateForgetAsk: 'Вернуть это будет нельзя. Забыть всё?',
    mateForgetSure: 'Да, забыть',
    mateLimit:
      'Бесплатная беседа на узбекском на сегодня закончилась, продолжим завтра. Поговорить по-английски: /talk',
    mateWrite: 'Сейчас не получилось разобрать голос. Напишите текстом.',
    mateScore: 'Ваш результат в споре',
    mateArgument: 'Доводы',
    mateProof: 'Примеры и факты',
    mateAnswering: 'Ответы на возражения',
    mateManner: 'Культура спора',
    mateBest: 'Ваш самый сильный довод',
    mateWeak: 'Слабое место',
    mateStronger: 'Это можно было сказать сильнее',
    mateView: 'Ваше мнение',
    mateThink: 'Подумайте',
    mateToEnglish: 'Поговорить об этом по-английски',
    commands: {
      talk: 'Новый разговор',
      suhbatdosh: 'Собеседник: беседы и споры на узбекском',
      partner: 'С кем говорить по-английски',
      how: 'Как это сказать',
      quiz: 'Тест по словам',
      remind: 'Ежедневное напоминание',
      limit: 'Сколько осталось на сегодня',
      sounds: '12 трудных звуков',
      help: 'Что умеет бот',
    },
  },
  en: {
    welcome:
      'Welcome, I am Tilora AI.\n\nSend me a voice message in English: I will answer and fix your mistake. You can write, too.\n\nTo just talk or debate in Uzbek, press “Companion”.\n\nThe app has mock exams, difficult sounds and your words.',
    openApp: 'Open the app',
    quizBtn: 'Word quiz',
    remindBtn: 'Daily reminder',
    limitBtn: 'Left for today',
    soundsBtn: 'Difficult sounds',
    newTalkBtn: 'New talk',
    partnerBtn: 'Choose a partner',
    partnerAsk: 'Who would you like to talk to? Each has a voice and a character of their own.',
    simplerBtn: 'I didn’t get it',
    howBtn: 'How do I say…?',
    howAsk: 'What would you like to say? Say or write it in Uzbek, and you get the English.',
    howNow: 'Now say it yourself: send a voice message.',
    howAgain: 'I did not get that. Try to say it differently.',
    howWrite: 'I could not understand the voice right now. Please write it.',
    soundsHeader: '12 difficult sounds:',
    limit: (tests, voice, pro, mate) =>
      pro
        ? 'You are on Pro: talks and tests are unlimited.'
        : `Left for today:\n• sound tests: ${tests}\n• talking: ${voice} seconds\n• lines with the Uzbek companion: ${mate}`,
    waitlist: (count) =>
      `${count} people are on the Pro list. Payments open at 60, and we will tell you.`,
    langUpdated: 'The language is now English.',
    tooLong: 'That message is too long. Send a voice message of up to 2 minutes.',
    noSpeech: 'I could not hear you. Speak closer to the microphone and send it again.',
    limitReached:
      'Today’s free talk is used up. We go on tomorrow; until then you can review your words.',
    busy: 'I could not answer just now. Please send it again in a moment.',
    heard: 'I heard',
    clear: (pct) => `Your speech was ${pct}% clear.`,
    better: 'More natural',
    why: 'Why?',
    lookAgain: (said) => `There is a mistake here: <b>${said}</b>`,
    answer: 'The answer',
    fixMine: 'I’ll fix it',
    fixAsk: 'Say or write it correctly.',
    fixRight: 'Right, you fixed it yourself',
    fixAgain: 'Not yet.',
    practised: (rule) => `Right this time: ${rule}.`,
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
    remind: (words, mistakes, homework) =>
      `Time to practise.${words + mistakes + homework > 0 ? `\n\nWaiting for you: ${[homework > 0 && `homework (${homework})`, words > 0 && `${words} word${words === 1 ? '' : 's'}`, mistakes > 0 && `${mistakes} mistake${mistakes === 1 ? '' : 's'}`].filter(Boolean).join(', ')}.` : ''}\n\nSend one voice message in English: how is your day going?`,
    invite: (teacher, group) =>
      `${teacher} invites you to the group “${group}”.\n\nIf you join, the teacher sees your name, level, practice time and homework results. Your talks are not shown. You can leave at any time.`,
    joinBtn: 'Join the group',
    joined: (group) =>
      `You are in the group “${group}”. Homework appears on the Today page of the app.`,
    inviteGone: 'This invitation no longer works. Ask your teacher for a new code.',
    doorLogin:
      'Do you want to sign in to Tilora with this Telegram?\n\nChoose the number you see on the site or in the app. If you did not start this, refuse.',
    doorLink: (account) =>
      `Do you want to connect this Telegram to the account “${account}”?\n\nThe bot, the site and the app will then share one account. Choose the number you see on the screen.\n\nIf the account is not yours, refuse: its owner would see your talks.`,
    doorNo: 'Refuse',
    doorClosed: 'Refused.',
    doorWrong: 'That is another number. Start again on the site or in the app.',
    doorGone: 'This link is out of date. Start again on the site or in the app.',
    doorOpen: 'Done. Go back to the site or the app.',
    doorJoined: 'Connected. The bot, the site and the app share one account now.',
    doorTaken: 'This Telegram is connected to another account.',
    mateBtn: 'Companion (in Uzbek)',
    mateWelcome:
      'We talk in Uzbek, openly and about anything: just so, about opinions, or in a debate. Each companion has a character and a tone of their own. I remember what you tell me, and the same talk goes on in the app.',
    mateFree: 'Free talk',
    mateOpinion: 'Opinions',
    mateDebate: 'Debate',
    mateLive: 'Live talk (a call)',
    mateFacts: 'What I know about you',
    mateYoung: 'Young companions',
    mateElders: 'Older companions',
    mateTopicAsk: 'Which question shall we talk about?',
    mateDebateAsk: 'What shall we debate?',
    mateToday: 'question of the day',
    mateMore: 'Others',
    mateOwn: 'My own topic',
    mateOwnAsk: 'Write your topic in one sentence.',
    mateSideAsk: 'Which side are you on? I will defend the other one.',
    mateFor: 'For',
    mateAgainst: 'Against',
    mateChange: 'Another topic',
    mateBack: 'Back to English',
    mateEnglish: 'In English',
    mateEnd: 'Finish',
    mateLearned: 'Remembered',
    mateForget: 'Forget',
    mateForgotten: 'Forgotten.',
    mateFactsEmpty: 'Nothing yet. I remember what you tell me yourself.',
    mateFactsAsk: 'What I know about you. Press a number to make me forget it.',
    mateForgetAll: 'Forget everything',
    mateForgetAsk: 'This cannot be undone. Forget everything?',
    mateForgetSure: 'Yes, forget',
    mateLimit:
      'Today’s free talk in Uzbek is used up, we go on tomorrow. To talk in English, press /talk',
    mateWrite: 'I could not understand your voice right now. Please write it.',
    mateScore: 'Your result in the debate',
    mateArgument: 'Reasons',
    mateProof: 'Examples and facts',
    mateAnswering: 'Answering objections',
    mateManner: 'Manner',
    mateBest: 'Your strongest point',
    mateWeak: 'The weak spot',
    mateStronger: 'It could have been said better',
    mateView: 'Your view',
    mateThink: 'To think about',
    mateToEnglish: 'Talk about this in English',
    commands: {
      talk: 'New talk',
      suhbatdosh: 'Companion: talks and debates in Uzbek',
      partner: 'Choose a partner',
      how: 'How do I say…?',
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

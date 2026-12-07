import type { UiLang } from '../types.ts';

export interface TranslationPack {
  slogan: string;
  navXray: string;
  navPhonetics: string;
  navRoleplay: string;
  quotaTestsLeft: string;
  quotaVoiceLeft: string;
  proBadge: string;
  proCta: string;
  xrayTitle: string;
  xraySubtitle: string;
  stepLabel: string;
  listenNative: string;
  startRecord: string;
  stopAnalyze: string;
  recordingHint: string;
  analyzingHint: string;
  resultIntelligibility: string;
  resultCefr: string;
  resultInfluence: string;
  tapWordHint: string;
  weakSoundsTitle: string;
  createStoryCard: string;
  newTestBtn: string;
  storyHeadline: string;
  storySubline: (pct: number) => string;
  storyDownload: string;
  storyShareTg: string;
  storyCopyCaption: string;
  copiedOk: string;
  closeBtn: string;
  phoneticsTitle: string;
  phoneticsSubtitle: string;
  commonMistakeLabel: string;
  examplesLabel: string;
  listenExample: string;
  attemptsLabel: string;
  roleplayTitle: string;
  roleplaySubtitle: string;
  allFilter: string;
  freeTag: string;
  proTag: string;
  startScenario: string;
  backToList: string;
  sendMessage: string;
  inputPlaceholder: string;
  showHints: string;
  hideHints: string;
  hintEasy: string;
  hintMedium: string;
  hintNative: string;
  waitlistTitle: string;
  waitlistSubtitle: string;
  waitlistAction: string;
  waitlistSuccess: (count: number, target: number) => string;
  quotaReachedTitle: string;
  quotaReachedBody: string;
  micPermissionErr: string;
}

export const LANG_LABELS: Record<UiLang, string> = {
  uz_latn: 'O‘z (Lot)',
  uz_cyrl: 'Ўз (Кир)',
  ru: 'Рус',
  en: 'Eng',
};

export const TRANSLATIONS: Record<UiLang, TranslationPack> = {
  uz_latn: {
    slogan: 'Inglizchada erkin va sof aksentda gapir',
    navXray: 'Aksent Rentgeni',
    navPhonetics: '12 Qoida',
    navRoleplay: 'Roleplay',
    quotaTestsLeft: 'Test:',
    quotaVoiceLeft: 'Suhbat:',
    proBadge: 'PRO',
    proCta: 'Pro Obuna',
    xrayTitle: '60 Soniyalik Aksent Rentgeni',
    xraySubtitle: 'Quyidagi gapni ovoz chiqarib o‘qing va 12 ta o‘zbekcha talaffuz xatosini darhol aniqlang.',
    stepLabel: 'Gap',
    listenNative: 'Native namunani eshitish',
    startRecord: 'Mikrofonni yoqish va o‘qish',
    stopAnalyze: 'To‘xtatish va tahlil qilish',
    recordingHint: 'Gapiring... Aniq va tabiiy ohangda o‘qing',
    analyzingHint: 'AI akustik fonetika tahlili bajarilmoqda...',
    resultIntelligibility: 'Tushunarlilik',
    resultCefr: 'Taxminiy daraja',
    resultInfluence: 'Aksent ta’siri',
    tapWordHint: 'Qizil yoki sariq so‘z ustiga bosib aniq artikulyatsiya izohini ko‘ring:',
    weakSoundsTitle: 'Eng zaif tovushlar (Top-3 fokus)',
    createStoryCard: '9:16 Stories Kartasi Yaratish',
    newTestBtn: 'Boshqa gapni sinash',
    storyHeadline: 'MENING INGLIZCHA AKSENTIM',
    storySubline: (pct) => `Mening inglizcha aksentim ${pct}% chiqdi — seniki necha foiz? @tiloraAi_bot`,
    storyDownload: 'PNG Yuklab Olish (9:16)',
    storyShareTg: 'Telegramda Ulashish',
    storyCopyCaption: 'Matnni nusxalash',
    copiedOk: 'Nusxalandi!',
    closeBtn: 'Yopish',
    phoneticsTitle: 'Top-12 O‘zbekcha L1 Fonetik Bazasi',
    phoneticsSubtitle: 'O‘zbek tilidan inglizchaga o‘tadigan eng ko‘p uchraydigan 12 ta talaffuz xatosi va yechimlari.',
    commonMistakeLabel: 'Ko‘p uchraydigan xato:',
    examplesLabel: 'Misollar:',
    listenExample: 'Eshitish',
    attemptsLabel: 'Natija:',
    roleplayTitle: 'Imtihon va Real Ssenariylar',
    roleplaySubtitle: 'DTM B2/C1, IELTS, AQSh Dispatch, Elchixona viza va IT suhbat simulyatori.',
    allFilter: 'Barchasi',
    freeTag: 'Bepul',
    proTag: 'PRO',
    startScenario: 'Mashqni boshlash',
    backToList: 'Ssenariylarga qaytish',
    sendMessage: 'Yuborish',
    inputPlaceholder: 'Inglizcha javobingizni yozing...',
    showHints: '3 darajali Hintlarni ko‘rish',
    hideHints: 'Hintlarni yashirish',
    hintEasy: 'Oson',
    hintMedium: 'O‘rta',
    hintNative: 'Native',
    waitlistTitle: 'Tilora Pro — Erta Kirish Ro‘yxati',
    waitlistSubtitle: 'Cheksiz 12-xato tahlili, 35+ ssenariy, DTM/IELTS Mock imtihonlar va US/UK ovozlar.',
    waitlistAction: 'Navbatga yozilish (Waitlist)',
    waitlistSuccess: (c, t) => `Siz ro‘yxatga qo‘shildingiz! Jami kutayotganlar: ${c}/${t}. Payme/Click ishga tushishi bilan xabar beramiz.`,
    quotaReachedTitle: 'Kunlik bepul limit tugadi',
    quotaReachedBody: 'Bepul tarifda kuniga 1 ta aksent testi va 180 soniya suhbat ajratilgan. Cheksiz kirish uchun Pro ro‘yxatiga yoziling.',
    micPermissionErr: 'Mikrofonga ruxsat berilmadi. Telegram sozlamalaridan mikrofon ruxsatini yoqing.',
  },
  uz_cyrl: {
    slogan: 'Инглизчада эркин ва соф акцентда гапир',
    navXray: 'Акцент Рентгени',
    navPhonetics: '12 Қоида',
    navRoleplay: 'Ролплей',
    quotaTestsLeft: 'Тест:',
    quotaVoiceLeft: 'Суҳбат:',
    proBadge: 'PRO',
    proCta: 'Pro Обуна',
    xrayTitle: '60 Сониялик Акцент Рентгени',
    xraySubtitle: 'Қуйидаги гапни овоз чиқариб ўқинг ва 12 та ўзбекча талаффуз хатосини дарҳол аниқланг.',
    stepLabel: 'Гап',
    listenNative: 'Native намунани эшитиш',
    startRecord: 'Микрофонни ёқиш ва ўқиш',
    stopAnalyze: 'Тўхтатиш ва таҳлил қилиш',
    recordingHint: 'Гапиринг... Аниқ ва табиий оҳангда ўқинг',
    analyzingHint: 'AI акустик фонетика таҳлили бажарилмоқда...',
    resultIntelligibility: 'Тушунарлилик',
    resultCefr: 'Тахминий даража',
    resultInfluence: 'Акцент таъсири',
    tapWordHint: 'Қизил ёки сариқ сўз устига босиб аниқ артикуляция изоҳини кўринг:',
    weakSoundsTitle: 'Энг заиф товушлар (Топ-3 фокус)',
    createStoryCard: '9:16 Stories Картаси Яратиш',
    newTestBtn: 'Бошқа гапни синаш',
    storyHeadline: 'МЕНИНГ ИНГЛИЗЧА АКЦЕНТИМ',
    storySubline: (pct) => `Менинг инглизча акцентим ${pct}% чиқди — сеники неча фоиз? @tiloraAi_bot`,
    storyDownload: 'PNG Юклаб Олиш (9:16)',
    storyShareTg: 'Телеграмда Улашиш',
    storyCopyCaption: 'Матнни нусхалаш',
    copiedOk: 'Нусхаланди!',
    closeBtn: 'Ёпиш',
    phoneticsTitle: 'Топ-12 Ўзбекча L1 Фонетик Базаси',
    phoneticsSubtitle: 'Ўзбек тилидан инглизчага ўтадиган энг кўп учрайдиган 12 та талаффуз хатоси ва ечимлари.',
    commonMistakeLabel: 'Кўп учрайдиган хато:',
    examplesLabel: 'Мисоллар:',
    listenExample: 'Эшитиш',
    attemptsLabel: 'Натижа:',
    roleplayTitle: 'Имтиҳон ва Реал Сценарийлар',
    roleplaySubtitle: 'ДТМ B2/C1, IELTS, АҚШ Dispatch, Элчихона виза ва IT суҳбат симулятори.',
    allFilter: 'Барчаси',
    freeTag: 'Бепул',
    proTag: 'PRO',
    startScenario: 'Машқни бошлаш',
    backToList: 'Сценарийларга қайтиш',
    sendMessage: 'Юбориш',
    inputPlaceholder: 'Инглизча жавобингизни ёзинг...',
    showHints: '3 даражали Ҳинтларни кўриш',
    hideHints: 'Ҳинтларни яшириш',
    hintEasy: 'Осон',
    hintMedium: 'Ўрта',
    hintNative: 'Native',
    waitlistTitle: 'Tilora Pro — Эрта Кириш Рўйхати',
    waitlistSubtitle: 'Чексиз 12-хато таҳлили, 35+ сценарий, ДТМ/IELTS Mock имтиҳонлар ва US/UK овозлар.',
    waitlistAction: 'Навбатга ёзилиш (Waitlist)',
    waitlistSuccess: (c, t) => `Сиз рўйхатга қўшилдингиз! Жами кутаётганлар: ${c}/${t}. Payme/Click ишга тушиши билан хабар берамиз.`,
    quotaReachedTitle: 'Кунлик бепул лимит тугади',
    quotaReachedBody: 'Бепул тарифда кунига 1 та акцент тести ва 180 сония суҳбат ажратилган. Чексиз кириш учун Pro рўйхатига ёзилинг.',
    micPermissionErr: 'Микрофонга рухсат берилмади. Телеграм созламаларидан микрофон рухсатини ёқинг.',
  },
  ru: {
    slogan: 'Чистый английский акцент с AI',
    navXray: 'Рентген акцента',
    navPhonetics: '12 правил',
    navRoleplay: 'Ролплей',
    quotaTestsLeft: 'Тест:',
    quotaVoiceLeft: 'Речь:',
    proBadge: 'PRO',
    proCta: 'Pro Доступ',
    xrayTitle: '60-секундный Рентген Акцента',
    xraySubtitle: 'Прочитайте фразу вслух и получите мгновенный разбор 12 типичных ошибок узбекского и русского акцента.',
    stepLabel: 'Фраза',
    listenNative: 'Послушать образец',
    startRecord: 'Записать голос',
    stopAnalyze: 'Остановить и проверить',
    recordingHint: 'Говорите... Читайте чётко и естественно',
    analyzingHint: 'AI выполняет акустический разбор произношения...',
    resultIntelligibility: 'Понятность',
    resultCefr: 'Уровень',
    resultInfluence: 'Влияние акцента',
    tapWordHint: 'Нажмите на красное или жёлтое слово для подсказки по артикуляции:',
    weakSoundsTitle: 'Топ-3 звука для улучшения',
    createStoryCard: 'Создать 9:16 Stories карту',
    newTestBtn: 'Другая фраза',
    storyHeadline: 'МОЙ АНГЛИЙСКИЙ АКЦЕНТ',
    storySubline: (pct) => `Мой английский акцент — ${pct}%! А сколько у тебя? @tiloraAi_bot`,
    storyDownload: 'Скачать PNG (9:16)',
    storyShareTg: 'Поделиться в Telegram',
    storyCopyCaption: 'Скопировать текст',
    copiedOk: 'Скопировано!',
    closeBtn: 'Закрыть',
    phoneticsTitle: 'Топ-12 Фонетических Правил',
    phoneticsSubtitle: 'Самые частые интерференционные ошибки и точная постановка языка и губ.',
    commonMistakeLabel: 'Частая ошибка:',
    examplesLabel: 'Примеры:',
    listenExample: 'Слушать',
    attemptsLabel: 'Балл:',
    roleplayTitle: 'Экзамены и Ролевые Сценарии',
    roleplaySubtitle: 'ДТМ B2/C1, IELTS Speaking, US Dispatch, виза США и IT-собеседования.',
    allFilter: 'Все',
    freeTag: 'Бесплатно',
    proTag: 'PRO',
    startScenario: 'Начать диалог',
    backToList: 'К сценариям',
    sendMessage: 'Отправить',
    inputPlaceholder: 'Напишите ваш ответ на английском...',
    showHints: 'Показать 3 уровня подсказок',
    hideHints: 'Скрыть подсказки',
    hintEasy: 'Простой',
    hintMedium: 'Средний',
    hintNative: 'Native',
    waitlistTitle: 'Tilora Pro — Лист Ожидания',
    waitlistSubtitle: 'Безлимитный разбор 12 звуков, 35+ сценариев, Mock-экзамены IELTS/ДТМ и US/UK голоса.',
    waitlistAction: 'Записаться в Waitlist',
    waitlistSuccess: (c, t) => `Вы в списке! Всего заявок: ${c}/${t}. Мы сообщим, как только откроется оплата Payme/Click.`,
    quotaReachedTitle: 'Дневной лимит исчерпан',
    quotaReachedBody: 'На бесплатном тарифе доступно 1 тест акцента и 180 сек диалога в день. Запишитесь в Pro Waitlist.',
    micPermissionErr: 'Нет доступа к микрофону. Разрешите микрофон в настройках Telegram.',
  },
  en: {
    slogan: 'Find your true English voice',
    navXray: 'Accent X-Ray',
    navPhonetics: '12 Rules',
    navRoleplay: 'Roleplay',
    quotaTestsLeft: 'Test:',
    quotaVoiceLeft: 'Voice:',
    proBadge: 'PRO',
    proCta: 'Get Pro',
    xrayTitle: '60-Second Accent X-Ray',
    xraySubtitle: 'Read the sentence aloud to diagnose Uzbek L1 interference across 12 key phonetic targets.',
    stepLabel: 'Prompt',
    listenNative: 'Hear Native Sample',
    startRecord: 'Record Voice',
    stopAnalyze: 'Stop & Analyze',
    recordingHint: 'Speak now... Read naturally and clearly',
    analyzingHint: 'Running acoustic phonetic analysis...',
    resultIntelligibility: 'Intelligibility',
    resultCefr: 'Estimated CEFR',
    resultInfluence: 'Accent Influence',
    tapWordHint: 'Tap any red or yellow word to inspect its tongue & lip coaching tip:',
    weakSoundsTitle: 'Top-3 Focus Sounds',
    createStoryCard: 'Generate 9:16 Stories Card',
    newTestBtn: 'Try Another Sentence',
    storyHeadline: 'MY ENGLISH ACCENT SCORE',
    storySubline: (pct) => `My English accent scored ${pct}% — what is yours? @tiloraAi_bot`,
    storyDownload: 'Download PNG (9:16)',
    storyShareTg: 'Share on Telegram',
    storyCopyCaption: 'Copy Caption',
    copiedOk: 'Copied!',
    closeBtn: 'Close',
    phoneticsTitle: 'Top-12 Uzbek L1 Phonetics Guide',
    phoneticsSubtitle: 'Targeted tongue, lip, and stress drills built specifically for Uzbek and Russian speakers.',
    commonMistakeLabel: 'Typical error:',
    examplesLabel: 'Examples:',
    listenExample: 'Listen',
    attemptsLabel: 'Avg:',
    roleplayTitle: 'Exam & Real-World Roleplay',
    roleplaySubtitle: 'DTM B2/C1, IELTS Speaking, US Freight Dispatch, US Visa & Tech Interviews.',
    allFilter: 'All',
    freeTag: 'Free',
    proTag: 'PRO',
    startScenario: 'Start Practice',
    backToList: 'All Scenarios',
    sendMessage: 'Send',
    inputPlaceholder: 'Type your English response...',
    showHints: 'Show 3-Level Hints',
    hideHints: 'Hide Hints',
    hintEasy: 'Easy',
    hintMedium: 'Medium',
    hintNative: 'Native',
    waitlistTitle: 'Tilora Pro — Early Access Waitlist',
    waitlistSubtitle: 'Unlimited 12-rule accent coaching, 35+ scenarios, IELTS/DTM mocks & US/UK voices.',
    waitlistAction: 'Join Pro Waitlist',
    waitlistSuccess: (c, t) => `You are on the list! Waitlist count: ${c}/${t}. We will notify you once Payme/Click opens.`,
    quotaReachedTitle: 'Daily Free Quota Reached',
    quotaReachedBody: 'Free beta includes 1 accent test and 180s speaking per day. Join the Pro waitlist for unlimited practice.',
    micPermissionErr: 'Microphone access denied. Please allow microphone permissions in Telegram.',
  },
};

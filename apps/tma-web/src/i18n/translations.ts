import type { UiLang } from '../types.ts';

export interface TranslationPack {
  slogan: string;
  navLiveCoach: string;
  navVocab: string;
  navXray: string;
  navPhonetics: string;
  navRoleplay: string;
  vocabTitle: string;
  vocabSubtitle: string;
  vocabTopicPlaceholder: string;
  vocabGenerateBtn: string;
  vocabFilterToday: string;
  vocabFilterDue: string;
  vocabFilterAll: string;
  vocabFilterMastered: string;
  vocabSm2Hard: string;
  vocabSm2Good: string;
  vocabSm2Easy: string;
  vocabSm2DueBadge: string;
  vocabSm2DaysShort: (days: number) => string;
  vocabSm2EmptyDue: string;
  vocabChatReusesLabel: string;
  vocabOpenTenSentences: string;
  vocabHideSentences: string;
  vocabTenSentencesTitle: string;
  vocabPracticeInChat: string;
  vocabMarkMastered: string;
  vocabMarkLearning: string;
  vocabStatusNew: string;
  vocabStatusLearning: string;
  vocabStatusMastered: string;
  liveTargetVocabTitle: string;
  liveVocabUsedBanner: string;
  liveMemoryActiveLabel: string;
  memoryTitle: string;
  memoryRefreshBtn: string;
  memoryFactsLabel: string;
  memoryStrengthsLabel: string;
  memoryWeaknessesLabel: string;
  memoryFocusLabel: string;
  liveTitle: string;
  liveSubtitle: string;
  liveStartOrb: string;
  liveStopOrb: string;
  liveListening: string;
  liveSpeechDetected: string;
  liveThinking: string;
  livePlayingUz: string;
  livePlayingEn: string;
  liveSendNow: string;
  liveHeardLabel: string;
  liveReplayUz: string;
  liveReplayEn: string;
  liveFreeSpeechOpt: string;
  liveOptInDataset: string;
  liveCustomContextPlaceholder: string;
  liveBetterVariant: string;
  liveRepairTitle: string;
  liveSkipRepair: string;
  liveFixedBanner: string;
  livePartnerLabel: string;
  liveNextIdeasTitle: string;
  livePinpointTitle: string;
  liveAltVariantsTitle: string;
  liveResetChat: string;
  liveSavedChats: string;
  liveContinueChat: string;
  liveNoSavedChats: string;
  liveTurnsSuffix: string;
  liveTextPlaceholder: string;
  liveIdeaSendBtn: string;
  liveSpaceHint: string;
  liveLevelUpBanner: (prev: string, next: string) => string;
  accountTitle: string;
  accountTabProfile: string;
  accountTabLogin: string;
  accountTabRegister: string;
  accountAvatarUpload: string;
  accountAvatarRemove: string;
  accountDisplayName: string;
  accountUsername: string;
  accountEmailOptional: string;
  accountPassword: string;
  accountGoalLabel: string;
  accountStreakLabel: string;
  streakDays: (count: number) => string;
  accountSaveBtn: string;
  accountSavedOk: string;
  accountSignInBtn: string;
  accountCreateBtn: string;
  accountSwitchBtn: string;
  accountLevelTitle: string;
  accountCefrNext: (next: string, pts: number) => string;
  accountCefrMax: string;
  accountAvgIntell: string;
  accountSessionsCount: string;
  accountWeakPhonemes: string;
  accountProActive: string;
  accountFreePlan: string;
  ctxDaily: string;
  ctxIntro: string;
  ctxWorkIt: string;
  ctxTravel: string;
  ctxDispatch: string;
  ctxExam: string;
  quotaTestsLeft: string;
  quotaVoiceLeft: string;
  proBadge: string;
  proCta: string;
  themeDarkLabel: string;
  themeLightLabel: string;
  xrayTitle: string;
  xraySubtitle: string;
  stepLabel: string;
  listenNative: string;
  compareVoiceTitle: string;
  playMyVoice: string;
  nativeNormalBtn: string;
  nativeSlowBtn: string;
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
  quotaTextReachedBody: string;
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
    navLiveCoach: 'Ovozli AI',
    navVocab: 'So‘zlar',
    navXray: 'Rentgen',
    navPhonetics: '12 Qoida',
    navRoleplay: 'Roleplay',
    vocabTitle: 'Kunlik 10 Ta Yangi So‘z & 10 Ta Gap',
    vocabSubtitle: 'Darajangiz va maqsadingizga mos kunlik 10 ta so‘z. O‘rganilgan so‘zlar chatda ham faol ishlatiladi.',
    vocabTopicPlaceholder: 'Mavzu yozing (masalan: IT, restoran, sayohat...)',
    vocabGenerateBtn: '+ Yangi 10 ta so‘z',
    vocabFilterToday: 'Bugun',
    vocabFilterDue: 'Bugun takrorlash',
    vocabFilterAll: 'Hammasi',
    vocabFilterMastered: 'Yodlangan',
    vocabSm2Hard: 'Qiyin',
    vocabSm2Good: 'O‘rta',
    vocabSm2Easy: 'Oson',
    vocabSm2DueBadge: 'Bugun takror',
    vocabSm2DaysShort: (days) => `${days} kun`,
    vocabSm2EmptyDue: 'Bugun takrorlanadigan barcha so‘zlar ko‘rib chiqildi!',
    vocabChatReusesLabel: 'Chatda ishlatildi:',
    vocabOpenTenSentences: '10 ta gap tuzish / ko‘rish',
    vocabHideSentences: 'Gaplarni yopish',
    vocabTenSentencesTitle: 'So‘zga mos 10 ta real gap:',
    vocabPracticeInChat: 'Ovozli AI da mashq →',
    vocabMarkMastered: '✓ Yodladim',
    vocabMarkLearning: 'Takrorlash',
    vocabStatusNew: 'Yangi',
    vocabStatusLearning: 'O‘rganilmoqda',
    vocabStatusMastered: 'Yodlandi',
    liveTargetVocabTitle: 'Suhbatda ishlatish uchun so‘zlaringiz:',
    liveVocabUsedBanner: 'Yangi o‘rgangan so‘z chatda ishlatildi (+6 XP):',
    liveMemoryActiveLabel: 'AI Xotira (eslab qolgan):',
    memoryTitle: 'Shaxsiy AI Tahlil va Xotira',
    memoryRefreshBtn: 'AI Tahlilni yangilash',
    memoryFactsLabel: 'Eslab qolingan ma’lumotlar',
    memoryStrengthsLabel: 'Kuchli tomonlar',
    memoryWeaknessesLabel: 'Fokus (tuzatish)',
    memoryFocusLabel: 'Keyingi tavsiyalar',
    liveTitle: 'Jonli Ovozli Murabbiy (Real-Time)',
    liveSubtitle: 'Inglizcha gapiring — AI xatongizni o‘zbekcha ovozda tahlil qilib, to‘g‘ri talaffuzni aytib beradi.',
    liveStartOrb: 'Jonli Suhbatni Yoqish',
    liveStopOrb: 'Mikrofonni O‘chirish',
    liveListening: 'Eshityapman... Inglizcha gapiring (tugatsangiz o‘zi yuboradi)',
    liveSpeechDetected: 'Ovoz aniqlandi! Gapirishda davom eting...',
    liveThinking: 'Akustik tahlil va o‘zbekcha ovoz tayyorlanmoqda...',
    livePlayingUz: 'O‘zbekcha tahlil aytilmoqda...',
    livePlayingEn: 'To‘g‘ri inglizcha talaffuz namunasi...',
    liveSendNow: 'Hozir yuborish',
    liveHeardLabel: 'Eshitilgan nutq:',
    liveReplayUz: 'O‘zbekcha izohni qayta eshitish',
    liveReplayEn: 'To‘g‘ri inglizcha talaffuzni eshitish',
    liveFreeSpeechOpt: 'Erkin suhbat (AI bilan muloqot)',
    liveOptInDataset: 'O‘zbek aksentini o‘qitish uchun anonim ovoz hissasiga roziman',
    liveCustomContextPlaceholder: 'Vaziyatni yozing (masalan: o‘zimni tanishtirish, kafe, do‘stlar bilan...)',
    liveBetterVariant: 'Yaxshiroq tabiiy variant (O‘sish):',
    liveRepairTitle: 'Xatoni tuzatib qayta ayting (so‘ng suhbat davom etadi):',
    liveSkipRepair: 'O‘tkazib yuborish →',
    liveFixedBanner: '✓ To‘g‘rilandi! Suhbat davom etdi',
    livePartnerLabel: 'AI Suhbatdosh:',
    liveNextIdeasTitle: 'Suhbatni davom ettirish g‘oyalari (eshtib takrorlang):',
    livePinpointTitle: 'So‘zdagi aniq xato qismi va tuzatish:',
    liveAltVariantsTitle: 'Yangi tabiiy variantlar (O‘sish):',
    liveResetChat: 'Yangi suhbat',
    liveSavedChats: 'Saqlangan suhbatlar',
    liveContinueChat: 'Davom ettirish',
    liveNoSavedChats: 'Hozircha saqlangan suhbatlar yo‘q — gapirishni boshlang, avtomatik saqlanadi.',
    liveTurnsSuffix: 'xabar',
    liveTextPlaceholder: 'Mikrofonsiz ham inglizcha yozib yuboring...',
    liveIdeaSendBtn: 'Yuborish →',
    liveSpaceHint: 'PC: Space — ovoz yozish / yuborish · Esc — to‘xtatish',
    liveLevelUpBanner: (prev, next) => `🚀 Suhbatlar asosida taxminiy darajangiz oshdi: ${prev} → ${next}!`,
    accountTitle: 'Akkaunt va CEFR Daraja',
    accountTabProfile: 'Profil',
    accountTabLogin: 'Kirish',
    accountTabRegister: 'Ro‘yxatdan o‘tish',
    accountAvatarUpload: 'Rasmni almashtirish',
    accountAvatarRemove: 'Rasmni o‘chirish',
    accountDisplayName: 'Ismingiz',
    accountUsername: 'Username (login)',
    accountEmailOptional: 'Email (ixtiyoriy)',
    accountPassword: 'Parol (kamida 6 belgi)',
    accountGoalLabel: 'Maqsad',
    accountStreakLabel: 'Kunlik streak',
    streakDays: (count) => `${count} kun`,
    accountSaveBtn: 'Profilni saqlash',
    accountSavedOk: 'Profil va rasm saqlandi!',
    accountSignInBtn: 'Akkauntga kirish',
    accountCreateBtn: 'Yangi akkaunt yaratish',
    accountSwitchBtn: 'Boshqa akkauntga kirish / Yaratish',
    accountLevelTitle: 'Suhbatlardan aniqlangan CEFR darajasi',
    accountCefrNext: (next, pts) => `${next} darajasigacha yana ${pts} ball`,
    accountCefrMax: 'Maksimal C2 darajaga yetdingiz!',
    accountAvgIntell: 'O‘rtacha aniqlik',
    accountSessionsCount: 'Suhbatlar',
    accountWeakPhonemes: 'Tovushlar rivoji (Top-12)',
    accountProActive: 'PRO Obuna faol ∞',
    accountFreePlan: 'Bepul tarif',
    ctxDaily: 'Kundalik hayot',
    ctxIntro: 'Tanishish',
    ctxWorkIt: 'Ish & IT',
    ctxTravel: 'Sayohat / Viza',
    ctxDispatch: 'US Dispatch',
    ctxExam: 'IELTS / DTM',
    quotaTestsLeft: 'Test:',
    quotaVoiceLeft: 'Suhbat:',
    proBadge: 'PRO',
    proCta: 'Pro Obuna',
    themeDarkLabel: 'Tungi rejim (Dark)',
    themeLightLabel: 'Kunduzgi rejim (Light)',
    xrayTitle: '60 Soniyalik Aksent Rentgeni',
    xraySubtitle: 'Quyidagi gapni ovoz chiqarib o‘qing va 12 ta o‘zbekcha talaffuz xatosini darhol aniqlang.',
    stepLabel: 'Gap',
    listenNative: 'Native namunani eshitish',
    compareVoiceTitle: 'Mening ovozimga qiyos',
    playMyVoice: 'Mening ovozim',
    nativeNormalBtn: 'Native (1.0x)',
    nativeSlowBtn: 'Sekin (0.75x)',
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
    quotaTextReachedBody: 'Bugungi bepul matnli suhbatlar tugadi. Ertaga davom eting yoki Pro ro‘yxatiga yoziling.',
    micPermissionErr: 'Mikrofonga ruxsat berilmadi. Telegram sozlamalaridan mikrofon ruxsatini yoqing.',
  },
  uz_cyrl: {
    slogan: 'Инглизчада эркин ва соф акцентда гапир',
    navLiveCoach: 'Овозли AI',
    navVocab: 'Сўзлар',
    navXray: 'Рентген',
    navPhonetics: '12 Қоида',
    navRoleplay: 'Ролплей',
    vocabTitle: 'Кунлик 10 Та Янги Сўз & 10 Та Гап',
    vocabSubtitle: 'Даражангиз ва мақсадингизга мос кунлик 10 та сўз. Ўрганилган сўзлар чатда ҳам фаол ишлатилади.',
    vocabTopicPlaceholder: 'Мавзу ёзинг (масалан: IT, саёҳат, иш...)',
    vocabGenerateBtn: '+ Янги 10 та сўз',
    vocabFilterToday: 'Бугун',
    vocabFilterDue: 'Бугун такрорлаш',
    vocabFilterAll: 'Ҳаммаси',
    vocabFilterMastered: 'Ёдланган',
    vocabSm2Hard: 'Қийин',
    vocabSm2Good: 'Ўрта',
    vocabSm2Easy: 'Осон',
    vocabSm2DueBadge: 'Бугун такрор',
    vocabSm2DaysShort: (days) => `${days} кун`,
    vocabSm2EmptyDue: 'Бугун такрорланадиган барча сўзлар кўриб чиқилди!',
    vocabChatReusesLabel: 'Чатда ишлатилди:',
    vocabOpenTenSentences: '10 та гап тузиш / кўриш',
    vocabHideSentences: 'Гапларни ёпиш',
    vocabTenSentencesTitle: 'Сўзга мос 10 та реал гап:',
    vocabPracticeInChat: 'Овозли AI да машқ →',
    vocabMarkMastered: '✓ Ёдладим',
    vocabMarkLearning: 'Такрорлаш',
    vocabStatusNew: 'Янги',
    vocabStatusLearning: 'Ўрганилмоқда',
    vocabStatusMastered: 'Ёдланди',
    liveTargetVocabTitle: 'Суҳбатда ишлатиш учун сўзларингиз:',
    liveVocabUsedBanner: 'Янги ўрганган сўз чатда ишлатилди (+6 XP):',
    liveMemoryActiveLabel: 'AI Хотира (эслаб қолган):',
    memoryTitle: 'Шахсий AI Таҳлил ва Хотира',
    memoryRefreshBtn: 'AI Таҳлилни янгилаш',
    memoryFactsLabel: 'Эслаб қолинган маълумотлар',
    memoryStrengthsLabel: 'Кучли томонлар',
    memoryWeaknessesLabel: 'Фокус (тузатиш)',
    memoryFocusLabel: 'Кейинги тавсиялар',
    liveTitle: 'Жонли Овозли Мураббий (Real-Time)',
    liveSubtitle: 'Инглизча гапиринг — AI хатонгизни ўзбекча овоздa таҳлил қилиб, тўғри талаффузни айтиб беради.',
    liveStartOrb: 'Жонли Суҳбатни Ёқиш',
    liveStopOrb: 'Микрофонни Ўчириш',
    liveListening: 'Эшитяпман... Инглизча гапиринг',
    liveSpeechDetected: 'Овоз аниқланди! Давом этинг...',
    liveThinking: 'Акустик таҳлил ва ўзбекча овоз тайёрланмоқда...',
    livePlayingUz: 'Ўзбекча таҳлил айтилмоқда...',
    livePlayingEn: 'Тўғри инглизча талаффуз намунаси...',
    liveSendNow: 'Ҳозир юбориш',
    liveHeardLabel: 'Эшитилган нутқ:',
    liveReplayUz: 'Ўзбекча изоҳни эшитиш',
    liveReplayEn: 'Инглизча намунани эшитиш',
    liveFreeSpeechOpt: 'Эркин суҳбат (AI билан мулоқот)',
    liveOptInDataset: 'Ўзбек акцентини ўқитиш учун аноним овоз ҳиссасига розиман',
    liveCustomContextPlaceholder: 'Вазиятни ёзинг (масалан: ўзимни таништириш, дўстлар билан...)',
    liveBetterVariant: 'Яхшироқ табиий вариант (Ўсиш):',
    liveRepairTitle: 'Хатони тузатиб қайта айтинг (сўнг суҳбат давом этади):',
    liveSkipRepair: 'Ўтказиб юбориш →',
    liveFixedBanner: '✓ Тўғриланди! Суҳбат давом этди',
    livePartnerLabel: 'AI Суҳбатдош:',
    liveNextIdeasTitle: 'Суҳбатни давом эттириш ғоялари:',
    livePinpointTitle: 'Сўздаги аниқ хато қисми ва тузатиш:',
    liveAltVariantsTitle: 'Янги табиий вариантлар (Ўсиш):',
    liveResetChat: 'Янги суҳбат',
    liveSavedChats: 'Сақланган суҳбатлар',
    liveContinueChat: 'Давом эттириш',
    liveNoSavedChats: 'Ҳозирча сақланган суҳбатлар йўқ — гапиришни бошланг, автоматик сақланади.',
    liveTurnsSuffix: 'хабар',
    liveTextPlaceholder: 'Микрофонсиз ҳам инглизча ёзиб юборинг...',
    liveIdeaSendBtn: 'Юбориш →',
    liveSpaceHint: 'PC: Space — овоз ёзиш / юбориш · Esc — тўхтатиш',
    liveLevelUpBanner: (prev, next) => `🚀 Суҳбатлар асосида тахминий даражангиз ошди: ${prev} → ${next}!`,
    accountTitle: 'Аккаунт ва CEFR Даража',
    accountTabProfile: 'Профил',
    accountTabLogin: 'Кириш',
    accountTabRegister: 'Рўйхатдан ўтиш',
    accountAvatarUpload: 'Расмни алмаштириш',
    accountAvatarRemove: 'Расмни ўчириш',
    accountDisplayName: 'Исмингиз',
    accountUsername: 'Username (логин)',
    accountEmailOptional: 'Email (ихтиёрий)',
    accountPassword: 'Парол (камида 6 белги)',
    accountGoalLabel: 'Мақсад',
    accountStreakLabel: 'Кунлик стрик',
    streakDays: (count) => `${count} кун`,
    accountSaveBtn: 'Профилни сақлаш',
    accountSavedOk: 'Профил ва расм сақланди!',
    accountSignInBtn: 'Аккаунтга кириш',
    accountCreateBtn: 'Янги аккаунт яратиш',
    accountSwitchBtn: 'Бошқа аккаунтга кириш / Яратиш',
    accountLevelTitle: 'Суҳбатлардан аниқланган CEFR даражаси',
    accountCefrNext: (next, pts) => `${next} даражасигача яна ${pts} балл`,
    accountCefrMax: 'Максимал C2 даражага етдингиз!',
    accountAvgIntell: 'Ўртача аниқлик',
    accountSessionsCount: 'Суҳбатлар',
    accountWeakPhonemes: 'Товушлар ривожи (Топ-12)',
    accountProActive: 'PRO Обуна фаол ∞',
    accountFreePlan: 'Бепул тариф',
    ctxDaily: 'Кундалик ҳаёт',
    ctxIntro: 'Танишиш',
    ctxWorkIt: 'Иш & IT',
    ctxTravel: 'Саёҳат / Виза',
    ctxDispatch: 'US Dispatch',
    ctxExam: 'IELTS / ДТМ',
    quotaTestsLeft: 'Тест:',
    quotaVoiceLeft: 'Суҳбат:',
    proBadge: 'PRO',
    proCta: 'Pro Обуна',
    themeDarkLabel: 'Тунги режим (Dark)',
    themeLightLabel: 'Кундузги режим (Light)',
    xrayTitle: '60 Сониялик Акцент Рентгени',
    xraySubtitle: 'Қуйидаги гапни овоз чиқариб ўқинг ва 12 та ўзбекча талаффуз хатосини дарҳол аниқланг.',
    stepLabel: 'Гап',
    listenNative: 'Native намунани эшитиш',
    compareVoiceTitle: 'Менинг овозимга қиёс',
    playMyVoice: 'Менинг овозим',
    nativeNormalBtn: 'Native (1.0x)',
    nativeSlowBtn: 'Секин (0.75x)',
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
    quotaTextReachedBody: 'Бугунги бепул матнли суҳбатлар тугади. Эртага давом этинг ёки Pro рўйхатига ёзилинг.',
    micPermissionErr: 'Микрофонга рухсат берилмади. Телеграм созламаларидан микрофон рухсатини ёқинг.',
  },
  ru: {
    slogan: 'Чистый английский акцент с AI',
    navLiveCoach: 'Голос AI',
    navVocab: 'Слова',
    navXray: 'Рентген',
    navPhonetics: '12 правил',
    navRoleplay: 'Ролплей',
    vocabTitle: '10 Новых Слов в День и 10 Предложений',
    vocabSubtitle: 'Подборка под ваш CEFR и цель. Новые слова автоматически закрепляются в диалогах с AI.',
    vocabTopicPlaceholder: 'Тема (например: IT, ресторан, путешествие...)',
    vocabGenerateBtn: '+ Новые 10 слов',
    vocabFilterToday: 'Сегодня',
    vocabFilterDue: 'Повторить сегодня',
    vocabFilterAll: 'Все',
    vocabFilterMastered: 'Выучено',
    vocabSm2Hard: 'Сложно',
    vocabSm2Good: 'Норм',
    vocabSm2Easy: 'Легко',
    vocabSm2DueBadge: 'Пора повторить',
    vocabSm2DaysShort: (days) => `${days} дн.`,
    vocabSm2EmptyDue: 'Все слова на сегодня повторены!',
    vocabChatReusesLabel: 'В диалоге:',
    vocabOpenTenSentences: 'Составить / открыть 10 фраз',
    vocabHideSentences: 'Скрыть фразы',
    vocabTenSentencesTitle: '10 практических предложений:',
    vocabPracticeInChat: 'Тренировать голосом →',
    vocabMarkMastered: '✓ Выучил',
    vocabMarkLearning: 'Повторять',
    vocabStatusNew: 'Новое',
    vocabStatusLearning: 'Изучаю',
    vocabStatusMastered: 'Выучено',
    liveTargetVocabTitle: 'Слова для использования в чате:',
    liveVocabUsedBanner: 'Изученное слово применено в диалоге (+6 XP):',
    liveMemoryActiveLabel: 'Память AI (помнит о вас):',
    memoryTitle: 'Персональный Анализ и Память AI',
    memoryRefreshBtn: 'Обновить анализ AI',
    memoryFactsLabel: 'Запомненные факты',
    memoryStrengthsLabel: 'Сильные стороны',
    memoryWeaknessesLabel: 'Зоны роста',
    memoryFocusLabel: 'Рекомендации',
    liveTitle: 'Живой Голосовой Тренер (Real-Time)',
    liveSubtitle: 'Говорите по-английски — AI голосом разберёт ошибки и покажет правильное произношение.',
    liveStartOrb: 'Включить голосовой режим',
    liveStopOrb: 'Выключить микрофон',
    liveListening: 'Слушаю... Говорите по-английски',
    liveSpeechDetected: 'Речь распознана! Продолжайте...',
    liveThinking: 'Идёт акустический анализ и синтез речи...',
    livePlayingUz: 'Озвучиваю разбор ошибок...',
    livePlayingEn: 'Эталонное английское произношение...',
    liveSendNow: 'Отправить сейчас',
    liveHeardLabel: 'Распознано:',
    liveReplayUz: 'Повторить разбор',
    liveReplayEn: 'Повторить образец',
    liveFreeSpeechOpt: 'Свободный диалог с AI-собеседником',
    liveOptInDataset: 'Разрешаю анонимное использование записи для обучения узбекского акцента',
    liveCustomContextPlaceholder: 'Свой сценарий (например: знакомство, кафе, повседневный диалог...)',
    liveBetterVariant: 'Более естественный вариант (Рост):',
    liveRepairTitle: 'Исправьте и повторите (затем продолжим диалог):',
    liveSkipRepair: 'Пропустить →',
    liveFixedBanner: '✓ Исправлено! Диалог продолжен',
    livePartnerLabel: 'AI Собеседник:',
    liveNextIdeasTitle: 'Идеи, как продолжить ответ:',
    livePinpointTitle: 'Точная часть ошибки в слове и как исправить:',
    liveAltVariantsTitle: 'Новые естественные варианты:',
    liveResetChat: 'Новый диалог',
    liveSavedChats: 'Сохранённые диалоги',
    liveContinueChat: 'Продолжить',
    liveNoSavedChats: 'Пока нет сохранённых диалогов — начните говорить, всё сохранится автоматически.',
    liveTurnsSuffix: 'сообщ.',
    liveTextPlaceholder: 'Напишите по-английски (можно без микрофона)...',
    liveIdeaSendBtn: 'Отправить →',
    liveSpaceHint: 'ПК: Space — запись / отправка · Esc — стоп',
    liveLevelUpBanner: (prev, next) => `🚀 Ваш уровень по диалогам вырос: ${prev} → ${next}!`,
    accountTitle: 'Аккаунт и Уровень CEFR',
    accountTabProfile: 'Профиль',
    accountTabLogin: 'Вход',
    accountTabRegister: 'Регистрация',
    accountAvatarUpload: 'Сменить фото',
    accountAvatarRemove: 'Удалить фото',
    accountDisplayName: 'Имя',
    accountUsername: 'Логин (username)',
    accountEmailOptional: 'Email (необязательно)',
    accountPassword: 'Пароль (от 6 символов)',
    accountGoalLabel: 'Цель',
    accountStreakLabel: 'Серия дней',
    streakDays: (count) => `${count} дн.`,
    accountSaveBtn: 'Сохранить профиль',
    accountSavedOk: 'Профиль и фото сохранены!',
    accountSignInBtn: 'Войти в аккаунт',
    accountCreateBtn: 'Создать аккаунт',
    accountSwitchBtn: 'Сменить или создать аккаунт',
    accountLevelTitle: 'Динамический уровень CEFR по диалогам',
    accountCefrNext: (next, pts) => `До уровня ${next} осталось ${pts} б.`,
    accountCefrMax: 'Достигнут максимальный уровень C2!',
    accountAvgIntell: 'Средняя чёткость',
    accountSessionsCount: 'Диалоги',
    accountWeakPhonemes: 'Прогресс звуков (Топ-12)',
    accountProActive: 'PRO Подписка активна ∞',
    accountFreePlan: 'Бесплатный тариф',
    ctxDaily: 'Повседневная жизнь',
    ctxIntro: 'Знакомство',
    ctxWorkIt: 'Работа / IT',
    ctxTravel: 'Путешествия / Виза',
    ctxDispatch: 'US Dispatch',
    ctxExam: 'IELTS / ДТМ',
    quotaTestsLeft: 'Тест:',
    quotaVoiceLeft: 'Речь:',
    proBadge: 'PRO',
    proCta: 'Pro Доступ',
    themeDarkLabel: 'Тёмная тема',
    themeLightLabel: 'Светлая тема',
    xrayTitle: '60-секундный Рентген Акцента',
    xraySubtitle: 'Прочитайте фразу вслух и получите мгновенный разбор 12 типичных ошибок узбекского и русского акцента.',
    stepLabel: 'Фраза',
    listenNative: 'Послушать образец',
    compareVoiceTitle: 'Сравнить с моим голосом',
    playMyVoice: 'Мой голос',
    nativeNormalBtn: 'Образец (1.0x)',
    nativeSlowBtn: 'Медленно (0.75x)',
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
    quotaTextReachedBody: 'Бесплатные текстовые диалоги на сегодня закончились. Продолжите завтра или запишитесь в Pro Waitlist.',
    micPermissionErr: 'Нет доступа к микрофону. Разрешите микрофон в настройках Telegram.',
  },
  en: {
    slogan: 'Find your true English voice',
    navLiveCoach: 'Voice AI',
    navVocab: 'Vocab',
    navXray: 'X-Ray',
    navPhonetics: '12 Rules',
    navRoleplay: 'Roleplay',
    vocabTitle: 'Daily 10 Words & 10 Context Sentences',
    vocabSubtitle: 'Tailored to your live CEFR level & goal. Newly studied words weave directly into live chat.',
    vocabTopicPlaceholder: 'Custom topic (e.g. software, cafe, travel...)',
    vocabGenerateBtn: '+ 10 New Words',
    vocabFilterToday: 'Today',
    vocabFilterDue: 'Due Today',
    vocabFilterAll: 'All',
    vocabFilterMastered: 'Mastered',
    vocabSm2Hard: 'Hard',
    vocabSm2Good: 'Good',
    vocabSm2Easy: 'Easy',
    vocabSm2DueBadge: 'Due now',
    vocabSm2DaysShort: (days) => `${days}d`,
    vocabSm2EmptyDue: 'All caught up! No cards due for review right now.',
    vocabChatReusesLabel: 'Used in chat:',
    vocabOpenTenSentences: 'Generate / View 10 Sentences',
    vocabHideSentences: 'Hide Sentences',
    vocabTenSentencesTitle: '10 Tailored Practice Sentences:',
    vocabPracticeInChat: 'Speak in Voice AI →',
    vocabMarkMastered: '✓ Mastered',
    vocabMarkLearning: 'Review',
    vocabStatusNew: 'New',
    vocabStatusLearning: 'Learning',
    vocabStatusMastered: 'Mastered',
    liveTargetVocabTitle: 'Target words to weave into chat:',
    liveVocabUsedBanner: 'Learned vocabulary used in chat (+6 XP):',
    liveMemoryActiveLabel: 'AI Memory (remembered profile):',
    memoryTitle: 'Personal AI Analyst & Long-Term Memory',
    memoryRefreshBtn: 'Refresh AI Analysis',
    memoryFactsLabel: 'Remembered facts',
    memoryStrengthsLabel: 'Strengths',
    memoryWeaknessesLabel: 'Focus areas',
    memoryFocusLabel: 'Next focus',
    liveTitle: 'Real-Time Voice Coach (Hands-Free)',
    liveSubtitle: 'Speak English naturally — AI analyzes your accent aloud and demonstrates native pronunciation.',
    liveStartOrb: 'Start Live Voice Session',
    liveStopOrb: 'Stop Microphone',
    liveListening: 'Listening... Speak English (auto-sends on pause)',
    liveSpeechDetected: 'Speech detected! Keep talking...',
    liveThinking: 'Analyzing acoustics & synthesizing dual-voice reply...',
    livePlayingUz: 'Playing spoken coaching feedback...',
    livePlayingEn: 'Playing native pronunciation demo...',
    liveSendNow: 'Send Now',
    liveHeardLabel: 'Heard verbatim:',
    liveReplayUz: 'Replay Coaching',
    liveReplayEn: 'Replay Native Demo',
    liveFreeSpeechOpt: 'Interactive Free Conversation',
    liveOptInDataset: 'Allow anonymous audio contribution to train Uzbek-accent AI',
    liveCustomContextPlaceholder: 'Custom topic (e.g. introducing myself, casual chat at cafe...)',
    liveBetterVariant: 'More Natural Upgrade (Level Up):',
    liveRepairTitle: 'Fix & repeat this phrase (then chat continues):',
    liveSkipRepair: 'Skip retry →',
    liveFixedBanner: '✓ Fixed! Conversation continued',
    livePartnerLabel: 'AI Conversation Partner:',
    liveNextIdeasTitle: 'Ideas to continue speaking:',
    livePinpointTitle: 'Exact Word-Part Fix:',
    liveAltVariantsTitle: 'Fresh Natural Alternatives:',
    liveResetChat: 'New Chat',
    liveSavedChats: 'Saved Chats',
    liveContinueChat: 'Continue',
    liveNoSavedChats: 'No saved conversations yet — start speaking and your chat auto-saves.',
    liveTurnsSuffix: 'turns',
    liveTextPlaceholder: 'Type in English (works without a microphone)...',
    liveIdeaSendBtn: 'Send →',
    liveSpaceHint: 'PC: Space — start / send voice · Esc — stop',
    liveLevelUpBanner: (prev, next) => `🚀 Your speaking level improved from ${prev} → ${next}!`,
    accountTitle: 'Account & CEFR Progress',
    accountTabProfile: 'Profile',
    accountTabLogin: 'Sign In',
    accountTabRegister: 'Sign Up',
    accountAvatarUpload: 'Change Photo',
    accountAvatarRemove: 'Remove Photo',
    accountDisplayName: 'Display Name',
    accountUsername: 'Username',
    accountEmailOptional: 'Email (optional)',
    accountPassword: 'Password (min 6 chars)',
    accountGoalLabel: 'Learning Goal',
    accountStreakLabel: 'Day streak',
    streakDays: (count) => `${count}d`,
    accountSaveBtn: 'Save Profile',
    accountSavedOk: 'Profile & photo saved!',
    accountSignInBtn: 'Sign In',
    accountCreateBtn: 'Create Account',
    accountSwitchBtn: 'Switch or Create Account',
    accountLevelTitle: 'Live CEFR Level From Your Conversations',
    accountCefrNext: (next, pts) => `${pts} pts to reach ${next}`,
    accountCefrMax: 'Maximum C2 level achieved!',
    accountAvgIntell: 'Avg Clarity',
    accountSessionsCount: 'Turns',
    accountWeakPhonemes: 'Sound Mastery (Top-12)',
    accountProActive: 'PRO Plan Active ∞',
    accountFreePlan: 'Free Plan',
    ctxDaily: 'Daily Life',
    ctxIntro: 'Introduce Yourself',
    ctxWorkIt: 'Work & IT',
    ctxTravel: 'Travel / Visa',
    ctxDispatch: 'US Dispatch',
    ctxExam: 'IELTS / DTM',
    quotaTestsLeft: 'Test:',
    quotaVoiceLeft: 'Voice:',
    proBadge: 'PRO',
    proCta: 'Get Pro',
    themeDarkLabel: 'Dark Mode',
    themeLightLabel: 'Light Mode',
    xrayTitle: '60-Second Accent X-Ray',
    xraySubtitle: 'Read the sentence aloud to diagnose Uzbek L1 interference across 12 key phonetic targets.',
    stepLabel: 'Prompt',
    listenNative: 'Hear Native Sample',
    compareVoiceTitle: 'Compare with My Voice',
    playMyVoice: 'My Voice',
    nativeNormalBtn: 'Native (1.0x)',
    nativeSlowBtn: 'Slow (0.75x)',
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
    quotaTextReachedBody: 'You have used today’s free text turns. Continue tomorrow or join the Pro waitlist.',
    micPermissionErr: 'Microphone access denied. Please allow microphone permissions in Telegram.',
  },
};

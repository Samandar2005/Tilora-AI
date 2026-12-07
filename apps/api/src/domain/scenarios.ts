import type { SessionMode } from '@prisma/client';

export interface ScenarioSeedItem {
  slug: string;
  mode: SessionMode;
  cefrTarget: string;
  isFreeTier: boolean;
  sortOrder: number;
  titleJson: {
    uz_latn: string;
    uz_cyrl: string;
    ru: string;
    en: string;
  };
  descriptionJson: {
    uz_latn: string;
    uz_cyrl: string;
    ru: string;
    en: string;
  };
  personaPrompt: string;
  missionTasks: string;
}

/**
 * Curated hyper-localized Uzbekistan scenarios (Section 2.3 & 5.2).
 * Includes 3 Free Tier scenarios + specialized IELTS, DTM C1, US Dispatch, Visa & IT tracks.
 */
export const SCENARIO_SEEDS: readonly ScenarioSeedItem[] = [
  {
    slug: 'ielts-part1-hometown',
    mode: 'IELTS',
    cefrTarget: 'B2',
    isFreeTier: true,
    sortOrder: 1,
    titleJson: {
      uz_latn: 'IELTS Part 1: Shahar va Kundalik Hayot',
      uz_cyrl: 'IELTS Part 1: Шаҳар ва Кундалик Ҳаёт',
      ru: 'IELTS Part 1: Родной город и быт',
      en: 'IELTS Part 1: Hometown & Daily Routine',
    },
    descriptionJson: {
      uz_latn: 'IELTS Speaking Part 1 formatida shaxsiy savollar va tabiiy javob berish mashqi.',
      uz_cyrl: 'IELTS Speaking Part 1 форматида шахсий саволлар ва табиий жавоб бериш машқи.',
      ru: 'Тренировка ответов на личные вопросы в формате IELTS Speaking Part 1.',
      en: 'Practice natural Part 1 answers on hometown, work, and daily habits.',
    },
    personaPrompt: 'Official neutral IELTS Speaking Examiner conducting Part 1 warm-up questions.',
    missionTasks: 'Answer smoothly in 2-4 sentences using linking words and clear /θ/, /ð/, /w/ sounds.',
  },
  {
    slug: 'dtm-b2-picture-city',
    mode: 'DTM_CEFR',
    cefrTarget: 'B2',
    isFreeTier: true,
    sortOrder: 2,
    titleJson: {
      uz_latn: 'DTM Milliy Sertifikat: Part 1 Savol & Rasm Tasviri',
      uz_cyrl: 'ДТМ Миллий Сертификат: Part 1 Савол & Расм Тасвири',
      ru: 'ДТМ Сертификат: Part 1 Вопросы и описание фото',
      en: 'DTM National Exam: Part 1 Questions & Picture Comparison',
    },
    descriptionJson: {
      uz_latn: 'DTM B2/C1 imtihonining Part 1 bosqichi bo‘yicha savol-javob va solishtirish.',
      uz_cyrl: 'ДТМ B2/C1 имтиҳонининг Part 1 босқичи бўйича савол-жавоб ва солиштириш.',
      ru: 'Подготовка к этапу Part 1 национального экзамена ДТМ B2/C1.',
      en: 'Simulate DTM CEFR Part 1 personal questions and picture comparison.',
    },
    personaPrompt: 'Official DTM Milliy Sertifikat (Uzbekistan CEFR) Speaking Examiner.',
    missionTasks: 'Compare urban vs rural lifestyles clearly without long pauses or final consonant devoicing.',
  },
  {
    slug: 'dispatch-rate-negotiation',
    mode: 'DISPATCH',
    cefrTarget: 'B1',
    isFreeTier: true,
    sortOrder: 3,
    titleJson: {
      uz_latn: 'US Dispatch: Broker bilan Yuk Narxini Savdolashish',
      uz_cyrl: 'US Dispatch: Брокер билан Юк Нархини Савдолашиш',
      ru: 'US Dispatch: Торг с брокером по ставке груза',
      en: 'US Dispatch: Freight Rate Negotiation',
    },
    descriptionJson: {
      uz_latn: 'Dallas -> Atlanta reysi bo‘yicha AQSh brokeri bilan stavkani ko‘tarish suhbati.',
      uz_cyrl: 'Dallas -> Atlanta рейси бўйича АҚШ брокери билан ставкани кўтариш суҳбати.',
      ru: 'Переговоры с американским брокером по ставке рейса Dallas -> Atlanta.',
      en: 'Negotiate a Dallas TX to Atlanta GA dry van load rate up from $2,100 to $2,450.',
    },
    personaPrompt: 'Direct, fast-talking American freight broker at TQL Logistics.',
    missionTasks: 'Ask for load weight, pickup/delivery appointment, and negotiate the rate up to $2,450.',
  },
  {
    slug: 'dispatch-detention-layover',
    mode: 'DISPATCH',
    cefrTarget: 'B2',
    isFreeTier: false,
    sortOrder: 4,
    titleJson: {
      uz_latn: 'US Dispatch: Detention va Layover Kompensatsiyasi',
      uz_cyrl: 'US Dispatch: Detention ва Layover Компенсацияси',
      ru: 'US Dispatch: Компенсация за простой (Detention/Layover)',
      en: 'US Dispatch: Detention & Layover Compensation',
    },
    descriptionJson: {
      uz_latn: 'Haydovchi omborda 5 soat kutib qolganda brokerdan detention undirish.',
      uz_cyrl: 'Ҳайдовчи омборда 5 соат кутиб қолганда брокердан detention ундириш.',
      ru: 'Запрос оплаты за простой водителя на складе и оформление нового Rate Confirmation.',
      en: 'Claim $75/hr detention pay after a 5-hour warehouse delay and request revised RateCon.',
    },
    personaPrompt: 'Busy US freight broker checking detention timestamps and BOL arrival times.',
    missionTasks: 'Provide exact arrival/departure times and secure written detention approval.',
  },
  {
    slug: 'dispatch-dot-breakdown',
    mode: 'DISPATCH',
    cefrTarget: 'B1',
    isFreeTier: false,
    sortOrder: 5,
    titleJson: {
      uz_latn: 'US Logistics: Haydovchi bilan DOT va Buzilish Suhbat',
      uz_cyrl: 'US Logistics: Ҳайдовчи билан DOT ва Бузилиш Суҳбати',
      ru: 'US Logistics: Разговор с водителем о DOT и поломке',
      en: 'US Logistics: Driver Breakdown & DOT Inspection',
    },
    descriptionJson: {
      uz_latn: 'Yo‘lda shina yorilganda yoki DOT tekshiruvida haydovchi va broker bilan muloqot.',
      uz_cyrl: 'Йўлда шина ёрилганда ёки DOT текширувида ҳайдовчи ва брокер билан мулоқот.',
      ru: 'Координация ремонта и уведомление брокера о задержке доставки.',
      en: 'Coordinate roadside tire repair and update the broker professionally.',
    },
    personaPrompt: 'Stressed OTR truck driver pulled over on I-40 needing urgent dispatch help.',
    missionTasks: 'Confirm mile marker safety, arrange road service, and avoid harsh /r/ or /w-v/ confusion.',
  },
  {
    slug: 'ielts-part2-cuecard-tech',
    mode: 'IELTS',
    cefrTarget: 'B2',
    isFreeTier: false,
    sortOrder: 6,
    titleJson: {
      uz_latn: 'IELTS Part 2 Cue Card: Muhim Texnologiya',
      uz_cyrl: 'IELTS Part 2 Cue Card: Муҳим Технология',
      ru: 'IELTS Part 2 Cue Card: Важная технология',
      en: 'IELTS Part 2 Cue Card: Useful Technology',
    },
    descriptionJson: {
      uz_latn: '1 daqiqa tayyorgarlik + 2 daqiqa uzluksiz monolog va 4 mezon bo‘yicha Band Score.',
      uz_cyrl: '1 дақиқа тайёргарлик + 2 дақиқа узлуксиз монолог ва 4 мезон бўйича Band Score.',
      ru: 'Монолог на 2 минуты и оценка по 4 критериям IELTS.',
      en: 'Speak for 2 minutes on a technology tool you use daily and get Band Score feedback.',
    },
    personaPrompt: 'Strict IELTS Speaking Examiner evaluating Part 2 fluency and lexical resource.',
    missionTasks: 'Cover all 4 Cue Card bullet points smoothly within 2 minutes.',
  },
  {
    slug: 'ielts-part3-education',
    mode: 'IELTS',
    cefrTarget: 'C1',
    isFreeTier: false,
    sortOrder: 7,
    titleJson: {
      uz_latn: 'IELTS Part 3: Oliy Ta’lim va AI Kelajagi',
      uz_cyrl: 'IELTS Part 3: Олий Таълим ва AI Келажаги',
      ru: 'IELTS Part 3: Высшее образование и ИИ',
      en: 'IELTS Part 3: Education & AI Discussion',
    },
    descriptionJson: {
      uz_latn: 'Band 7.5+ uchun chuqur abstrakt savollar va argumentatsiya.',
      uz_cyrl: 'Band 7.5+ учун чуқур абстракт саволлар ва аргументация.',
      ru: 'Абстрактные вопросы и аргументация уровня Band 7.5+.',
      en: 'Debate how AI affects university learning and teacher roles at C1 level.',
    },
    personaPrompt: 'Academic IELTS Part 3 Examiner asking probing follow-up questions.',
    missionTasks: 'Give balanced opinions with examples and accurate word stress (de-VE-lo-per, etc.).',
  },
  {
    slug: 'dtm-c1-problem-monologue',
    mode: 'DTM_CEFR',
    cefrTarget: 'C1',
    isFreeTier: false,
    sortOrder: 8,
    titleJson: {
      uz_latn: 'DTM C1 (50% Ustama): Muammoli Vaziyat va For & Against',
      uz_cyrl: 'ДТМ C1 (50% Устама): Муаммоли Вазият ва For & Against',
      ru: 'ДТМ C1: Проблемный монолог и дебаты',
      en: 'DTM C1: Problem Monologue & For/Against Debate',
    },
    descriptionJson: {
      uz_latn: 'O‘qituvchilarning 50% ustama olishi uchun C1 Part 2 va Part 3 rasmiy simulyatori.',
      uz_cyrl: 'Ўқитувчиларнинг 50% устама олиши учун C1 Part 2 ва Part 3 расмий симулятори.',
      ru: 'Симулятор экзамена ДТМ C1 (Part 2 и Part 3) для учителей.',
      en: 'Practice DTM C1 Part 2 monologue and Part 3 balanced For & Against arguments.',
    },
    personaPrompt: 'Official Uzbekistan DTM C1 Speaking Examiner evaluating teacher certification.',
    missionTasks: 'Present two sides of an educational policy and defend your conclusion (target 65+/75).',
  },
  {
    slug: 'visa-us-f1-student',
    mode: 'VISA',
    cefrTarget: 'B2',
    isFreeTier: false,
    sortOrder: 9,
    titleJson: {
      uz_latn: 'AQSh Elchixonasi: F1 Talaba Vizasi Stress-Testi',
      uz_cyrl: 'АҚШ Элчихонаси: F1 Талаба Визаси Стресс-Тести',
      ru: 'Посольство США: Стресс-тест на студенческую визу F1',
      en: 'US Embassy: F1 Student Visa Interview',
    },
    descriptionJson: {
      uz_latn: 'Toshkentdagi AQSh elchixonasi konsuli savollariga qisqa, aniq va ishonchli javob.',
      uz_cyrl: 'Тошкентдаги АҚШ элчихонаси консули саволларига қисқа, аниқ ва ишончли жавоб.',
      ru: 'Короткие и уверенные ответы консулу США на визу F1.',
      en: 'Answer tough F1 consular questions on university choice, sponsor finances, and home ties.',
    },
    personaPrompt: 'Formal, time-pressured US Consular Officer at the Tashkent Embassy window.',
    missionTasks: 'Answer in 2-3 confident sentences without sounding memorized.',
  },
  {
    slug: 'visa-us-j1-wat',
    mode: 'VISA',
    cefrTarget: 'B1',
    isFreeTier: false,
    sortOrder: 10,
    titleJson: {
      uz_latn: 'AQSh Elchixonasi: J1 Work & Travel Suhbat',
      uz_cyrl: 'АҚШ Элчихонаси: J1 Work & Travel Суҳбат',
      ru: 'Посольство США: Собеседование J1 Work & Travel',
      en: 'US Embassy: J1 Work & Travel Interview',
    },
    descriptionJson: {
      uz_latn: 'Ish beruvchi, yashash joyi va o‘qishga qaytish rejalari bo‘yicha konsul testi.',
      uz_cyrl: 'Иш берувчи, яшаш жойи ва ўқишга қайтиш режалари бўйича консул тести.',
      ru: 'Вопросы о работодателе, жилье и возвращении в вуз.',
      en: 'Explain your summer job offer, university major, and return plans clearly.',
    },
    personaPrompt: 'Friendly yet skeptical US Consular Officer interviewing a J1 Work & Travel applicant.',
    missionTasks: 'Demonstrate clear spoken English and strong academic ties in Uzbekistan.',
  },
  {
    slug: 'it-swe-interview',
    mode: 'ROLEPLAY',
    cefrTarget: 'B2',
    isFreeTier: false,
    sortOrder: 11,
    titleJson: {
      uz_latn: 'IT Intervyu: Software Engineer & Daily Standup',
      uz_cyrl: 'IT Интервью: Software Engineer & Daily Standup',
      ru: 'IT Интервью: Software Engineer и Daily Standup',
      en: 'IT Interview: Software Engineer Behavioral & Standup',
    },
    descriptionJson: {
      uz_latn: 'Xorijiy IT kompaniyalarda texnik tajriba va arxitektura qarorlarini tushuntirish.',
      uz_cyrl: 'Хорижий IT компанияларда техник тажриба ва архитектура қарорларини тушунтириш.',
      ru: 'Презентация технического опыта и решений на английском.',
      en: 'Walk an engineering manager through a tough production bug and system tradeoff.',
    },
    personaPrompt: 'Senior Engineering Manager at a US remote tech company.',
    missionTasks: 'Explain architecture trade-offs clearly without Russian/Uzbek calques or final stress errors.',
  },
  {
    slug: 'it-upwork-client-pricing',
    mode: 'ROLEPLAY',
    cefrTarget: 'B2',
    isFreeTier: false,
    sortOrder: 12,
    titleJson: {
      uz_latn: 'Upwork Mijoz: Discovery Call va Narx Kelishish',
      uz_cyrl: 'Upwork Мижоз: Discovery Call ва Нарх Келишиш',
      ru: 'Upwork Клиент: Созвон и обсуждение бюджета',
      en: 'Upwork Client: Discovery Call & Pricing',
    },
    descriptionJson: {
      uz_latn: 'Xorijiy buyurtmachi bilan loyiha muddati va soatlik stavkani ishonchli himoya qilish.',
      uz_cyrl: 'Хорижий буюртмачи билан лойиҳа муддати ва соатлик ставкани ишончли ҳимоя қилиш.',
      ru: 'Защита своей ставки и сроков проекта перед клиентом с Upwork.',
      en: 'Present scope milestones and defend your $40/hr rate calmly.',
    },
    personaPrompt: 'Startup founder from Austin, Texas looking for a reliable freelance developer.',
    missionTasks: 'Ask clarifying product questions and justify your delivery timeline.',
  },
  {
    slug: 'tourism-samarkand-guide',
    mode: 'ROLEPLAY',
    cefrTarget: 'B1',
    isFreeTier: false,
    sortOrder: 13,
    titleJson: {
      uz_latn: 'Turizm & Servis: Samarqandda Sayyoh bilan Muloqot',
      uz_cyrl: 'Туризм & Сервис: Самарқандда Сайёҳ билан Мулоқот',
      ru: 'Туризм и сервис: Общение с туристом в Самарканде',
      en: 'Tourism: Guiding Visitors in Samarkand',
    },
    descriptionJson: {
      uz_latn: 'Mehmonxona, restoran va Registon tarixi haqida xorijiy sayyohga yo‘l ko‘rsatish.',
      uz_cyrl: 'Меҳмонхона, ресторан ва Регистон тарихи ҳақида хорижий сайёҳга йўл кўрсатиш.',
      ru: 'Помощь иностранному туристу в отеле, ресторане и на экскурсии.',
      en: 'Recommend local dishes, explain Registan history, and help with train tickets.',
    },
    personaPrompt: 'Curious British traveler visiting Samarkand for the first time.',
    missionTasks: 'Give warm, hospitable directions and cultural explanations.',
  },
  {
    slug: 'free-talk-daily',
    mode: 'FREE_TALK',
    cefrTarget: 'A2',
    isFreeTier: false,
    sortOrder: 14,
    titleJson: {
      uz_latn: 'Erkin Suhbat: Kundalik Mavzular',
      uz_cyrl: 'Эркин Суҳбат: Кундалик Мавзулар',
      ru: 'Свободный диалог: Повседневные темы',
      en: 'Free Talk: Everyday Fluency',
    },
    descriptionJson: {
      uz_latn: 'Xohlagan mavzuda tabiiy muloqot va tezkor 3 darajali hintlar.',
      uz_cyrl: 'Хоҳлаган мавзуда табиий мулоқот ва тезкор 3 даражали ҳинтлар.',
      ru: 'Свободное общение на любую тему с тремя уровнями подсказок.',
      en: 'Casual everyday English practice with real-time contextual hints.',
    },
    personaPrompt: 'Friendly native English conversation partner interested in your day.',
    missionTasks: 'Keep the conversation flowing naturally using connected speech and schwa reductions.',
  },
] as const;

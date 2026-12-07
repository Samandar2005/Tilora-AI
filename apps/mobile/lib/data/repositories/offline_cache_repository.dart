import '../../domain/models/phonetic_rule.dart';
import '../../domain/models/practice_drills.dart';
import '../../domain/models/sm2_card.dart';
import '../../domain/use_cases/sm2_scheduler.dart';

/// Single source of truth for offline-cached drills, Top-12 rules, and SM-2 cards
/// so learners on rural 3G/4G networks can always practice offline.
class OfflineCacheRepository {
  OfflineCacheRepository({Sm2Scheduler? scheduler})
      : _scheduler = scheduler ?? const Sm2Scheduler(),
        _cards = _initialCards();

  final Sm2Scheduler _scheduler;
  final List<Sm2Card> _cards;

  List<PhoneticRule> getTop12Rules() => _top12Rules;

  List<OfflineDrill> getOfflineDrills() => _offlineDrills;

  List<Sm2Card> getAllCards() => List<Sm2Card>.unmodifiable(_cards);

  List<Sm2Card> getDueCards({DateTime? now}) => _scheduler.dueCards(_cards, now: now);

  Sm2Card gradeCard(String cardId, Sm2Quality quality, {DateTime? now}) {
    final idx = _cards.indexWhere((c) => c.id == cardId);
    if (idx < 0) {
      throw ArgumentError('Card not found: $cardId');
    }
    final updated = _scheduler.review(_cards[idx], quality, now: now);
    _cards[idx] = updated;
    return updated;
  }

  static List<Sm2Card> _initialCards() {
    final now = DateTime.now().toUtc();
    return [
      Sm2Card(
        id: 'card_1',
        word: 'think',
        ipa: '/θɪŋk/',
        uzMeaning: 'o‘ylamoq (til tishlar orasida yumshoq /θ/)',
        ruleId: 1,
        exampleSentence: 'I think this method works well.',
        nextReviewAt: now,
      ),
      Sm2Card(
        id: 'card_2',
        word: 'weather',
        ipa: '/ˈweðər/',
        uzMeaning: 'ob-havo (/w/ lablar doira + jarangli /ð/)',
        ruleId: 2,
        exampleSentence: 'The weather in Tashkent is sunny today.',
        nextReviewAt: now,
      ),
      Sm2Card(
        id: 'card_3',
        word: 'developer',
        ipa: '/dɪˈveləpər/',
        uzMeaning: 'dasturchi (urg‘u 2-bo‘g‘inda: de-VE-lo-per)',
        ruleId: 11,
        exampleSentence: 'Our backend developer improved latency.',
        nextReviewAt: now,
      ),
      Sm2Card(
        id: 'card_4',
        word: 'comfortable',
        ipa: '/ˈkʌmftərbəl/',
        uzMeaning: 'qulay (urg‘u 1-bo‘g‘inda: COMF-ta-bl)',
        ruleId: 11,
        exampleSentence: 'Please make yourself comfortable.',
        nextReviewAt: now,
      ),
      Sm2Card(
        id: 'card_5',
        word: 'freight',
        ipa: '/freɪt/',
        uzMeaning: 'yuk tashish (/f/ tish-lab + yumshoq /r/)',
        ruleId: 5,
        exampleSentence: 'We need a better freight rate for Atlanta.',
        nextReviewAt: now,
      ),
    ];
  }

  static const List<PhoneticRule> _top12Rules = [
    PhoneticRule(
      id: 1,
      ipa: '/θ/',
      titles: {
        UiLang.uzLatn: '/θ/ (jarangsiz th)',
        UiLang.uzCyrl: '/θ/ (жарангсиз th)',
        UiLang.ru: '/θ/ (глухой th)',
        UiLang.en: '/θ/ (voiceless th)',
      },
      tips: {
        UiLang.uzLatn: 'Til uchini old tishlar orasiga qo‘yib yumshoq havo chiqaring.',
        UiLang.uzCyrl: 'Тил учини олд тишлар орасига қўйиб юмшоқ ҳаво чиқаринг.',
        UiLang.ru: 'Поместите кончик языка между зубами и мягко выдохните.',
        UiLang.en: 'Place tongue tip lightly between front teeth and blow soft air.',
      },
      examples: ['think', 'three', 'month'],
      commonMistakeUz: '«s» / «t» (sink, tri)',
    ),
    PhoneticRule(
      id: 2,
      ipa: '/ð/',
      titles: {
        UiLang.uzLatn: '/ð/ (jarangli th)',
        UiLang.uzCyrl: '/ð/ (жарангли th)',
        UiLang.ru: '/ð/ (звонкий th)',
        UiLang.en: '/ð/ (voiced th)',
      },
      tips: {
        UiLang.uzLatn: 'Til uchi tishlar orasida, ovoz paychalari titrashi shart.',
        UiLang.uzCyrl: 'Тил учи тишлар орасида, овоз пайчалари титраши шарт.',
        UiLang.ru: 'Кончик языка между зубами, голосовые связки вибрируют.',
        UiLang.en: 'Keep tongue between teeth and vibrate vocal cords.',
      },
      examples: ['this', 'weather', 'mother'],
      commonMistakeUz: '«z» / «d» (zis, mazer)',
    ),
    PhoneticRule(
      id: 3,
      ipa: '/w/ vs /v/',
      titles: {
        UiLang.uzLatn: '/w/ va /v/ farqi',
        UiLang.uzCyrl: '/w/ ва /v/ фарқи',
        UiLang.ru: 'Различие /w/ и /v/',
        UiLang.en: '/w/ vs /v/ contrast',
      },
      tips: {
        UiLang.uzLatn: '/w/ da lablar doira; /v/ da yuqori tish pastki labga tegadi.',
        UiLang.uzCyrl: '/w/ да лаблар доира; /v/ да юқори тиш пастки лабга тегади.',
        UiLang.ru: 'Для /w/ округлите губы; для /v/ верхние зубы к нижней губе.',
        UiLang.en: 'Round lips for /w/; touch upper teeth to lower lip for /v/.',
      },
      examples: ['water', 'work', 'very', 'driver'],
      commonMistakeUz: 'Ikkalasini «v» deyish',
    ),
    PhoneticRule(
      id: 4,
      ipa: '/h/',
      titles: {
        UiLang.uzLatn: '/h/ va /x/',
        UiLang.uzCyrl: '/h/ ва /х/',
        UiLang.ru: 'Мягкий /h/',
        UiLang.en: 'Soft /h/ vs /x/',
      },
      tips: {
        UiLang.uzLatn: 'Tomoqni qirmasdan ko‘zoynakni bug‘lagandek yengil nafas chiqaring.',
        UiLang.uzCyrl: 'Томоқни қирмасдан кўзойнакни буғлагандек енгил нафас чиқаринг.',
        UiLang.ru: 'Лёгкий выдох без скрежета горлом.',
        UiLang.en: 'Breathe out gently without scraping your throat.',
      },
      examples: ['house', 'help', 'hotel'],
      commonMistakeUz: 'Qattiq «x» (xaus)',
    ),
    PhoneticRule(
      id: 5,
      ipa: '/p/ vs /f/',
      titles: {
        UiLang.uzLatn: '/p/ va /f/ almashishi',
        UiLang.uzCyrl: '/p/ ва /f/ алмашиши',
        UiLang.ru: 'Путаница /p/ и /f/',
        UiLang.en: '/p/ vs /f/ contrast',
      },
      tips: {
        UiLang.uzLatn: '/f/ da lablarni yopmang, yuqori tishni pastki labga tekkizing.',
        UiLang.uzCyrl: '/f/ да лабларни ёпманг, юқори тишни пастки лабга теккизинг.',
        UiLang.ru: 'Для /f/ верхние зубы мягко касаются нижней губы.',
        UiLang.en: 'Never close both lips for /f/; touch top teeth to bottom lip.',
      },
      examples: ['phone', 'coffee', 'office'],
      commonMistakeUz: '«f» o‘rniga «p»',
    ),
    PhoneticRule(
      id: 6,
      ipa: '/r/',
      titles: {
        UiLang.uzLatn: 'Inglizcha /r/',
        UiLang.uzCyrl: 'Инглизча /r/',
        UiLang.ru: 'Английский /r/',
        UiLang.en: 'English /r/',
      },
      tips: {
        UiLang.uzLatn: 'Til uchi tanglayga tegmasin — tilni biroz orqaga qayiring.',
        UiLang.uzCyrl: 'Тил учи танглайга тегмасин — тилни бироз орқага қайиринг.',
        UiLang.ru: 'Кончик языка не касается нёба.',
        UiLang.en: 'Do not tap the roof of your mouth; curl tongue back slightly.',
      },
      examples: ['red', 'truck', 'broker'],
      commonMistakeUz: 'Qattiq titroq «r»',
    ),
    PhoneticRule(
      id: 7,
      ipa: '/d,g,b,z/',
      titles: {
        UiLang.uzLatn: 'Oxirgi jarangsizlanish',
        UiLang.uzCyrl: 'Охирги жарангсизланиш',
        UiLang.ru: 'Оглушение конца слова',
        UiLang.en: 'Final consonant devoicing',
      },
      tips: {
        UiLang.uzLatn: 'So‘z oxiridagi /d, g, b, z/ jarangli qolsin — «t/k» qilmang.',
        UiLang.uzCyrl: 'Сўз охиридаги /d, g, b, z/ жарангли қолсин.',
        UiLang.ru: 'Сохраняйте звонкость /d, g, b, z/ в конце слова.',
        UiLang.en: 'Keep final /d, g, b, z/ voiced rather than snapping to /t, k, p/.',
      },
      examples: ['bad', 'bag', 'load'],
      commonMistakeUz: 'bat, bak, loat',
    ),
    PhoneticRule(
      id: 8,
      ipa: '/ŋ/',
      titles: {
        UiLang.uzLatn: '/ŋ/ (ng burun tovushi)',
        UiLang.uzCyrl: '/ŋ/ (нг бурун товуши)',
        UiLang.ru: 'Носовой /ŋ/',
        UiLang.en: 'Nasal /ŋ/',
      },
      tips: {
        UiLang.uzLatn: 'Oxirida qattiq «g» yoki «k» ni portlatmang.',
        UiLang.uzCyrl: 'Охирида қаттиқ «г» ёки «к» ни портлатманг.',
        UiLang.ru: 'Не добавляйте взрывное «г/к» в конце.',
        UiLang.en: 'Let /ŋ/ flow through the nose with no hard /g/ release.',
      },
      examples: ['going', 'speaking', 'morning'],
      commonMistakeUz: 'Oxirida «g/k» qo‘shish',
    ),
    PhoneticRule(
      id: 9,
      ipa: '/æ/ vs /e/',
      titles: {
        UiLang.uzLatn: '/æ/ va /e/ farqi',
        UiLang.uzCyrl: '/æ/ ва /e/ фарқи',
        UiLang.ru: 'Различие /æ/ и /e/',
        UiLang.en: '/æ/ vs /e/ vowels',
      },
      tips: {
        UiLang.uzLatn: '/æ/ da jag‘ni pastroq tushiring va og‘izni keng oching.',
        UiLang.uzCyrl: '/æ/ да жағни пастроқ туширинг ва оғизни кенг очинг.',
        UiLang.ru: 'Опустите челюсть ниже для /æ/.',
        UiLang.en: 'Drop your jaw wider for /æ/ vs /e/.',
      },
      examples: ['bad/bed', 'man/men', 'salary'],
      commonMistakeUz: 'Ikkisini «e» deyish',
    ),
    PhoneticRule(
      id: 10,
      ipa: '/ɪ/ vs /i:/',
      titles: {
        UiLang.uzLatn: '/ɪ/ va /i:/ cho‘ziqligi',
        UiLang.uzCyrl: '/ɪ/ ва /i:/ чўзиқлиги',
        UiLang.ru: 'Краткий /ɪ/ и долгий /i:/',
        UiLang.en: 'Short /ɪ/ vs long /i:/',
      },
      tips: {
        UiLang.uzLatn: '/ɪ/ qisqa bo‘shashgan, /i:/ esa cho‘zib aytiladi.',
        UiLang.uzCyrl: '/ɪ/ қисқа бўшашган, /i:/ эса чўзиб айтилади.',
        UiLang.ru: '/ɪ/ краткий расслабленный, /i:/ — тянущийся.',
        UiLang.en: 'Relax for short /ɪ/; stretch slightly for long /i:/.',
      },
      examples: ['ship/sheep', 'live/leave'],
      commonMistakeUz: 'Qisqa va cho‘ziqni adashtirish',
    ),
    PhoneticRule(
      id: 11,
      ipa: 'ˈstress',
      titles: {
        UiLang.uzLatn: 'O‘zbekcha oxirgi urg‘u',
        UiLang.uzCyrl: 'Ўзбекча охирги урғу',
        UiLang.ru: 'Смещение ударения',
        UiLang.en: 'Word stress placement',
      },
      tips: {
        UiLang.uzLatn: 'Asosiy urg‘u doim oxirida emas: de-VE-lo-per, COMF-ta-bl.',
        UiLang.uzCyrl: 'Асосий урғу доим охирида эмас: de-VE-lo-per, COMF-ta-bl.',
        UiLang.ru: 'Ударение подвижное: de-VE-lo-per, COMF-ta-bl.',
        UiLang.en: 'Stress the target syllable: de-VE-lo-per, COMF-ta-ble.',
      },
      examples: ['developer', 'comfortable'],
      commonMistakeUz: 'deveLOPER, comforTABLE',
    ),
    PhoneticRule(
      id: 12,
      ipa: '/ə/ & link',
      titles: {
        UiLang.uzLatn: 'Schwa /ə/ va Linking',
        UiLang.uzCyrl: 'Schwa /ə/ ва Linking',
        UiLang.ru: 'Безударный /ə/ и связывание',
        UiLang.en: 'Schwa /ə/ & Linking',
      },
      tips: {
        UiLang.uzLatn: 'Urg‘usiz unlini qisqa «ə» ga tushiring va so‘zlarni ulang.',
        UiLang.uzCyrl: 'Урғусиз унлини қисқа «ə» га туширинг ва сўзларни уланг.',
        UiLang.ru: 'Сокращайте безударные гласные и связывайте слова.',
        UiLang.en: 'Reduce unstressed vowels to /ə/ and link words smoothly.',
      },
      examples: ['a cup of tea', 'want to'],
      commonMistakeUz: 'Dona-dona harflab o‘qish',
    ),
  ];

  static const List<OfflineDrill> _offlineDrills = [
    OfflineDrill(
      id: 'dtm_picture_1',
      type: DrillType.dtmPicture,
      title: 'DTM B2/C1 Part 1: Picture Comparison',
      promptText:
          'Compare working in a busy city office versus working remotely from home in your hometown.',
      bulletPoints: [
        'Describe both environments clearly',
        'Mention 2 advantages and 1 challenge of remote work',
        'Keep final /d, g, b, z/ voiced and avoid stress on the last syllable',
      ],
      prepSeconds: 30,
      speakSeconds: 60,
      targetRuleIds: [7, 11, 12],
    ),
    OfflineDrill(
      id: 'ielts_cue_1',
      type: DrillType.ieltsCueCard,
      title: 'IELTS Part 2 Cue Card: Useful Mobile App',
      promptText: 'Describe a mobile application that helps you learn or work faster.',
      bulletPoints: [
        'What the app is and where you found it',
        'How often you use it and what features help you',
        'Why you would recommend it to others',
      ],
      prepSeconds: 60,
      speakSeconds: 120,
      targetRuleIds: [1, 3, 5, 8],
    ),
    OfflineDrill(
      id: 'shadow_dispatch_1',
      type: DrillType.shadowing,
      title: 'Shadowing: US Dispatch & Phonetic Flow',
      promptText:
          'I think this weather makes work hard, so the driver will confirm the freight rate over the phone.',
      bulletPoints: [
        'Link "think this" without adding /s/ or /z/',
        'Round lips cleanly on "weather" and "work" (/w/)',
        'Keep English /r/ curled back without tapping',
      ],
      prepSeconds: 10,
      speakSeconds: 30,
      targetRuleIds: [1, 2, 3, 5, 6],
    ),
  ];
}

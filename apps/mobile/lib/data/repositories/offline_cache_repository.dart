import 'dart:convert';

import '../../domain/models/phonetic_rule.dart';
import '../../domain/models/practice_drills.dart';
import '../../domain/models/sm2_card.dart';
import '../../domain/use_cases/sm2_scheduler.dart';
import '../local_store.dart';

/// The practice that works without internet: pronunciation rules, exam tasks and word cards,
/// together with the learner's review progress, which is saved on the phone.
class OfflineCacheRepository {
  OfflineCacheRepository({this._store, this._scheduler = const Sm2Scheduler()}) {
    _progress = _readProgress();
    _cards = [
      for (final card in _initialCards()) card.withProgress(_progress[card.id]),
    ];
  }

  static const String progressKey = 'tilora.card_progress.v1';

  final LocalStore? _store;
  final Sm2Scheduler _scheduler;
  late final List<Sm2Card> _cards;

  /// Saved progress by card id. Entries of cards this version does not have are kept,
  /// so nothing is lost if such a card comes back in an update.
  late final Map<String, Object?> _progress;

  List<PhoneticRule> getTop12Rules() => _top12Rules;

  List<OfflineDrill> getOfflineDrills() => _offlineDrills;

  List<Sm2Card> getAllCards() => List<Sm2Card>.unmodifiable(_cards);

  List<Sm2Card> getDueCards({DateTime? now}) => _scheduler.dueCards(_cards, now: now);

  Future<void> gradeCard(String cardId, Sm2Quality quality, {DateTime? now}) async {
    final idx = _cards.indexWhere((c) => c.id == cardId);
    if (idx < 0) {
      throw ArgumentError('Card not found: $cardId');
    }
    final updated = _scheduler.review(_cards[idx], quality, now: now);
    _cards[idx] = updated;
    _progress[cardId] = updated.progressToJson();
    await _store?.write(progressKey, jsonEncode(_progress));
  }

  Map<String, Object?> _readProgress() {
    try {
      final json = jsonDecode(_store?.read(progressKey) ?? '{}');
      return json is Map<String, Object?> ? json : {};
    } on FormatException {
      return {};
    }
  }

  static List<Sm2Card> _initialCards() {
    final now = DateTime.now().toUtc();
    return [
      Sm2Card(
        id: 'card_1',
        word: 'think',
        ipa: '/θɪŋk/',
        meanings: const {
          UiLang.uzLatn: 'o‘ylamoq (til tishlar orasida, yumshoq /θ/)',
          UiLang.uzCyrl: 'ўйламоқ (тил тишлар орасида, юмшоқ /θ/)',
          UiLang.ru: 'думать (язык между зубами, мягкий /θ/)',
          UiLang.en: 'to use your mind (tongue between the teeth, soft /θ/)',
        },
        ruleId: 1,
        exampleSentence: 'I think this method works well.',
        nextReviewAt: now,
      ),
      Sm2Card(
        id: 'card_2',
        word: 'weather',
        ipa: '/ˈweðər/',
        meanings: const {
          UiLang.uzLatn: 'ob-havo (/w/ da lablar doira, /ð/ jarangli)',
          UiLang.uzCyrl: 'об-ҳаво (/w/ да лаблар доира, /ð/ жарангли)',
          UiLang.ru: 'погода (для /w/ округлите губы, /ð/ звонкий)',
          UiLang.en: 'sun, rain, wind and so on (round lips for /w/, voiced /ð/)',
        },
        ruleId: 2,
        exampleSentence: 'The weather in Tashkent is sunny today.',
        nextReviewAt: now,
      ),
      Sm2Card(
        id: 'card_3',
        word: 'developer',
        ipa: '/dɪˈveləpər/',
        meanings: const {
          UiLang.uzLatn: 'dasturchi (urg‘u 2-bo‘g‘inda: de-VE-lo-per)',
          UiLang.uzCyrl: 'дастурчи (урғу 2-бўғинда: de-VE-lo-per)',
          UiLang.ru: 'разработчик (ударение на 2-м слоге: de-VE-lo-per)',
          UiLang.en: 'a person who writes software (stress the 2nd syllable: de-VE-lo-per)',
        },
        ruleId: 11,
        exampleSentence: 'Our backend developer improved latency.',
        nextReviewAt: now,
      ),
      Sm2Card(
        id: 'card_4',
        word: 'comfortable',
        ipa: '/ˈkʌmftərbəl/',
        meanings: const {
          UiLang.uzLatn: 'qulay (urg‘u 1-bo‘g‘inda: COMF-ta-bl)',
          UiLang.uzCyrl: 'қулай (урғу 1-бўғинда: COMF-ta-bl)',
          UiLang.ru: 'удобный (ударение на 1-м слоге: COMF-ta-bl)',
          UiLang.en: 'pleasant to use or sit in (stress the 1st syllable: COMF-ta-bl)',
        },
        ruleId: 11,
        exampleSentence: 'Please make yourself comfortable.',
        nextReviewAt: now,
      ),
      Sm2Card(
        id: 'card_5',
        word: 'freight',
        ipa: '/freɪt/',
        meanings: const {
          UiLang.uzLatn: 'yuk, yuk tashish (/f/ da tish labga tegadi, /r/ yumshoq)',
          UiLang.uzCyrl: 'юк, юк ташиш (/f/ да тиш лабга тегади, /r/ юмшоқ)',
          UiLang.ru: 'груз, перевозка (для /f/ зубы касаются губы, /r/ мягкий)',
          UiLang.en: 'goods carried by truck, ship or train (teeth on the lip for /f/, soft /r/)',
        },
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
      commonMistakes: {
        UiLang.uzLatn: '«s» yoki «t» (sink, tri)',
        UiLang.uzCyrl: '«с» ёки «т» (синк, три)',
        UiLang.ru: '«с» или «т» (синк, три)',
        UiLang.en: '“s” or “t” (sink, tree)',
      },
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
      commonMistakes: {
        UiLang.uzLatn: '«z» yoki «d» (zis, mazer)',
        UiLang.uzCyrl: '«з» ёки «д» (зис, мазер)',
        UiLang.ru: '«з» или «д» (зис, мазер)',
        UiLang.en: '“z” or “d” (zis, mazer)',
      },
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
      commonMistakes: {
        UiLang.uzLatn: 'ikkalasini «v» deyish',
        UiLang.uzCyrl: 'иккаласини «в» дейиш',
        UiLang.ru: 'оба звука как «в»',
        UiLang.en: 'saying “v” for both',
      },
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
      commonMistakes: {
        UiLang.uzLatn: 'qattiq «x» (xaus)',
        UiLang.uzCyrl: 'қаттиқ «х» (хаус)',
        UiLang.ru: 'твёрдое «х» (хаус)',
        UiLang.en: 'a harsh, throaty “kh”',
      },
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
      commonMistakes: {
        UiLang.uzLatn: '«f» o‘rniga «p»',
        UiLang.uzCyrl: '«ф» ўрнига «п»',
        UiLang.ru: '«п» вместо «ф»',
        UiLang.en: '“p” instead of “f”',
      },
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
      commonMistakes: {
        UiLang.uzLatn: 'qattiq titroq «r»',
        UiLang.uzCyrl: 'қаттиқ титроқ «р»',
        UiLang.ru: 'раскатистое «р»',
        UiLang.en: 'a rolled “r”',
      },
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
      commonMistakes: {
        UiLang.uzLatn: 'bat, bak, loat',
        UiLang.uzCyrl: 'бат, бак, лоут',
        UiLang.ru: 'бэт, бэк, лоут',
        UiLang.en: 'bat, back, loat',
      },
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
      commonMistakes: {
        UiLang.uzLatn: 'oxirida «g» yoki «k» qo‘shish',
        UiLang.uzCyrl: 'охирида «г» ёки «к» қўшиш',
        UiLang.ru: 'лишнее «г» или «к» в конце',
        UiLang.en: 'adding “g” or “k” at the end',
      },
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
      commonMistakes: {
        UiLang.uzLatn: 'ikkalasini «e» deyish',
        UiLang.uzCyrl: 'иккаласини «э» дейиш',
        UiLang.ru: 'оба звука как «э»',
        UiLang.en: 'saying “e” for both',
      },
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
      commonMistakes: {
        UiLang.uzLatn: 'qisqa va cho‘ziqni adashtirish',
        UiLang.uzCyrl: 'қисқа ва чўзиқни адаштириш',
        UiLang.ru: 'путать краткий и долгий звук',
        UiLang.en: 'mixing up the short and the long one',
      },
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
      commonMistakes: {
        UiLang.uzLatn: 'deveLOPER, comforTABLE',
        UiLang.uzCyrl: 'deveLOPER, comforTABLE',
        UiLang.ru: 'deveLOPER, comforTABLE',
        UiLang.en: 'deveLOPER, comforTABLE',
      },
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
      commonMistakes: {
        UiLang.uzLatn: 'dona-dona harflab o‘qish',
        UiLang.uzCyrl: 'дона-дона ҳарфлаб ўқиш',
        UiLang.ru: 'читать по отдельным словам',
        UiLang.en: 'reading word by word',
      },
    ),
  ];

  static const List<OfflineDrill> _offlineDrills = [
    OfflineDrill(
      id: 'dtm_picture_1',
      type: DrillType.dtmPicture,
      title: 'DTM B2/C1, Part 1',
      promptText:
          'Compare working in a busy city office versus working remotely from home in your hometown.',
      taskPoints: [
        'Describe both environments clearly',
        'Mention 2 advantages and 1 challenge of remote work',
      ],
      tips: {
        UiLang.uzLatn: ['So‘z oxiridagi /d, g, b, z/ jarangli qolsin, urg‘uni oxirgi bo‘g‘inga surmang.'],
        UiLang.uzCyrl: ['Сўз охиридаги /d, g, b, z/ жарангли қолсин, урғуни охирги бўғинга сурманг.'],
        UiLang.ru: ['Звонкие /d, g, b, z/ в конце слова не оглушайте, ударение не сдвигайте на последний слог.'],
        UiLang.en: ['Keep final /d, g, b, z/ voiced and don’t move the stress to the last syllable.'],
      },
      prepSeconds: 30,
      speakSeconds: 60,
    ),
    OfflineDrill(
      id: 'ielts_cue_1',
      type: DrillType.ieltsCueCard,
      title: 'IELTS Speaking, Part 2',
      promptText: 'Describe a mobile application that helps you learn or work faster.',
      taskPoints: [
        'What the app is and where you found it',
        'How often you use it and what features help you',
        'Why you would recommend it to others',
      ],
      tips: {
        UiLang.uzLatn: ['Shoshilmang: har bir savolga 2–3 gap yetarli.'],
        UiLang.uzCyrl: ['Шошилманг: ҳар бир саволга 2–3 гап етарли.'],
        UiLang.ru: ['Не спешите: на каждый вопрос хватит 2–3 предложений.'],
        UiLang.en: ['Take your time: 2–3 sentences for each question are enough.'],
      },
      prepSeconds: 60,
      speakSeconds: 120,
    ),
    OfflineDrill(
      id: 'shadow_dispatch_1',
      type: DrillType.shadowing,
      title: 'US Dispatch',
      promptText:
          'I think this weather makes work hard, so the driver will confirm the freight rate over the phone.',
      taskPoints: [],
      tips: {
        UiLang.uzLatn: [
          '«think this» ni /s/ yoki /z/ qo‘shmasdan ulab ayting.',
          '«weather» va «work» so‘zlarida /w/ uchun lablarni doira qiling.',
          'Inglizcha /r/ da til uchi tanglayga tegmasin.',
        ],
        UiLang.uzCyrl: [
          '«think this» ни /s/ ёки /z/ қўшмасдан улаб айтинг.',
          '«weather» ва «work» сўзларида /w/ учун лабларни доира қилинг.',
          'Инглизча /r/ да тил учи танглайга тегмасин.',
        ],
        UiLang.ru: [
          'Свяжите «think this» без лишних /s/ и /z/.',
          'Округлите губы для /w/ в словах «weather» и «work».',
          'В английском /r/ кончик языка не касается нёба.',
        ],
        UiLang.en: [
          'Link “think this” without adding /s/ or /z/.',
          'Round your lips for /w/ in “weather” and “work”.',
          'Keep the tip of your tongue off the roof of your mouth for /r/.',
        ],
      },
      prepSeconds: 10,
      speakSeconds: 30,
    ),
  ];
}

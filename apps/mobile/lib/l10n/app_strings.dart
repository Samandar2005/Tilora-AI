import '../../domain/models/phonetic_rule.dart';

class AppStrings {
  const AppStrings._(this.lang);
  final UiLang lang;

  static AppStrings of(UiLang lang) => AppStrings._(lang);

  String get slogan => switch (lang) {
        UiLang.uzLatn => 'Inglizchada erkin va sof aksentda gapir',
        UiLang.uzCyrl => 'Инглизчада эркин ва соф акцентда гапир',
        UiLang.ru => 'Чистый английский акцент с AI',
        UiLang.en => 'Find your true English voice',
      };

  String get tabLiveCoach => switch (lang) {
        UiLang.uzLatn => 'Ovozli AI',
        UiLang.uzCyrl => 'Овозли AI',
        UiLang.ru => 'Голос AI',
        UiLang.en => 'Voice AI',
      };

  String get liveCoachTitle => switch (lang) {
        UiLang.uzLatn => 'Jonli Ovozli Murabbiy (Variant B)',
        UiLang.uzCyrl => 'Жонли Овозли Мураббий (Variant B)',
        UiLang.ru => 'Живой Голосовой Тренер (Variant B)',
        UiLang.en => 'Real-Time Dual-Voice Coach',
      };

  String get liveCoachSubtitle => switch (lang) {
        UiLang.uzLatn =>
            'Inglizcha gapiring: AI xatongizni o‘zbekcha ovozda tahlil qiladi va to‘g‘ri talaffuzni aytib beradi.',
        UiLang.uzCyrl =>
            'Инглизча гапиринг: AI хатонгизни ўзбекча овоздa таҳлил қилади ва тўғри талаффузни айтиб беради.',
        UiLang.ru =>
            'Говорите по-английски: AI голосом разберёт ошибки и покажет эталонное произношение.',
        UiLang.en =>
            'Speak English: AI explains errors aloud and models crisp US/UK pronunciation.',
      };

  String get optInDatasetLabel => switch (lang) {
        UiLang.uzLatn => 'O‘zbek aksentini o‘qitishga anonim hissa (Opt-In)',
        UiLang.uzCyrl => 'Ўзбек акцентини ўқитишга аноним ҳисса (Opt-In)',
        UiLang.ru => 'Анонимный вклад в обучение узбекского акцента (Opt-In)',
        UiLang.en => 'Anonymous Opt-In for Uzbek-Accent Training',
      };

  String get tabPhonetics => switch (lang) {
        UiLang.uzLatn => '12 Qoida',
        UiLang.uzCyrl => '12 Қоида',
        UiLang.ru => '12 правил',
        UiLang.en => '12 Rules',
      };

  String get tabDrills => switch (lang) {
        UiLang.uzLatn => 'DTM & IELTS',
        UiLang.uzCyrl => 'ДТМ & IELTS',
        UiLang.ru => 'ДТМ & IELTS',
        UiLang.en => 'Drills',
      };

  String get tabVocab => switch (lang) {
        UiLang.uzLatn => 'SM-2 Lug‘at',
        UiLang.uzCyrl => 'SM-2 Луғат',
        UiLang.ru => 'SM-2 Словарь',
        UiLang.en => 'SM-2 Vocab',
      };

  String get tabSettings => switch (lang) {
        UiLang.uzLatn => 'Sozlamalar',
        UiLang.uzCyrl => 'Созламалар',
        UiLang.ru => 'Настройки',
        UiLang.en => 'Settings',
      };

  String get offlineReadyBadge => switch (lang) {
        UiLang.uzLatn => 'Oflayn kesh tayyor • Opus 16kbps',
        UiLang.uzCyrl => 'Офлайн кеш тайёр • Opus 16kbps',
        UiLang.ru => 'Офлайн-кэш готов • Opus 16kbps',
        UiLang.en => 'Offline cache ready • Opus 16kbps',
      };

  String get startTimer => switch (lang) {
        UiLang.uzLatn => 'Taymerni boshlash',
        UiLang.uzCyrl => 'Таймерни бошлаш',
        UiLang.ru => 'Запустить таймер',
        UiLang.en => 'Start Timer',
      };

  String get stopTimer => switch (lang) {
        UiLang.uzLatn => 'To‘xtatish',
        UiLang.uzCyrl => 'Тўхтатиш',
        UiLang.ru => 'Остановить',
        UiLang.en => 'Stop',
      };

  String get showAnswer => switch (lang) {
        UiLang.uzLatn => 'Izohni ko‘rish',
        UiLang.uzCyrl => 'Изоҳни кўриш',
        UiLang.ru => 'Показать ответ',
        UiLang.en => 'Show Answer',
      };

  String get allDoneToday => switch (lang) {
        UiLang.uzLatn => 'Bugungi SM-2 takrorlashlar yakunlandi!',
        UiLang.uzCyrl => 'Бугунги SM-2 такрорлашлар якунланди!',
        UiLang.ru => 'Все карточки SM-2 на сегодня пройдены!',
        UiLang.en => 'All SM-2 cards completed for today!',
      };

  String get storeCompliantNote => switch (lang) {
        UiLang.uzLatn =>
            'Mobil ilovada xalqaro obuna uchun rasmiy Store IAP ishlaydi; mavjud hisobingiz Web/Bot orqali avtomatik sinxronlanadi.',
        UiLang.uzCyrl =>
            'Мобил иловада халқаро обуна учун расмий Store IAP ишлайди; мавжуд ҳисобингиз Web/Bot орқали автоматик синхронланади.',
        UiLang.ru =>
            'В мобильном приложении используется официальный Store IAP; статус подписки из Web/Bot синхронизируется автоматически.',
        UiLang.en =>
            'Mobile app uses official Store IAP; active subscriptions from Web/Bot sync automatically.',
      };
}

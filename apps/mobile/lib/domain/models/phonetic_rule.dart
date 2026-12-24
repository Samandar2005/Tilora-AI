enum UiLang {
  uzLatn('uz_latn', 'O‘zbekcha'),
  uzCyrl('uz_cyrl', 'Ўзбекча'),
  ru('ru', 'Русский'),
  en('en', 'English');

  const UiLang(this.code, this.label);
  final String code;
  final String label;

  static UiLang? fromCode(Object? code) =>
      values.where((lang) => lang.code == code).firstOrNull;
}

enum AccentTarget {
  us('US'),
  uk('UK');

  const AccentTarget(this.code);
  final String code;

  static AccentTarget? fromCode(Object? code) =>
      values.where((accent) => accent.code == code).firstOrNull;
}

class PhoneticRule {
  const PhoneticRule({
    required this.id,
    required this.ipa,
    required this.titles,
    required this.tips,
    required this.examples,
    required this.commonMistakes,
  });

  final int id;
  final String ipa;
  final Map<UiLang, String> titles;
  final Map<UiLang, String> tips;
  final List<String> examples;
  final Map<UiLang, String> commonMistakes;
}

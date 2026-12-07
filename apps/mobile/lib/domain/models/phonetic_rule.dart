enum UiLang {
  uzLatn('uz_latn', 'O‘z (Lot)'),
  uzCyrl('uz_cyrl', 'Ўз (Кир)'),
  ru('ru', 'Рус'),
  en('en', 'Eng');

  const UiLang(this.code, this.label);
  final String code;
  final String label;
}

enum AccentTarget {
  us('US'),
  uk('UK');

  const AccentTarget(this.code);
  final String code;
}

class PhoneticRule {
  const PhoneticRule({
    required this.id,
    required this.ipa,
    required this.titles,
    required this.tips,
    required this.examples,
    required this.commonMistakeUz,
  });

  final int id;
  final String ipa;
  final Map<UiLang, String> titles;
  final Map<UiLang, String> tips;
  final List<String> examples;
  final String commonMistakeUz;
}

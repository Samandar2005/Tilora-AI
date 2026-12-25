import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/data/repositories/offline_cache_repository.dart';
import 'package:tilora_mobile/domain/models/phonetic_rule.dart';
import 'package:tilora_mobile/l10n/app_strings.dart';

void main() {
  /// Everything a learner can read, by where it comes from.
  final texts = <String, Map<UiLang, String>>{
    for (final text in Tr.values)
      text.name: {for (final lang in UiLang.values) lang: text.of(lang)},
  };
  final practice = OfflineCacheRepository();
  for (final rule in practice.getTop12Rules()) {
    texts['rule ${rule.id} title'] = rule.titles;
    texts['rule ${rule.id} tip'] = rule.tips;
    texts['rule ${rule.id} mistake'] = rule.commonMistakes;
  }
  for (final (index, word) in practice.starterWords(UiLang.uzLatn).indexed) {
    texts['${word.word} meaning'] = {
      for (final lang in UiLang.values) lang: practice.starterWords(lang)[index].meaning,
    };
  }
  for (final drill in practice.getOfflineDrills()) {
    texts['${drill.id} tips'] = {
      for (final MapEntry(:key, :value) in drill.tips.entries) key: value.join('\n'),
    };
  }

  test('every text exists in all four languages', () {
    expect(practice.getTop12Rules(), hasLength(12));
    for (final MapEntry(key: name, value: translations) in texts.entries) {
      for (final lang in UiLang.values) {
        expect(translations[lang]?.trim(), isNotEmpty, reason: '$name in ${lang.name}');
      }
    }
  });

  test('each language is written in its own alphabet', () {
    final cyrillic = RegExp('[А-Яа-яЁёЎўҚқҒғҲҳ]');
    // English words and names that stay as they are in every language
    final kept = RegExp(
      r'Email|email|https|Tilora AI|Telegram|\bPro\b|\bAI\b|US Dispatch|IELTS|DTM|IT|COMF-ta-bl|de-VE-lo-per|'
      r'deveLOPER|comforTABLE|Schwa|Linking|\bth\b|«[^»]*»|/[^/]*/',
    );
    for (final MapEntry(key: name, value: translations) in texts.entries) {
      for (final lang in [UiLang.uzLatn, UiLang.en]) {
        expect(translations[lang], isNot(contains(cyrillic)), reason: '$name in ${lang.name}');
      }
      for (final lang in [UiLang.uzCyrl, UiLang.ru]) {
        final own = translations[lang]!.replaceAll(kept, '').replaceAll(RegExp(r'\{\w+\}'), '');
        expect(own, isNot(contains(RegExp('[A-Za-z]'))), reason: '$name in ${lang.name}');
      }
    }
  });

  test('values are filled in, in every language', () {
    final placeholder = RegExp(r'\{(\w+)\}');
    for (final text in Tr.values) {
      Set<String?> names(UiLang lang) =>
          placeholder.allMatches(text.of(lang)).map((m) => m.group(1)).toSet();
      for (final lang in UiLang.values) {
        expect(names(lang), names(UiLang.en), reason: '${text.name} in ${lang.name}');
      }
    }
    expect(const AppStrings(UiLang.uzLatn)(Tr.clearPercent, {'pct': 82}), '82% tushunarli');
  });

  test('the texts are plain: no jargon, no claims about features that do not exist, no emoji', () {
    final banned = RegExp(
      r'RNNoise|Opus|kbps|VAD|SM-2|Variant B|Auto-Resume|Opt-In|IAP|cache|kesh|кеш|'
      r'token|backend|HTTP |[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]',
      unicode: true,
    );
    for (final MapEntry(key: name, value: translations) in texts.entries) {
      for (final MapEntry(key: lang, value: text) in translations.entries) {
        expect(text, isNot(contains(banned)), reason: '$name in ${lang.name}');
      }
    }
  });
}

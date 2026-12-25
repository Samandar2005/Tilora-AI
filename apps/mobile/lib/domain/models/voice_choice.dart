import '../json_reader.dart';
import 'phonetic_rule.dart';

/// A voice that can be chosen, and the speakers who have it: one, or two who share it.
class VoiceChoice {
  const VoiceChoice({required this.speakers, required this.about});

  factory VoiceChoice.fromJson(Map<String, Object?> json) {
    final about = json.object('about');
    return VoiceChoice(
      speakers: json.texts('speakers'),
      about: {for (final lang in UiLang.values) lang: about.text(lang.code)},
    );
  }

  /// Who reads words and sentences when nobody has been chosen for that.
  static const String usual = 'woman';

  /// What the API calls the one who reads words and sentences.
  static const String reader = 'reader';

  /// As the API calls them; the first is the one to choose.
  final List<String> speakers;

  /// How the voice sounds.
  final Map<UiLang, String> about;

  static bool isWoman(String speaker) => speaker.startsWith('woman');
}

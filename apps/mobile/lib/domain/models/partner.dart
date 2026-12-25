import '../json_reader.dart';
import 'phonetic_rule.dart';

/// Somebody to talk to. A thing stands for them; the app shows no faces.
class Partner {
  const Partner({
    required this.id,
    required this.name,
    required this.voice,
    required this.thing,
    required this.about,
  });

  factory Partner.fromJson(Map<String, Object?> json) {
    final about = json.object('about');
    return Partner(
      id: json.text('id'),
      name: json.text('name'),
      voice: json.text('speaker'),
      thing: pictures.contains(json.text('thing')) ? json.text('thing') : 'bubbles',
      about: {for (final lang in UiLang.values) lang: about.text(lang.code)},
    );
  }

  Partner withVoice(String voice) =>
      Partner(id: id, name: name, voice: voice, thing: thing, about: about);

  /// The pictures there are; a newer server may know others.
  static const Set<String> pictures = {'piyola', 'rocket', 'registan', 'truck', 'plane', 'laptop'};

  final String id;
  final String name;

  /// Whose voice it is, as the API calls it.
  final String voice;
  final String thing;
  final Map<UiLang, String> about;
}

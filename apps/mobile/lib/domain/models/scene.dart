import '../json_reader.dart';
import 'phonetic_rule.dart';

/// Text in every language of the interface.
typedef Localized = Map<UiLang, String>;

/// Groups of scenes, in the order in which they are shown.
enum SceneGroup { dispatch, visa, other, exam }

/// A role-play: who the other person is, how they begin, and what to get done in the talk.
class Scene {
  const Scene({
    required this.slug,
    required this.group,
    required this.titles,
    required this.descriptions,
    required this.level,
    required this.isFree,
    required this.isOwn,
    required this.voice,
    required this.opening,
    required this.goals,
    required this.phrases,
    required this.thing,
  });

  factory Scene.fromJson(Map<String, Object?> json) {
    final slug = json.text('slug');
    return Scene(
      slug: slug,
      group: switch (json.text('mode')) {
        'DISPATCH' => SceneGroup.dispatch,
        'VISA' => SceneGroup.visa,
        'IELTS' || 'DTM_CEFR' => SceneGroup.exam,
        _ => SceneGroup.other,
      },
      titles: _localized(json.object('titleJson')),
      descriptions: _localized(json.object('descriptionJson')),
      level: json.text('cefrTarget'),
      isFree: json.flag('isFreeTier'),
      isOwn: json.flag('isOwn'),
      voice: json.text('speaker'),
      opening: json.text('opening'),
      goals: [
        for (final goal in json.objects('goals'))
          (id: goal.text('id'), text: _localized(goal.object('text'))),
      ],
      phrases: [
        for (final phrase in json.objects('phrases'))
          (english: phrase.text('english'), meaning: _localized(phrase.object('meaning'))),
      ],
      thing: pictures.contains(json.text('thing'))
          ? json.text('thing')
          : _things[slug] ?? 'bubbles',
    );
  }

  final String slug;
  final SceneGroup group;
  final Localized titles;
  final Localized descriptions;

  /// The CEFR level it is meant for.
  final String level;
  final bool isFree;

  /// Made by the learner, in the web app.
  final bool isOwn;

  /// Whose voice the other person has, as the API calls it.
  final String voice;

  /// The first thing the other person says.
  final String opening;
  final List<({String id, Localized text})> goals;
  final List<({String english, Localized meaning})> phrases;

  /// The picture on its card.
  final String thing;

  static Localized _localized(Map<String, Object?> json) => {
    for (final lang in UiLang.values)
      lang: json.text(lang.code).isEmpty ? json.text(UiLang.en.code) : json.text(lang.code),
  };

  /// The pictures there are, in `assets/things`. A scene of one's own can have any of them.
  static const Set<String> pictures = {
    'bag', 'bubbles', 'cap', 'coins', 'cone', 'cue', 'deck', 'diploma', 'frames', 'headset', //
    'key', 'laptop', 'medicine', 'mic', 'notebook', 'passport', 'phone', 'piyola', 'plane',
    'registan', 'scales', 'truck', 'warehouse',
  };
  static const Map<String, String> _things = {
    'ielts-part1-hometown': 'mic',
    'ielts-part2-cuecard-tech': 'cue',
    'ielts-part3-education': 'cap',
    'dtm-b2-picture-city': 'frames',
    'dtm-c1-problem-monologue': 'scales',
    'dispatch-rate-negotiation': 'truck',
    'dispatch-detention-layover': 'warehouse',
    'dispatch-dot-breakdown': 'cone',
    'visa-us-f1-student': 'passport',
    'visa-us-j1-wat': 'plane',
    'it-swe-interview': 'laptop',
    'it-upwork-client-pricing': 'coins',
    'tourism-samarkand-guide': 'registan',
    'free-talk-daily': 'piyola',
  };
}

import 'phonetic_rule.dart';

enum DrillType {
  dtmPicture,
  ieltsCueCard,
  shadowing,
}

class OfflineDrill {
  const OfflineDrill({
    required this.id,
    required this.type,
    required this.title,
    required this.promptText,
    required this.taskPoints,
    required this.tips,
    required this.prepSeconds,
    required this.speakSeconds,
  });

  final String id;
  final DrillType type;

  /// The exam's own name, which is the same in every language.
  final String title;

  /// The task as the exam gives it, in English.
  final String promptText;
  final List<String> taskPoints;

  /// Advice for the learner, in their own language.
  final Map<UiLang, List<String>> tips;
  final int prepSeconds;
  final int speakSeconds;
}

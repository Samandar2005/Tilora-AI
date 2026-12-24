import 'phonetic_rule.dart';

enum Sm2Quality {
  again(0),
  hard(3),
  good(4),
  easy(5);

  const Sm2Quality(this.score);
  final int score;
}

class Sm2Card {
  const Sm2Card({
    required this.id,
    required this.word,
    required this.ipa,
    required this.meanings,
    required this.ruleId,
    required this.exampleSentence,
    this.repetitions = 0,
    this.intervalDays = 0,
    this.easeFactor = 2.5,
    required this.nextReviewAt,
  });

  final String id;
  final String word;
  final String ipa;
  final Map<UiLang, String> meanings;
  final int ruleId;
  final String exampleSentence;
  final int repetitions;
  final int intervalDays;
  final double easeFactor;
  final DateTime nextReviewAt;

  Sm2Card copyWith({
    int? repetitions,
    int? intervalDays,
    double? easeFactor,
    DateTime? nextReviewAt,
  }) {
    return Sm2Card(
      id: id,
      word: word,
      ipa: ipa,
      meanings: meanings,
      ruleId: ruleId,
      exampleSentence: exampleSentence,
      repetitions: repetitions ?? this.repetitions,
      intervalDays: intervalDays ?? this.intervalDays,
      easeFactor: easeFactor ?? this.easeFactor,
      nextReviewAt: nextReviewAt ?? this.nextReviewAt,
    );
  }

  /// What is saved on the phone: the learner's progress, never the card's texts,
  /// so an app update can correct a text without touching the progress.
  Map<String, Object> progressToJson() => {
        'repetitions': repetitions,
        'intervalDays': intervalDays,
        'easeFactor': easeFactor,
        'nextReviewAt': nextReviewAt.toUtc().toIso8601String(),
      };

  /// This card with saved progress, or unchanged when [json] is damaged.
  Sm2Card withProgress(Object? json) {
    if (json
        case {
          'repetitions': final int repetitions,
          'intervalDays': final int intervalDays,
          'easeFactor': final num easeFactor,
          'nextReviewAt': final String nextReviewAt,
        }
        when repetitions >= 0 && intervalDays >= 0 && easeFactor >= 1.3 && easeFactor <= 3.0) {
      final due = DateTime.tryParse(nextReviewAt);
      if (due != null) {
        return copyWith(
          repetitions: repetitions,
          intervalDays: intervalDays,
          easeFactor: easeFactor.toDouble(),
          nextReviewAt: due.toUtc(),
        );
      }
    }
    return this;
  }
}

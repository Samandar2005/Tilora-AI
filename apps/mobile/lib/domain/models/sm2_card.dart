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
    required this.uzMeaning,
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
  final String uzMeaning;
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
      uzMeaning: uzMeaning,
      ruleId: ruleId,
      exampleSentence: exampleSentence,
      repetitions: repetitions ?? this.repetitions,
      intervalDays: intervalDays ?? this.intervalDays,
      easeFactor: easeFactor ?? this.easeFactor,
      nextReviewAt: nextReviewAt ?? this.nextReviewAt,
    );
  }
}

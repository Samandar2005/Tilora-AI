import '../models/sm2_card.dart';

/// SuperMemo-2 (SM-2) spaced-repetition scheduler for Tilora offline vocabulary drills.
class Sm2Scheduler {
  const Sm2Scheduler();

  Sm2Card review(Sm2Card card, Sm2Quality quality, {DateTime? now}) {
    final current = now ?? DateTime.now().toUtc();
    final q = quality.score;

    var repetitions = card.repetitions;
    var intervalDays = card.intervalDays;

    if (q < 3) {
      repetitions = 0;
      intervalDays = 1;
    } else {
      if (repetitions == 0) {
        intervalDays = 1;
      } else if (repetitions == 1) {
        intervalDays = 6;
      } else {
        intervalDays = (intervalDays * card.easeFactor).round().clamp(1, 365);
      }
      repetitions += 1;
    }

    final delta = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
    final nextEase = (card.easeFactor + delta).clamp(1.3, 3.0);

    return card.copyWith(
      repetitions: repetitions,
      intervalDays: intervalDays,
      easeFactor: nextEase,
      nextReviewAt: current.add(Duration(days: intervalDays)),
    );
  }

  List<Sm2Card> dueCards(List<Sm2Card> cards, {DateTime? now}) {
    final current = now ?? DateTime.now().toUtc();
    return cards.where((c) => !c.nextReviewAt.isAfter(current)).toList();
  }
}

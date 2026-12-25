import 'dart:math' as math;

import '../models/review_card.dart';
import 'tashkent_day.dart';

/// When a card comes back. The same rules as on the server (`computeSm2ReviewUpdate`), so that a
/// review without internet gives the day the web app would have given.
abstract final class ReviewSchedule {
  static const int _longest = 365;
  static const int _masteredFrom = 14;

  static int nextInterval(Memory memory, ReviewGrade grade) {
    if (grade == ReviewGrade.hard) return 1;
    final isEasy = grade == ReviewGrade.easy;
    if (memory.lastUsedAt == null) return isEasy ? 4 : 2;
    if (memory.intervalDays <= 2) return isEasy ? 9 : 6;
    final grown = memory.intervalDays * memory.easeFactor * (isEasy ? 1.3 : 1);
    return math.max(1, math.min(_longest, grown.round()));
  }

  static Memory review(Memory memory, ReviewGrade grade, DateTime now) {
    final quality = switch (grade) {
      ReviewGrade.hard => 2,
      ReviewGrade.good => 4,
      ReviewGrade.easy => 5,
    };
    final missed = 5 - quality;
    final ease = memory.easeFactor + 0.1 - missed * (0.08 + missed * 0.02);
    final interval = nextInterval(memory, grade);
    final isMastered =
        grade != ReviewGrade.hard &&
        (interval >= _masteredFrom ||
            (memory.status == MemoryStatus.mastered && grade == ReviewGrade.easy));
    return Memory(
      easeFactor: (math.max(1.3, math.min(3.0, ease)) * 100).round() / 100,
      intervalDays: interval,
      lastUsedAt: now.toUtc(),
      status: isMastered ? MemoryStatus.mastered : MemoryStatus.learning,
    );
  }

  static bool isDue(Memory memory, DateTime now) {
    final last = memory.lastUsedAt;
    if (last == null) return memory.status != MemoryStatus.mastered;
    return addDays(tashkentDay(last), memory.intervalDays).compareTo(tashkentDay(now)) <= 0;
  }
}

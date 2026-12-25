import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/domain/models/phonetic_rule.dart';
import 'package:tilora_mobile/domain/models/review_card.dart';
import 'package:tilora_mobile/domain/use_cases/review_schedule.dart';
import 'package:tilora_mobile/domain/use_cases/tashkent_day.dart';

void main() {
  test('a review gives the same day as on the server', () {
    // The server's own tests check these examples against its code, see vocabAndMemory.test.ts
    final examples = jsonDecode(
      File('test/fixtures/review_schedule.json').readAsStringSync(),
    ) as Map<String, Object?>;
    final reviewedAt = DateTime.parse(examples['reviewedAt']! as String);
    final cases = (examples['cases']! as List<Object?>).cast<Map<String, Object?>>();
    expect(cases, hasLength(30));
    for (final example in cases) {
      final before = Memory.fromJson(example['card']! as Map<String, Object?>);
      final grade = ReviewGrade.values.byName(example['grade']! as String);
      final after = ReviewSchedule.review(before, grade, reviewedAt);
      expect(
        {
          'easeFactor': after.easeFactor,
          'intervalDays': after.intervalDays,
          'status': after.status.code,
        },
        example['next'],
        reason: '$example',
      );
      expect(ReviewSchedule.nextInterval(before, grade), after.intervalDays);

      final dueFrom = DateTime.parse('${example['dueOn']}T00:00:00+05:00');
      expect(ReviewSchedule.isDue(after, dueFrom), isTrue, reason: '$example');
      expect(
        ReviewSchedule.isDue(after, dueFrom.subtract(const Duration(seconds: 1))),
        isFalse,
        reason: '$example',
      );
    }
  });

  test('a card that was never reviewed waits for its first review', () {
    final now = DateTime.utc(2026, 12, 25);
    expect(ReviewSchedule.isDue(const Memory(), now), isTrue);
    expect(ReviewSchedule.isDue(const Memory(status: MemoryStatus.mastered), now), isFalse);
  });

  test('days begin at midnight in Tashkent and have names in every language', () {
    expect(tashkentDay(DateTime.utc(2026, 12, 25, 18, 59)), '2026-12-25');
    expect(tashkentDay(DateTime.utc(2026, 12, 25, 19)), '2026-12-26');
    expect(addDays('2026-12-30', 3), '2027-01-02');
    expect(UiLang.values.map((lang) => dayName('2026-12-28', lang)), [
      '28-dekabr',
      '28 декабрь',
      '28 декабря',
      '28 December',
    ]);
    expect(dayName('soon', UiLang.en), 'soon');
  });
}

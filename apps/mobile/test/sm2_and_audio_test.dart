import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/data/repositories/offline_cache_repository.dart';
import 'package:tilora_mobile/data/services/audio_pipeline_service.dart';
import 'package:tilora_mobile/domain/models/phonetic_rule.dart';
import 'package:tilora_mobile/domain/models/sm2_card.dart';
import 'package:tilora_mobile/domain/use_cases/sm2_scheduler.dart';

void main() {
  group('SM-2 Spaced Repetition Scheduler', () {
    test('schedules 1d -> 6d -> ease-scaled intervals on good grades and resets on again', () {
      const scheduler = Sm2Scheduler();
      final t0 = DateTime.utc(2026, 12, 7);
      final initial = Sm2Card(
        id: 'c1',
        word: 'think',
        ipa: '/θɪŋk/',
        uzMeaning: 'o‘ylamoq',
        ruleId: 1,
        exampleSentence: 'I think so.',
        nextReviewAt: t0,
      );

      final r1 = scheduler.review(initial, Sm2Quality.good, now: t0);
      expect(r1.repetitions, equals(1));
      expect(r1.intervalDays, equals(1));

      final r2 = scheduler.review(r1, Sm2Quality.good, now: t0.add(const Duration(days: 1)));
      expect(r2.repetitions, equals(2));
      expect(r2.intervalDays, equals(6));

      final reset = scheduler.review(r2, Sm2Quality.again, now: t0.add(const Duration(days: 7)));
      expect(reset.repetitions, equals(0));
      expect(reset.intervalDays, equals(1));
    });
  });

  group('AudioPipelineService & OfflineCacheRepository', () {
    test('keeps 10 min Opus 16kbps stream strictly under 3 MB and detects silence vs speech', () {
      final pipeline = AudioPipelineService();
      final traffic10Min = pipeline.estimateTrafficMb(600);
      expect(traffic10Min, lessThan(3.0));
      expect(traffic10Min, greaterThan(0.5));

      expect(pipeline.hasSpeechEnergy([0.001, -0.002, 0.001]), isFalse);
      expect(pipeline.hasSpeechEnergy([0.12, -0.18, 0.15]), isTrue);

      // Auto-Resume drops cleanly to offlineCached after 3 failed 3G reconnect attempts
      expect(pipeline.nextReconnectDelay().inMilliseconds, equals(400));
      expect(pipeline.nextReconnectDelay().inMilliseconds, equals(800));
      expect(pipeline.nextReconnectDelay().inMilliseconds, equals(1200));
      expect(pipeline.nextReconnectDelay(), equals(Duration.zero));
      expect(pipeline.state, equals(AudioConnectionState.offlineCached));
    });

    test('contains all 12 Uzbek L1 phonetic rules across 4 scripts and offline drills', () {
      final repo = OfflineCacheRepository();
      final rules = repo.getTop12Rules();
      expect(rules, hasLength(12));
      for (final rule in rules) {
        for (final lang in UiLang.values) {
          expect(rule.titles[lang]?.isNotEmpty, isTrue);
          expect(rule.tips[lang]?.isNotEmpty, isTrue);
        }
      }
      expect(repo.getOfflineDrills().length, greaterThanOrEqualTo(3));
    });
  });
}

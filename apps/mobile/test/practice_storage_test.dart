import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tilora_mobile/data/app_settings.dart';
import 'package:tilora_mobile/data/repositories/offline_cache_repository.dart';
import 'package:tilora_mobile/domain/models/phonetic_rule.dart';
import 'package:tilora_mobile/domain/models/sm2_card.dart';
import 'package:tilora_mobile/domain/use_cases/sm2_scheduler.dart';

import 'support/fakes.dart';

const String progressKey = OfflineCacheRepository.progressKey;

void main() {
  test('the schedule grows 1 day, 6 days, then by ease, and starts again when forgotten', () {
    const scheduler = Sm2Scheduler();
    final day0 = DateTime.utc(2026, 12, 7);
    final card = Sm2Card(
      id: 'c1',
      word: 'think',
      ipa: '/θɪŋk/',
      meanings: const {},
      ruleId: 1,
      exampleSentence: 'I think so.',
      nextReviewAt: day0,
    );

    final first = scheduler.review(card, Sm2Quality.good, now: day0);
    expect((first.repetitions, first.intervalDays), (1, 1));
    final second = scheduler.review(first, Sm2Quality.good, now: day0);
    expect((second.repetitions, second.intervalDays), (2, 6));
    final third = scheduler.review(second, Sm2Quality.good, now: day0);
    expect(third.intervalDays, 15);
    final forgotten = scheduler.review(third, Sm2Quality.again, now: day0);
    expect((forgotten.repetitions, forgotten.intervalDays), (0, 1));
    expect(forgotten.nextReviewAt, day0.add(const Duration(days: 1)));
  });

  group('Review progress', () {
    test('survives a restart', () async {
      final app = await TestApp.start();
      final total = app.viewModel.allCards.length;
      app.viewModel
        ..gradeCard('card_2', Sm2Quality.easy)
        ..gradeCard('card_1', Sm2Quality.again);
      await settle();
      final before = app.viewModel.allCards;

      final reopened = (await app.restart()).viewModel;
      expect(reopened.dueCards, hasLength(total - 2));
      for (final (index, card) in reopened.allCards.indexed) {
        if (card.id != 'card_1' && card.id != 'card_2') continue;
        expect(card.progressToJson(), before[index].progressToJson());
      }
      expect(reopened.allCards[1].easeFactor, closeTo(2.6, 0.001));
    });

    test('is applied to known cards while cards added by an update start fresh', () async {
      // What a version that only knew card_1, and a since removed card, has saved
      final due = DateTime.now().toUtc().add(const Duration(days: 9)).toIso8601String();
      Map<String, Object> progress(int days) =>
          {'repetitions': 3, 'intervalDays': days, 'easeFactor': 2.1, 'nextReviewAt': due};
      final app = await TestApp.start(preferences: {
        progressKey: jsonEncode({'card_1': progress(15), 'removed_card': progress(40)}),
      });
      final cards = app.viewModel.allCards;
      expect(cards.first.intervalDays, 15);
      expect(cards.skip(1).map((card) => card.repetitions), everyElement(0));
      expect(app.viewModel.dueCards, hasLength(cards.length - 1));

      // Saving again must not forget the card this version does not have
      app.viewModel.gradeCard('card_2', Sm2Quality.good);
      await settle();
      final saved = (await SharedPreferences.getInstance()).getString(progressKey)!;
      expect(jsonDecode(saved), allOf(contains('card_1'), contains('card_2'), contains('removed_card')));
    });

    for (final (name, stored) in <(String, Object)>[
      ('broken JSON', '{"card_1": {"repet'),
      ('another JSON type', '[1, 2]'),
      ('another preference type', 42),
      ('damaged entries', '{"card_1": 5, "card_2": {"repetitions": "x"}, "card_3": null}'),
      (
        'impossible values',
        '{"card_1": {"repetitions": -1, "intervalDays": 1, "easeFactor": 99, "nextReviewAt": "2026-01-01"}}'
      ),
      (
        'a damaged date',
        '{"card_1": {"repetitions": 1, "intervalDays": 1, "easeFactor": 2.5, "nextReviewAt": "soon"}}'
      ),
    ]) {
      test('falls back to new cards on $name and can be saved again', () async {
        final app = await TestApp.start(preferences: {progressKey: stored});
        expect(app.viewModel.dueCards, hasLength(app.viewModel.allCards.length));

        app.viewModel.gradeCard('card_1', Sm2Quality.good);
        await settle();
        final reopened = await app.restart();
        expect(reopened.viewModel.allCards.first.repetitions, 1);
      });
    }

    test('keeps the good entries when one is damaged', () async {
      final due = DateTime.now().toUtc().add(const Duration(days: 3)).toIso8601String();
      final app = await TestApp.start(preferences: {
        progressKey: jsonEncode({
          'card_1': 'damaged',
          'card_2': {'repetitions': 2, 'intervalDays': 6, 'easeFactor': 2, 'nextReviewAt': due},
        }),
      });
      expect(app.viewModel.allCards[0].repetitions, 0);
      expect(app.viewModel.allCards[1].intervalDays, 6);
    });
  });

  group('Language and accent', () {
    test('survive a restart', () async {
      final app = await TestApp.start();
      app.viewModel
        ..setUiLang(UiLang.ru)
        ..setAccentTarget(AccentTarget.uk);
      await settle();
      final reopened = (await app.restart()).viewModel;
      expect(reopened.uiLang, UiLang.ru);
      expect(reopened.targetAccent, AccentTarget.uk);
    });

    test('fall back to the defaults when the saved values are damaged', () async {
      final app = await TestApp.start(preferences: {
        AppSettings.languageKey: 'klingon',
        AppSettings.accentKey: 7,
      });
      expect(app.viewModel.uiLang, UiLang.uzLatn);
      expect(app.viewModel.targetAccent, AccentTarget.us);
    });

    test('are saved to the profile', () async {
      final app = await TestApp.start(token: 'saved');
      app.viewModel.setUiLang(UiLang.en);
      await settle();
      final update = app.server.to('PATCH /api/v1/account/profile').single;
      expect(update.json, {'uiLang': 'en', 'targetAccent': 'US'});
      expect(update.authorization, 'Bearer saved');
    });

    test('chosen without a connection are sent after the next start, not overwritten', () async {
      final app = await TestApp.start(token: 'saved');
      app.server.answers['PATCH /api/v1/account/profile'] = (_) => offline();
      app.viewModel.setUiLang(UiLang.ru);
      await settle();
      app.server.requests.clear();
      app.server.answers['PATCH /api/v1/account/profile'] = (_) => jsonAnswer({'user': app.server.user});

      final reopened = await app.restart();
      await settle();
      expect(reopened.viewModel.uiLang, UiLang.ru, reason: 'the profile still says uz_latn');
      expect(
        app.server.to('PATCH /api/v1/account/profile').single.json,
        {'uiLang': 'ru', 'targetAccent': 'US'},
      );
    });

    test('are taken from the profile when nothing was chosen on this phone', () async {
      final server = FakeServer();
      server.user = {...server.user, 'uiLang': 'uz_cyrl', 'targetAccent': 'UK'};
      final app = await TestApp.start(token: 'saved', server: server);
      expect(app.viewModel.uiLang, UiLang.uzCyrl);
      expect(app.viewModel.targetAccent, AccentTarget.uk);
      expect(server.to('PATCH /api/v1/account/profile'), isEmpty);
    });
  });
}

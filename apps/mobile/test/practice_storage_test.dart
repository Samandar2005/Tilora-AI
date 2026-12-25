import 'dart:convert';

import 'package:flutter/material.dart' show ThemeMode;
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tilora_mobile/data/app_settings.dart';
import 'package:tilora_mobile/data/repositories/offline_cache_repository.dart';
import 'package:tilora_mobile/domain/models/phonetic_rule.dart';
import 'package:tilora_mobile/domain/models/review_card.dart';

import 'support/fakes.dart';

const String progressKey = OfflineCacheRepository.progressKey;

void main() {
  group('Progress of the words to start with', () {
    test('survives a restart', () async {
      final app = await TestApp.start();
      final [first, second, ...] = app.viewModel.words.words;
      final total = app.viewModel.words.dueWords.length;
      app.viewModel.words
        ..grade(second, ReviewGrade.easy)
        ..grade(first, ReviewGrade.hard);
      await settle();

      final reopened = (await app.restart()).viewModel.words;
      expect(reopened.dueWords, hasLength(total - 2));
      expect(reopened.words[0].memory.intervalDays, 1);
      expect(reopened.words[1].memory.intervalDays, 4);
      expect(reopened.words[1].memory.easeFactor, closeTo(2.6, 0.001));
      expect(app.server.requests, isEmpty, reason: 'there is no account to send it to');
    });

    test('is applied to known words while those added by an update start fresh', () async {
      // What a version that only knew card_1, and a since removed word, has saved
      final yesterday = DateTime.now().toUtc().subtract(const Duration(days: 1)).toIso8601String();
      Map<String, Object> progress(int days) => {
        'intervalDays': days,
        'easeFactor': 2.1,
        'lastUsedAt': yesterday,
        'status': 'learning',
      };
      final app = await TestApp.start(
        preferences: {
          progressKey: jsonEncode({'card_1': progress(15), 'removed_card': progress(40)}),
        },
      );
      final words = app.viewModel.words;
      expect(words.words.first.memory.intervalDays, 15);
      expect(words.words.skip(1).map((word) => word.memory.lastUsedAt), everyElement(isNull));
      expect(words.dueWords, hasLength(words.words.length - 1));

      // Saving again must not forget the word this version does not have
      words.grade(words.words[1], ReviewGrade.good);
      await settle();
      final saved = (await SharedPreferences.getInstance()).getString(progressKey)!;
      expect(
        jsonDecode(saved),
        allOf(contains('card_1'), contains('card_2'), contains('removed_card')),
      );
    });

    for (final (name, stored) in <(String, Object)>[
      ('broken JSON', '{"card_1": {"inter'),
      ('another JSON type', '[1, 2]'),
      ('another preference type', 42),
      ('damaged entries', '{"card_1": 5, "card_2": {"intervalDays": "x"}, "card_3": null}'),
      ('a damaged date', '{"card_1": {"intervalDays": 3, "lastUsedAt": "soon"}}'),
    ]) {
      test('starts again on $name and can be saved', () async {
        final app = await TestApp.start(preferences: {progressKey: stored});
        final words = app.viewModel.words;
        expect(words.dueWords, hasLength(words.words.length));

        words.grade(words.words.first, ReviewGrade.good);
        await settle();
        final reopened = await app.restart();
        expect(reopened.viewModel.words.words.first.memory.intervalDays, 2);
      });
    }

    test('stays within what is possible when the saved values are not', () async {
      final app = await TestApp.start(
        preferences: {
          progressKey:
              '{"card_1": {"intervalDays": -4, "easeFactor": 99, "lastUsedAt": "2026-01-01"}}',
        },
      );
      final memory = app.viewModel.words.words.first.memory;
      expect((memory.intervalDays, memory.easeFactor), (1, 3.0));
    });

    test('keeps the good entries when one is damaged', () async {
      final today = DateTime.now().toUtc().toIso8601String();
      final app = await TestApp.start(
        preferences: {
          progressKey: jsonEncode({
            'card_1': 'damaged',
            'card_2': {'intervalDays': 6, 'easeFactor': 2, 'lastUsedAt': today},
          }),
        },
      );
      final [first, second, ...] = app.viewModel.words.words;
      expect(first.memory.lastUsedAt, isNull);
      expect(second.memory.intervalDays, 6);
    });
  });

  group('Language, accent and look', () {
    test('survive a restart', () async {
      final app = await TestApp.start();
      app.viewModel
        ..setUiLang(UiLang.ru)
        ..setAccentTarget(AccentTarget.uk)
        ..settings.themeMode = ThemeMode.dark;
      await settle();
      final reopened = (await app.restart()).viewModel;
      expect(reopened.uiLang, UiLang.ru);
      expect(reopened.targetAccent, AccentTarget.uk);
      expect(reopened.themeMode, ThemeMode.dark);
    });

    test('fall back to the defaults when the saved values are damaged', () async {
      final app = await TestApp.start(
        preferences: {
          AppSettings.languageKey: 'klingon',
          AppSettings.accentKey: 7,
          AppSettings.themeKey: 'pink',
        },
      );
      expect(app.viewModel.uiLang, UiLang.uzLatn);
      expect(app.viewModel.targetAccent, AccentTarget.us);
      expect(app.viewModel.themeMode, ThemeMode.system);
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
      app.server.isOffline = true;
      app.viewModel.setUiLang(UiLang.ru);
      await settle();
      app.server.requests.clear();
      app.server.isOffline = false;

      final reopened = await app.restart();
      await settle();
      expect(reopened.viewModel.uiLang, UiLang.ru, reason: 'the profile still says uz_latn');
      expect(app.server.to('PATCH /api/v1/account/profile').single.json, {
        'uiLang': 'ru',
        'targetAccent': 'US',
      });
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

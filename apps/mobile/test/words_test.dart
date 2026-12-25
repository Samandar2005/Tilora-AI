import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tilora_mobile/data/app_settings.dart';
import 'package:tilora_mobile/data/local_store.dart';
import 'package:tilora_mobile/data/repositories/offline_cache_repository.dart';
import 'package:tilora_mobile/data/services/tilora_api_service.dart';
import 'package:tilora_mobile/domain/models/review_card.dart';
import 'package:tilora_mobile/l10n/app_strings.dart';
import 'package:tilora_mobile/ui/features/words/view_models/words_view_model.dart';

import 'support/fakes.dart';

void main() {
  late FakeServer server;
  late DateTime now;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    server = FakeServer();
    now = DateTime.utc(2026, 12, 25, 9);
  });

  /// The words as they are after the app was started, with what the phone has kept.
  Future<WordsViewModel> start({String? owner = 'u1'}) async {
    SharedPreferences.resetStatic();
    final store = await LocalStore.open();
    final words = WordsViewModel(
      api: TiloraApiService(baseUrl: testServer, client: server.client)..token = 'saved',
      store: store,
      settings: AppSettings(store),
      practice: OfflineCacheRepository(store: store),
      now: () => now,
    );
    addTearDown(words.dispose);
    if (owner != null) await words.open(owner);
    return words;
  }

  List<String> namesOf(List<LearnerWord> words) => [for (final word in words) word.word];
  Future<String?> kept() async =>
      (await SharedPreferences.getInstance()).getString(WordsViewModel.cacheKey);

  test('are the learner’s own words and mistakes, with what is due today', () async {
    server.words = [
      word('w1', 'reliable', 'ishonchli'),
      word('w2', 'commute', 'qatnamoq', lastUsedAt: '2026-12-24T09:00:00Z', intervalDays: 6),
    ];
    final words = await start();
    expect(words.isAccount, isTrue);
    expect(namesOf(words.words), ['reliable', 'commute']);
    expect(namesOf(words.dueWords), ['reliable']);
    expect(words.words.first.sentence, 'A reliable thing.');
    expect(words.dueMistakes.single.correct, 'I went to');
  });

  test('a review counts at once and is sent with its time', () async {
    final words = await start();
    words
      ..grade(words.words.first, ReviewGrade.good)
      ..grade(words.mistakes.single, ReviewGrade.easy);
    expect(namesOf(words.dueWords), ['commute']);
    expect(words.dueMistakes, isEmpty);
    expect(words.waiting, 2);
    await settle();
    expect(words.waiting, 0);
    expect(server.to('POST /api/v1/vocab/words/w1/review').single.json, {
      'grade': 'good',
      'at': '2026-12-25T09:00:00.000Z',
    });
    expect(server.to('POST /api/v1/mistakes/m1/review').single.json['grade'], 'easy');
  });

  test('reviews without internet wait on the phone, also when the app is closed', () async {
    final before = await start();
    server.isOffline = true;
    before
      ..grade(before.words.first, ReviewGrade.good)
      ..grade(before.mistakes.single, ReviewGrade.hard);
    await settle();
    expect(before.waiting, 2);

    now = now.add(const Duration(days: 1));
    final reopened = await start();
    expect(namesOf(reopened.words), ['reliable', 'commute'], reason: 'they are on the phone');
    expect(namesOf(reopened.dueWords), ['commute']);
    expect(reopened.words.first.memory.intervalDays, 2);
    expect(reopened.waiting, 2);
    expect(reopened.problem, Tr.errorConnection);

    server.isOffline = false;
    await reopened.refresh();
    expect(reopened.waiting, 0);
    expect(reopened.problem, isNull);
    expect(server.to('POST /api/v1/vocab/words/w1/review').last.json, {
      'grade': 'good',
      'at': '2026-12-25T09:00:00.000Z', // when it was done, not when it was sent
    });
    expect(reopened.words.first.memory.intervalDays, 2);
    expect(reopened.dueMistakes, hasLength(1), reason: 'hard ones come back the next day');
  });

  test('a card that is gone does not hold up the others', () async {
    final words = await start();
    server.answers['POST /api/v1/vocab/words/w1/review'] = (_) =>
        jsonAnswer({'error': 'NOT_FOUND'}, 404);
    words
      ..grade(words.words.first, ReviewGrade.good)
      ..grade(words.words.last, ReviewGrade.good);
    await settle();
    expect(words.waiting, 0);
    expect(server.to('POST /api/v1/vocab/words/w2/review'), hasLength(1));
  });

  test('a review is not undone by an older answer that arrives after it', () async {
    final words = await start();
    final answer = StreamController<List<int>>();
    server.answers['GET /api/v1/vocab/daily'] = (_) => http.StreamedResponse(answer.stream, 200);
    final refreshing = words.refresh();
    await settle();
    server.isOffline = true; // the review cannot be sent yet
    words.grade(words.words.first, ReviewGrade.easy);
    answer.add(utf8.encode(jsonEncode({'allWords': server.words})));
    await answer.close();
    await refreshing;
    expect(words.words.first.memory.intervalDays, 4);
    expect(namesOf(words.dueWords), ['commute']);
    expect(words.waiting, 1);
  });

  group('On a phone that several people use', () {
    test('signing out leaves nothing behind', () async {
      final words = await start();
      await words.close(keep: false);
      expect(await kept(), isEmpty);
      expect(words.isAccount, isFalse);
      expect(words.mistakes, isEmpty);
      expect(namesOf(words.words), contains('think'), reason: 'the words to start with');
    });

    test('nobody sees the words of somebody else', () async {
      final words = await start();
      await words.close(keep: true);
      server.isOffline = true;
      await words.open('u2');
      expect(words.words, isEmpty);
      expect(words.mistakes, isEmpty);
    });

    test('reviews that were waiting when the session ran out are sent after signing in', () async {
      final words = await start();
      server.isOffline = true;
      words.grade(words.words.first, ReviewGrade.good);
      await settle();
      await words.close(keep: true);
      expect(words.waiting, 0);

      server.isOffline = false;
      server.requests.clear();
      await words.open('u1');
      expect(server.to('POST /api/v1/vocab/words/w1/review'), hasLength(1));
      expect(words.waiting, 0);
    });

    test('the words of the second appear although those of the first are still loading', () async {
      final words = await start();
      final answer = StreamController<List<int>>();
      final quick = server.answers['GET /api/v1/vocab/daily']!;
      server.answers['GET /api/v1/vocab/daily'] = (_) => http.StreamedResponse(answer.stream, 200);
      final refreshing = words.refresh();
      await settle();
      server.answers['GET /api/v1/vocab/daily'] = quick;
      server.words = [word('w9', 'harvest', 'hosil')];
      await words.open('u2');
      expect(namesOf(words.words), ['harvest']);
      answer.add(utf8.encode('{"allWords": []}'));
      await answer.close();
      await refreshing;
      expect(namesOf(words.words), ['harvest']);
    });
  });

  for (final (name, stored) in [
    ('broken JSON', '{"owner": "u1", "words": ['),
    ('entries of other types', '{"owner": "u1", "words": [5, null], "waiting": [{"id": 3}]}'),
  ]) {
    test('come from the server when the phone has kept $name', () async {
      SharedPreferences.setMockInitialValues({WordsViewModel.cacheKey: stored});
      final words = await start();
      expect(namesOf(words.words), ['reliable', 'commute']);
      expect(words.waiting, 0);
    });
  }

  test('a word of one’s own is added once', () async {
    final words = await start();
    server.answers['POST /api/v1/vocab/words'] = (request) =>
        jsonAnswer({'word': word('w3', request.json['text']! as String, 'topmoq'), 'added': true});
    final added = await words.add(' figure out ');
    expect((added.word.word, added.isNew), ('figure out', true));
    expect(server.to('POST /api/v1/vocab/words').single.json, {'text': 'figure out'});
    expect(namesOf(words.words), ['figure out', 'reliable', 'commute']);

    server.answers['POST /api/v1/vocab/words'] = (_) =>
        jsonAnswer({'word': word('w1', 'reliable', 'ishonchli'), 'added': false});
    expect((await words.add('reliable', meaning: 'ishonchli')).isNew, isFalse);
    expect(server.to('POST /api/v1/vocab/words').last.json['meaning'], 'ishonchli');
    expect(words.words, hasLength(3));
  });

  test('something that was no mistake goes, and comes back when that could not be saved', () async {
    final words = await start();
    server.answers['DELETE /api/v1/mistakes/m1'] = (_) => offline();
    await words.removeMistake(words.mistakes.single);
    expect(words.mistakes, hasLength(1));
    expect(words.problem, Tr.errorConnection);

    server.answers['DELETE /api/v1/mistakes/m1'] = (_) => jsonAnswer({'ok': true});
    await words.removeMistake(words.mistakes.single);
    expect(words.mistakes, isEmpty);
    expect(await kept(), isNot(contains('I went to')));
  });
}

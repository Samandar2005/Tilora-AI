import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/data/services/tilora_api_service.dart';
import 'package:tilora_mobile/domain/models/review_card.dart';
import 'package:tilora_mobile/domain/models/scene.dart';
import 'package:tilora_mobile/domain/models/today.dart';
import 'package:tilora_mobile/l10n/app_strings.dart';
import 'package:tilora_mobile/ui/core/speaking_view_model.dart';
import 'package:tilora_mobile/ui/features/homework/homework_view_model.dart';
import 'package:tilora_mobile/ui/features/scenes/view_models/scene_view_model.dart';

import 'support/fakes.dart';

void main() {
  late TestApp app;

  Future<void> start([FakeServer? server]) async {
    app = await TestApp.start(token: 'saved', server: server);
    await app.arrive();
  }

  /// Says something and lets the answer arrive.
  Future<void> speak(SpeakingViewModel viewModel) async {
    await viewModel.toggleMicrophone();
    app.recorder.hear(pcm(1500));
    await settle();
    await viewModel.toggleMicrophone();
    await settle();
  }

  group('A scene', () {
    late SceneViewModel talk;

    Future<void> enter([FakeServer? server]) async {
      await start(server);
      talk = app.viewModel.playScene(app.viewModel.hub.scenes.first);
      addTearDown(talk.dispose);
      await talk.open();
    }

    List<String> lines() => [for (final line in talk.lines) line.text];

    test('is opened by the other person, who knows what was said before', () async {
      await enter();
      expect(lines(), ['Hi, this is Mike.']);
      expect(talk.isUnderWay, isFalse);

      expect(await talk.sendText(' I need 2,500. '), isTrue);
      final sent = app.server.to('POST /api/v1/chat/turn').single.json;
      expect(sent['scenarioSlug'], 'dispatch-rate-negotiation');
      expect(sent['userUtterance'], 'I need 2,500.');
      expect(sent['history'], [
        {'role': 'ai', 'text': 'Hi, this is Mike.'},
      ]);
      expect(lines(), ['Hi, this is Mike.', 'I need 2,500.', 'Best I can do is 2,100.']);
      await settle();
      expect(app.player.played.last.text, 'Best I can do is 2,100.');
      expect(app.server.to('POST /api/v1/tts/speak').last.json['speaker'], 'man');
    });

    test('keeps the goals that were reached and is saved as the web app saves it', () async {
      await enter();
      await talk.sendText('How heavy is it?');
      expect(talk.isDone('g1'), isTrue);
      expect(talk.goalsReached, 1);
      await settle();
      final saved = app.server.to('POST /api/v1/coach/conversations').single.json;
      expect(saved, isNot(contains('id')));
      expect(saved['kind'], 'roleplay');
      expect(saved['contextPreset'], 'dispatch-rate-negotiation');
      expect(saved['historyJson'], hasLength(3));
      final turns = (saved['turnsJson']! as List<Object?>).cast<Map<String, Object?>>();
      expect(turns[1]['heardText'], 'How heavy is it?');
      expect(turns.last, containsPair('goalsDone', ['g1']));

      // Spoken this time, in the same talk
      app.player.finish();
      await settle();
      await speak(talk);
      final sent = app.server.to('POST /api/v1/chat/voice-turn').single;
      expect(sent.fields['goalsDone'], 'g1');
      expect(jsonDecode(sent.fields['historyJson']!), hasLength(3));
      expect(sent.file.name, 'audio');
      expect(lines(), contains('I need a better rate'));
      expect(app.server.to('POST /api/v1/coach/conversations').last.json['id'], 'scene-talk');
      expect(app.server.voiceBuffers.single, everyElement(0), reason: 'the voice is wiped');
    });

    test('goes on where it was left, here or in the web app', () async {
      final server = FakeServer();
      server.answers['GET /api/v1/coach/conversations'] = (request) => jsonAnswer({
        'threads': [
          if (request.query['kind'] == 'roleplay')
            for (final slug in ['visa-us-f1-student', 'dispatch-rate-negotiation'])
              {'id': 'talk of $slug', 'contextPreset': slug},
        ],
      });
      server.answers['GET /api/v1/coach/conversations/talk%20of%20dispatch-rate-negotiation'] =
          (_) => jsonAnswer({
            'thread': {
              'historyJson': [
                {'role': 'ai', 'text': 'Hi, this is Mike.'},
                {'role': 'user', 'text': 'What does it weigh?'},
                {'role': 'ai', 'text': '40,000 pounds.'},
              ],
              'turnsJson': [
                {'id': 'rp_0'},
                {
                  'id': 'rp_2',
                  'goalsDone': ['g1'],
                },
              ],
            },
          });
      await enter(server);
      expect(lines().last, '40,000 pounds.');
      expect(talk.isUnderWay, isTrue);
      expect(talk.isDone('g1'), isTrue);

      // Once more from the beginning; the earlier talk stays as it is
      await talk.startAgain();
      expect(lines(), ['Hi, this is Mike.']);
      expect(talk.goalsReached, 0);
      await talk.sendText('Hello');
      await settle();
      expect(server.to('POST /api/v1/coach/conversations').last.json, isNot(contains('id')));
    });

    test('stays as it was when an answer could not be sent', () async {
      await enter();
      app.server.isOffline = true;
      expect(await talk.sendText('Hello'), isFalse);
      expect(lines(), ['Hi, this is Mike.']);
      expect(talk.problem, Tr.errorConnection);
    });

    test('never sends more lines than the server takes', () async {
      await enter();
      for (var i = 0; i < 18; i += 1) {
        await talk.sendText('Line $i');
        await talk.skipVoice();
      }
      expect(talk.lines, hasLength(30));
      expect(app.server.to('POST /api/v1/chat/turn').last.json['history'], hasLength(30));
    });

    test('of the Pro plan opens for Pro, or when a teacher has given it', () async {
      await start();
      Scene visa() => app.viewModel.hub.sceneOf('visa-us-f1-student')!;
      expect(app.viewModel.canPlay(app.viewModel.hub.scenes.first), isTrue);
      expect(app.viewModel.canPlay(visa()), isFalse);

      app.server.homework = [
        homeworkItem('h1', {'kind': 'scene', 'slug': 'visa-us-f1-student'}),
      ];
      await app.viewModel.hub.refreshToday();
      expect(app.viewModel.canPlay(visa()), isTrue);

      app.server.homework = [];
      app.server.user = {...app.server.user, 'isPro': true};
      await app.viewModel.refreshToday();
      expect(app.viewModel.canPlay(visa()), isTrue);
    });
  });

  group('Homework', () {
    Future<HomeworkViewModel> open(Map<String, Object?> item) async {
      final server = FakeServer()..homework = [item];
      await start(server);
      final task = app.viewModel.answerHomework(app.viewModel.hub.homework.single);
      addTearDown(task.dispose);
      return task;
    }

    test('is answered aloud and marked at once; the best mark stays', () async {
      final task = await open(homeworkItem('h1', {'kind': 'speak'}, score: 60, attempts: 1));
      app.server.answers['POST /api/v1/homework/h1/answer'] = (_) => jsonAnswer({
        'score': 45,
        'detail': markedAnswer,
        'result': {'score': 60, 'attempts': 2},
      });
      expect(task.best, 60);

      // A long answer has pauses, so silence does not end it
      await task.toggleMicrophone();
      app.recorder
        ..hear(pcm(1500))
        ..hear(silence(3000));
      await settle();
      expect(task.isRecording, isTrue);
      await task.toggleMicrophone();
      await settle();

      expect(app.server.to('POST /api/v1/homework/h1/answer').single.file.name, 'audio');
      expect((task.score, task.best), (45, 60));
      final answer = task.answer!;
      expect((answer.content, answer.grammar, answer.vocabulary), (8, 6, 7));
      expect(answer.clearPercent, 90);
      expect(answer.mistakes.single.correct, 'I went to');
      expect(task.canTry, isTrue);
    });

    test('takes five answers', () async {
      final task = await open(homeworkItem('h1', {'kind': 'speak'}, score: 60, attempts: 5));
      expect(task.canTry, isFalse);
      expect(task.isClosed, isFalse);
    });

    test('that is late can still be handed in, but not improved', () async {
      expect((await open(homeworkItem('h1', {'kind': 'speak'}, isLate: true))).canTry, isTrue);
      final done = homeworkItem('h1', {'kind': 'speak'}, score: 40, attempts: 1, isLate: true);
      final task = await open(done);
      expect(task.canTry, isFalse);
      expect(task.isClosed, isTrue);
    });

    test('that still has to be done comes first; an unknown kind is left out', () async {
      final server = FakeServer()
        ..homework = [
          homeworkItem('late', {'kind': 'speak'}, isLate: true),
          homeworkItem('done', {'kind': 'sound', 'ruleId': 3}, score: 100),
          homeworkItem('poem', {'kind': 'poem'}),
          homeworkItem('weak', {'kind': 'exam', 'exam': 'IELTS'}, score: 40),
          homeworkItem('new', {
            'kind': 'words',
            'words': [
              {'word': 'reliable'},
            ],
          }),
        ];
      await start(server);
      final homework = app.viewModel.hub.homework;
      expect(homework.map((item) => item.id), ['weak', 'new', 'late', 'done']);
      expect(homework.first.isIelts, isTrue);
      expect(homework[1].words, ['reliable']);
      expect(homework.last.ruleId, 3);
    });
  });

  group('A sound', () {
    test('is practised with three words of the course', () async {
      await start();
      app.server.answers['GET /api/v1/sounds/1/course'] = (_) => jsonAnswer({
        'course': {
          'words': ['{th}ink', '{th}ree', 'mon{th}', 'heal{th}', '{th}anks', 'too{th}'],
        },
      });
      app.server.answers['POST /api/v1/sounds/1/say'] = (_) => jsonAnswer({
        'words': [
          {'word': 'think', 'score': 41.6, 'heard': 's'},
          {'word': 'three', 'score': 92, 'heard': 'θ'},
          {'word': 'month', 'score': null, 'heard': ''},
        ],
        'score': 67,
        'isPassed': true,
      });
      final sound = app.viewModel.practiseSound(1);
      addTearDown(sound.dispose);
      await sound.open();
      final words = sound.words;
      expect(words.toSet(), hasLength(3));

      await speak(sound);
      final sent = app.server.to('POST /api/v1/sounds/1/say').single.fields;
      expect(sent['step'], 'word');
      const course = ['{th}ink', '{th}ree', 'mon{th}', 'heal{th}', '{th}anks', 'too{th}'];
      expect([for (final place in sent['items']!.split(',')) course[int.parse(place)]], words);
      final result = sound.result!;
      expect(result.words.map((word) => word.score), [42, 92, null]);
      expect(result.words.first.heard, 's');
      expect(result.weakest, 'think');

      sound.another();
      expect(sound.result, isNull);
      expect(sound.words.toSet().intersection(words.toSet()), isEmpty);
    });

    test('has no practice when the course could not be loaded', () async {
      await start();
      final sound = app.viewModel.practiseSound(1);
      addTearDown(sound.dispose);
      await sound.open();
      expect(sound.words, isEmpty);
    });
  });

  group('The day', () {
    test('lists first what this app can do', () async {
      await start();
      final hub = app.viewModel.hub;
      expect(hub.plan!.map((step) => step.kind), [
        PlanKind.words,
        PlanKind.sound,
        PlanKind.talk,
        PlanKind.level,
      ]);
      expect(hub.plan![2].done, isTrue);
      expect(hub.soundScores, {1: 58}, reason: 'the other one was never measured');
    });

    test('keeps what it knew when one part does not arrive', () async {
      await start();
      app.server.answers['GET /api/v1/plan/today'] = (_) => jsonAnswer({'error': 'x'}, 500);
      app.server.homework = [
        homeworkItem('h1', {'kind': 'speak'}),
      ];
      await app.viewModel.refreshToday();
      expect(app.viewModel.hub.plan, hasLength(4));
      expect(app.viewModel.hub.homework, hasLength(1));
    });

    test('is asked for after the reviews that were waiting were sent', () async {
      await start();
      app.server.isOffline = true;
      final words = app.viewModel.words;
      words.grade(words.words.first, ReviewGrade.good);
      await settle();
      app.server.isOffline = false;
      await app.viewModel.refreshToday();
      final routes = [for (final request in app.server.requests) request.route];
      expect(routes.first, 'POST /api/v1/vocab/words/w1/review');
      expect(routes, contains('GET /api/v1/plan/today'));
    });
  });

  test('answers of the server become problems the app can explain', () async {
    await start();
    for (final (status, code, error) in [
      (404, 'WRONG_CODE', ApiError.wrongCode),
      (409, 'OWN_GROUP', ApiError.ownGroup),
      (409, 'GROUP_FULL', ApiError.groupFull),
      (409, 'NO_ATTEMPTS_LEFT', ApiError.noAttemptsLeft),
      (409, 'HOMEWORK_CLOSED', ApiError.homeworkClosed),
      (422, 'ANSWER_TOO_SHORT', ApiError.tooShort),
      (403, 'PRO_ONLY', ApiError.needsPro),
      (404, 'NOT_FOUND', ApiError.gone),
      (413, 'TOO_LARGE', ApiError.invalidInput),
      (502, 'BAD_GATEWAY', ApiError.server),
    ]) {
      app.server.answers['POST /api/v1/groups/join'] = (_) => jsonAnswer({'error': code}, status);
      await expectLater(
        app.api.joinGroup('K7M2PX'),
        throwsA(isA<ApiException>().having((e) => e.error, 'error', error)),
        reason: code,
      );
    }
  });
}

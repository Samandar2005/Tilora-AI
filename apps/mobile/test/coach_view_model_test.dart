import 'dart:async';

import 'package:fake_async/fake_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/domain/models/coach_turn.dart';
import 'package:tilora_mobile/domain/models/phonetic_rule.dart';
import 'package:tilora_mobile/l10n/app_strings.dart';
import 'package:tilora_mobile/ui/core/speaking_view_model.dart';
import 'package:tilora_mobile/ui/features/coach/view_models/coach_view_model.dart';
import 'package:tilora_mobile/ui/features/home/view_models/app_view_model.dart';

import 'support/fakes.dart';

void main() {
  late TestApp app;
  late CoachViewModel coach;

  Future<void> start([FakeServer? server]) async {
    app = await TestApp.start(token: 'saved', server: server);
    app.viewModel.setTab(AppTab.talk);
    coach = app.viewModel.coach;
    await app.arrive();
  }

  /// Taps the microphone, says something and waits for the answer. The voices are left playing.
  Future<void> speak() async {
    await coach.toggleMicrophone();
    app.recorder.hear(pcm(1000));
    app.recorder.hear(silence(1600));
    await settle();
  }

  Future<void> finishVoices() async {
    while (app.player.isPlaying) {
      app.player.finish();
      await settle();
    }
  }

  group('Partners', () {
    List<Object?> voices() => [
      for (final request in app.server.to('POST /api/v1/tts/speak')) request.json['speaker'],
    ];

    test('say hello when they are chosen, and begin the talk in their own voice', () async {
      await start();
      await settle();
      expect(coach.partners.map((partner) => partner.name), ['Emma', 'Jack', 'Grace', 'Leo']);
      expect(coach.partner!.name, 'Emma');

      unawaited(coach.choose(coach.partners[1]));
      await settle();
      expect(app.player.played.last.text, 'Hi! I’m Jack.');
      unawaited(coach.begin()); // does not wait for the end of the hello
      await settle();
      final request = app.server.to('POST /api/v1/coach/open').single;
      expect(request.json, {
        'partner': 'jack',
        'conversationContext': 'daily_life',
        'uiLang': 'uz_latn',
        'targetAccent': 'US',
      });
      expect(coach.turns.single.partnerReply, 'Hi! How was your day?');
      expect(coach.turns.single.learnerText, isEmpty);
      expect(coach.turns.single.ideas, ['It was good, thank you.']);
      expect(coach.answersCount, 0);
      expect(coach.phase, SpeakingPhase.playing);
      await finishVoices();

      await coach.sendText('It was good');
      await settle();
      expect(app.server.coachTurns.single.fields, containsPair('threadId', 'thread-1'));
      expect(voices(), everyElement('man'));
      expect(coach.answersCount, 1);
    });

    test('are the ones the learner had last, also on another device', () async {
      final server = FakeServer()..user['partner'] = 'grace';
      await start(server);
      await settle();
      expect(coach.partner!.name, 'Grace');
      await coach.startOver();
      expect(coach.partner!.name, 'Grace');
    });

    test('are not needed for a talk', () async {
      final server = FakeServer();
      server.answers.remove('GET /api/v1/partners');
      await start(server);
      await settle();
      expect(coach.partner, isNull);
      await coach.sendText('Hello');
      expect(app.server.coachTurns.single.fields, isNot(contains('partner')));
    });

    test('that cannot begin leave the learner where they were', () async {
      await start();
      await settle();
      app.server.answers['POST /api/v1/coach/open'] = (_) => offline();
      await coach.begin();
      expect(coach.turns, isEmpty);
      expect(coach.problem, Tr.errorConnection);
      expect(coach.phase, SpeakingPhase.idle);

      // Dropped while the first line is on its way
      app.server.answers['POST /api/v1/coach/open'] = (_) => jsonAnswer(opening());
      final beginning = coach.begin();
      await coach.startOver();
      await beginning;
      await settle();
      expect(coach.turns, isEmpty);
    });
  });

  group('Help', () {
    const route = 'POST /api/v1/coach/how-to-say';
    setUp(() async {
      await start();
      await coach.sendText('Hello');
      await settle();
      await finishVoices();
    });

    test('puts a question asked aloud into English, and is no part of the talk', () async {
      final asking = coach.askHow();
      await settle();
      expect(coach.isAsking, isTrue);
      expect(app.recorder.isRecording, isTrue);
      app.recorder.hear(pcm(1000));
      app.recorder.hear(silence(1600));
      await asking;
      await settle();
      final sent = app.server.to(route).single;
      expect(sent.fields, {'threadId': 'thread-1', 'uiLang': 'uz_latn', 'targetAccent': 'US'});
      expect(sent.file.name, 'audio');
      expect(app.server.voiceBuffers.last, everyElement(0));
      expect(coach.isAsking, isFalse);
      expect(coach.given!.phrases.first, 'I can’t come tomorrow.');
      expect(coach.phase, SpeakingPhase.idle);
      expect(app.server.coachTurns, hasLength(1));

      await coach.sendText(coach.given!.phrases.first);
      await settle();
      expect(coach.given, isNull, reason: 'it has been said');
      expect(app.server.coachTurns, hasLength(2));
    });

    test('takes a written question, and never shows it as said to the partner', () async {
      coach.isTyping = true;
      await coach.askHow();
      expect(app.recorder.isRecording, isFalse);
      final pending = <String?>[];
      void note() => pending.add(coach.pendingText);
      coach.addListener(note);
      expect(await coach.sendText('ertaga kela olmayman'), isTrue);
      coach.removeListener(note);
      expect(pending.skip(1), everyElement(isNull));
      expect(app.server.to(route).single.json['text'], 'ertaga kela olmayman');
      expect(coach.given!.heard, startsWith('Men ertaga'));
      await coach.endHelp();
      expect(coach.given, isNull);
    });

    test('asks to write when nobody can hear the language, and to try again', () async {
      app.server.answers[route] = (_) => jsonAnswer({'error': 'WRITE_INSTEAD'}, 503);
      unawaited(coach.askHow());
      await settle();
      app.recorder.hear(pcm(1000));
      app.recorder.hear(silence(1600));
      await settle();
      expect(coach.problem, Tr.errorWriteInstead);
      expect((coach.isAsking, coach.isTyping), (true, true));

      app.server.answers[route] = (_) => jsonAnswer({'error': 'NOT_UNDERSTOOD'}, 422);
      expect(await coach.sendText('asdf'), isFalse);
      expect(coach.problem, Tr.errorNotUnderstood);
      expect(coach.isAsking, isFalse);
    });

    test('can be left, and then the microphone is off', () async {
      unawaited(coach.askHow());
      await settle();
      await coach.endHelp();
      await settle();
      expect(app.recorder.isRecording, isFalse);
      expect(coach.isAsking, isFalse);
      expect(coach.phase, SpeakingPhase.idle);
      expect(app.server.to(route), isEmpty);
    });

    test('says a line again more simply and slowly, and asks for it once', () async {
      unawaited(coach.saySimpler(coach.turns.single));
      await settle();
      final sent = app.server.to('POST /api/v1/coach/simpler').single.json;
      expect((sent['threadId'], sent['turnId']), ('thread-1', 'turn-1'));
      final simpler = coach.turns.single.simpler!;
      expect(simpler.text, 'Do you like it? Tell me why.');
      expect(simpler.words.single.meaning, 'nega, nima uchun');
      expect(app.server.to('POST /api/v1/tts/speak').last.json['speed'], 0.75);
      expect(coach.phase, SpeakingPhase.playing);
      expect(coach.turns.single.review, isNotNull);
      await finishVoices();
      unawaited(coach.saySimpler(coach.turns.single));
      await settle();
      expect(app.server.to('POST /api/v1/coach/simpler'), hasLength(1));
    });
  });

  group('A mistake', () {
    const route = 'POST /api/v1/coach/fix';
    setUp(() async {
      await start();
      app.server.answers['POST /api/v1/coach/turn'] = (_) =>
          lines(talkEvents(hint: 'Qisqaroq ayting'));
      await coach.sendText('I think it is good');
      await settle();
      await finishVoices();
    });

    test('is put right by the learner, with a closer hint after a wrong try', () async {
      expect(coach.turns.single.openMistake!.hint, 'Qisqaroq ayting');
      coach.isTyping = true;
      await coach.beginFix(coach.turns.single);
      expect(coach.fixing!.id, 'turn-1');
      expect(await coach.sendText('it is good'), isTrue);
      expect(app.server.to(route).single.json, {
        'threadId': 'thread-1',
        'turnId': 'turn-1',
        'uiLang': 'uz_latn',
        'text': 'it is good',
        'giveUp': false,
      });
      expect(coach.fixing!.nextHint, 'Qisqa shakl: i… good');
      expect(coach.turns.single.openMistake, isNotNull);

      expect(await coach.sendText('it’s good'), isTrue);
      expect(coach.fixing, isNull);
      expect(coach.turns.single.mistakeEnd, MistakeEnd.self);
      expect(coach.turns.single.openMistake, isNull);
      expect(app.server.coachTurns, hasLength(1), reason: 'the partner hears none of it');
      await coach.sendText('And you?');
      expect(app.server.coachTurns, hasLength(2));
    });

    test('is put right aloud', () async {
      app.server.answers[route] = (_) => jsonAnswer({'by': 'self', 'tries': 1, 'hint': ''});
      unawaited(coach.beginFix(coach.turns.single));
      await settle();
      expect(app.recorder.isRecording, isTrue);
      app.recorder.hear(pcm(1000));
      app.recorder.hear(silence(1600));
      await settle();
      final sent = app.server.to(route).single;
      expect(sent.fields, {'threadId': 'thread-1', 'turnId': 'turn-1', 'uiLang': 'uz_latn'});
      expect(sent.file.name, 'audio');
      expect(coach.turns.single.mistakeEnd, MistakeEnd.self);
      expect(coach.phase, SpeakingPhase.idle);
    });

    test('can be shown, or left alone', () async {
      unawaited(coach.beginFix(coach.turns.single));
      await settle();
      await coach.endHelp();
      expect(coach.fixing, isNull);
      expect(app.recorder.isRecording, isFalse);
      await coach.showAnswer(coach.turns.single);
      expect(app.server.to(route).single.json['giveUp'], isTrue);
      expect(coach.turns.single.mistakeEnd, MistakeEnd.shown);
      expect(coach.turns.single.review, isNotNull);
    });

    test('of a rule that was right this time is praised until the next answer', () async {
      app.server.answers['POST /api/v1/coach/turn'] = (_) =>
          lines(talkEvents(turnId: 'turn-2', practisedRule: 'O‘tgan zamon'));
      await coach.sendText('I went home');
      await settle();
      expect(coach.practisedRule, 'O‘tgan zamon');
      app.server.answers['POST /api/v1/coach/turn'] = (_) => lines(talkEvents(turnId: 'turn-3'));
      await coach.sendText('Yes');
      await settle();
      expect(coach.practisedRule, isEmpty);
    });

    test('shows of a call only what was listened to again', () {
      CoachTurn said(Object? clarity) => CoachTurn.saved({
        'id': 't1',
        'heardText': 'I go to work by bus',
        'aiReply': 'Every day?',
        'live': true,
        'intelligibilityPct': clarity,
        'pinpointFixes': [
          {'word': 'work', 'wrong_part': '/w/ → /v/', 'how_to_fix_uz': 'Lablarni yumaloqlang.'},
        ],
      });
      expect(said(null).review, isNull);
      expect(said(71).review?.clearPercent, 71);
      expect(said(71).review?.fixes.single.word, 'work');
    });

    test('is remembered as settled, and has no riddle in older talks', () {
      CoachTurn saved(Object? hint, Object? fix) => CoachTurn.saved({
        'id': 't',
        'heardText': 'I go',
        'aiReply': 'Oh',
        'typed': true,
        'mistakes': [
          {'said': 'I go', 'correct': 'I went', 'why': '', 'hint': hint},
        ],
        'fix': fix,
      });
      expect(saved('Qachon?', null).openMistake, isNotNull);
      expect(saved('Qachon?', {'by': null, 'tries': 1}).openMistake, isNotNull);
      expect(saved('Qachon?', {'by': 'self', 'tries': 1}).mistakeEnd, MistakeEnd.self);
      expect(saved(null, null).openMistake, isNull);
    });
  });

  group('Recording', () {
    setUp(start);

    test('is sent by itself after the learner goes quiet, with its real length', () async {
      await coach.toggleMicrophone();
      expect(coach.phase, SpeakingPhase.listening);

      final speech = pcm(2300);
      app.recorder.hear(speech);
      await settle();
      expect(coach.phase, SpeakingPhase.hearing);
      expect(coach.micLevel.value, greaterThan(0.5));
      expect(app.server.coachTurns, isEmpty);

      app.recorder.hear(silence(1500));
      await settle();
      expect(app.recorder.isRecording, isFalse);

      final sent = app.server.coachTurns.single;
      expect(sent.authorization, 'Bearer saved');
      expect(sent.file.name, 'audio');
      expect(sent.file.headers, contains('audio/wav'));
      expect(sent.file.bytes.sublist(44, 44 + speech.length), pcm(2300));
      expect(sent.fields, {
        'activeSpeechSec': '3', // 2.3 s of speech and 0.9 s of silence, rounded up
        'partner': 'emma',
        'conversationContext': 'daily_life',
        'targetAccent': 'US',
        'uiLang': 'uz_latn',
        'optInDataset': 'false',
      });
    });

    test('is sent by a second tap', () async {
      await coach.toggleMicrophone();
      app.recorder.hear(pcm(1000));
      await settle();
      await coach.toggleMicrophone();
      expect(app.server.coachTurns, hasLength(1));
      expect(app.recorder.isRecording, isFalse);
    });

    test('without speech is never sent, and the learner is told', () async {
      await coach.toggleMicrophone();
      app.recorder.hear(silence(4000));
      await settle();
      expect(coach.phase, SpeakingPhase.listening, reason: 'still waiting for the first word');

      await coach.toggleMicrophone();
      await settle();
      expect(app.server.coachTurns, isEmpty);
      expect(coach.problem, Tr.errorNoSpeech);
      expect(coach.phase, SpeakingPhase.idle);
    });

    test('is overwritten in memory after it was used, also when sending failed', () async {
      final chunk = pcm(1000);
      await coach.toggleMicrophone();
      app.recorder.hear(chunk);
      await settle();
      expect(chunk, everyElement(0), reason: 'what the microphone delivered');

      await coach.toggleMicrophone();
      expect(app.server.coachTurns.single.file.bytes, contains(isNot(0)));
      expect(app.server.voiceBuffers.single, everyElement(0), reason: 'the WAV file');

      await finishVoices();
      app.server.answers['POST /api/v1/coach/turn'] = (_) => offline();
      await speak();
      expect(coach.problem, Tr.errorConnection);
      expect(app.server.voiceBuffers, hasLength(2));
      expect(app.server.voiceBuffers.last, everyElement(0));
    });

    test('does not start without permission', () async {
      app.recorder.allowed = false;
      await coach.toggleMicrophone();
      expect(coach.problem, Tr.errorMicDenied);
      expect(coach.phase, SpeakingPhase.idle);
      expect(app.log, isEmpty);

      // Allowed in the phone's settings meanwhile
      app.recorder.allowed = true;
      await coach.toggleMicrophone();
      expect(coach.problem, isNull);
      expect(coach.phase, SpeakingPhase.listening);
    });

    test('tells the learner when the microphone does not work', () async {
      app.recorder.broken = true;
      await coach.toggleMicrophone();
      expect(coach.problem, Tr.errorMicFailed);
      expect(coach.phase, SpeakingPhase.idle);
    });

    test('includes what the microphone delivers while it is switched off', () async {
      await coach.toggleMicrophone();
      app.recorder.hear(pcm(1000));
      await settle();
      app.recorder.hear(pcm(300)); // still on its way when the learner taps
      await coach.toggleMicrophone();
      expect(app.server.coachTurns.single.file.bytes, hasLength(44 + 1300 * 32));
    });

    test('is sent when the microphone disappears in the middle', () async {
      await coach.toggleMicrophone();
      app.recorder.hear(pcm(1000));
      await app.recorder.microphone!.close();
      await settle();
      expect(app.server.coachTurns, hasLength(1));
      await finishVoices();

      await coach.toggleMicrophone();
      app.recorder.microphone!.addError(StateError('unplugged'));
      await settle();
      expect(coach.problem, Tr.errorMicFailed);
      expect(app.recorder.isRecording, isFalse);
      expect(app.server.coachTurns, hasLength(1));
    });
  });

  test('a recording ends after 60 seconds at the latest', () {
    fakeAsync((time) {
      start();
      time
        ..flushMicrotasks()
        ..elapse(const Duration(milliseconds: 1));
      coach.toggleMicrophone();
      time.flushMicrotasks();
      for (var second = 0; second < 59; second += 1) {
        app.recorder.hear(pcm(1000, amplitude: 0.1));
        time.elapse(const Duration(seconds: 1));
      }
      expect(coach.phase, SpeakingPhase.hearing);
      expect(app.server.coachTurns, isEmpty);

      time
        ..elapse(const Duration(seconds: 1))
        ..flushMicrotasks();
      expect(app.recorder.isRecording, isFalse);
      expect(app.server.coachTurns, hasLength(1));
    });
  });

  group('Conversation', () {
    setUp(start);

    test('shows the partner’s answer at once and says it; the corrections follow', () async {
      final events = StreamController<Map<String, Object?>>();
      app.server.answers['POST /api/v1/coach/turn'] = (_) => slowLines(events);
      final [heard, reply, analysis] = talkEvents();
      await speak();
      expect(coach.phase, SpeakingPhase.thinking);

      events.add(heard);
      await settle();
      expect(coach.pendingText, 'I sink it is good');
      expect(coach.turns, isEmpty);

      events.add(reply);
      await settle();
      expect(coach.pendingText, isNull);
      expect(coach.turns.single.learnerText, 'I sink it is good');
      expect(coach.turns.single.partnerReply, 'Why do you like it?');
      expect(coach.turns.single.ideas, ['Because it is fast.']);
      expect(coach.turns.single.isReviewing, isTrue);
      expect(coach.phase, SpeakingPhase.playing);
      expect(app.player.played.single, (text: 'Why do you like it?', mimeType: 'audio/mpeg'));
      await finishVoices();
      expect(coach.phase, SpeakingPhase.idle);

      // The next answer can be given while the last one is still being looked at
      await coach.toggleMicrophone();
      events.add(analysis);
      await settle();
      expect(coach.phase, SpeakingPhase.listening);
      final review = coach.turns.single.review!;
      expect(coach.turns.single.isReviewing, isFalse);
      expect(review.clearPercent, 82);
      expect(review.fixes.single.word, 'think');
      expect(review.mistakes.single.correct, 'it’s good');
      expect(review.betterVariant, 'I reckon it’s pretty good');
      await events.close();
    });

    test('goes on without corrections when they cannot be made or never arrive', () async {
      app.server.answers['POST /api/v1/coach/turn'] = (_) => lines(talkEvents(analysed: false));
      await speak();
      await finishVoices();
      expect(coach.turns.single.review, isNull);
      expect(coach.turns.single.isReviewing, isFalse);

      app.server.answers['POST /api/v1/coach/turn'] = (_) =>
          lines(talkEvents(turnId: 'turn-2').take(2).toList()); // the connection was cut
      await speak();
      await finishVoices();
      expect(coach.turns, hasLength(2));
      expect(coach.turns.last.isReviewing, isFalse);
      expect(coach.problem, isNull);
    });

    test('continues the same thread on the next turn, spoken or typed', () async {
      await speak();
      await finishVoices();
      await speak();
      await finishVoices();
      app.server.answers['POST /api/v1/coach/turn'] = (_) =>
          lines(talkEvents(heard: 'Because it saves time.', turnId: 'turn-3'));
      expect(await coach.sendText('  Because it saves time. '), isTrue);
      await settle();

      final sent = app.server.coachTurns;
      expect(sent[0].fields, isNot(contains('threadId')));
      expect(sent[1].fields['threadId'], 'thread-1');
      expect(sent[2].fields, {
        'threadId': 'thread-1',
        'conversationContext': 'daily_life',
        'targetAccent': 'US',
        'uiLang': 'uz_latn',
        'textInput': 'Because it saves time.',
      });
      expect(coach.turns, hasLength(3));
      expect(coach.turns.last.typed, isTrue);
      expect(coach.turns.last.learnerText, 'Because it saves time.');
      expect(coach.turns.last.review!.clearPercent, isNull); // whatever number the answer carries
    });

    test('shows no score and no sound advice when the voice was not rated', () async {
      app.server.answers['POST /api/v1/coach/turn'] = (_) => lines(talkEvents(clear: null));
      await speak();
      expect(coach.turns.single.review!.clearPercent, isNull);
      expect(coach.turns.single.review!.fixes, isEmpty);
      expect(coach.turns.single.partnerReply, 'Why do you like it?');
    });

    test('goes on with the last talk, also when it was held in the web app', () async {
      final server = FakeServer();
      server.answers['GET /api/v1/coach/conversations'] = (_) => jsonAnswer({
        'threads': [
          {'id': 'web-talk'},
        ],
      });
      server.answers['GET /api/v1/coach/conversations/web-talk'] = (_) => jsonAnswer({
        'thread': {
          'id': 'web-talk',
          'contextPreset': 'travel_visa',
          'turnsJson': [
            {
              'id': 't1',
              'heardText': 'I fly tomorrow',
              'aiReply': 'Where to?',
              'intelligibilityPct': 77,
              'spokenFeedbackLocalized': 'Yaxshi',
            },
            {'id': 't2', 'heardText': 'To Rome', 'aiReply': 'Nice!', 'typed': true},
          ],
        },
      });
      await start(server);
      await settle();
      expect(coach.topic, CoachTopic.travel);
      expect(coach.turns.map((turn) => turn.partnerReply), ['Where to?', 'Nice!']);
      expect(coach.turns.first.review!.clearPercent, 77);
      expect(coach.turns.last.review!.clearPercent, isNull);
      await coach.sendText('And you?');
      expect(app.server.coachTurns.last.fields['threadId'], 'web-talk');
    });

    test('offers a talk from another day, but does not open it', () async {
      final server = FakeServer();
      server.answers['GET /api/v1/coach/conversations'] = (_) => jsonAnswer({
        'threads': [
          {'id': 'old-talk'},
        ],
      });
      server.answers['GET /api/v1/coach/conversations/old-talk'] = (_) => jsonAnswer({
        'thread': {
          'id': 'old-talk',
          'contextPreset': 'work_it',
          'partner': 'leo',
          'updatedAt': DateTime.now().subtract(const Duration(hours: 7)).toUtc().toIso8601String(),
          'turnsJson': [
            {'id': 't0', 'heardText': '', 'aiReply': 'Hi! Busy day?'},
            {
              'id': 't1',
              'heardText': 'Yes, very busy',
              'aiReply': 'Tell me more.',
              'typed': true,
              'nextReplyIdeas': [
                {'english': 'I had five meetings.'},
              ],
            },
          ],
        },
      });
      await start(server);
      await settle();
      expect(coach.turns, isEmpty);
      coach.goOnWith(coach.older!);
      expect(coach.older, isNull);
      expect(coach.partner!.name, 'Leo');
      expect(coach.topic, CoachTopic.work);
      expect(coach.answersCount, 1);
      expect(coach.turns.last.ideas, ['I had five meetings.']);
      await coach.sendText('It was fine');
      expect(app.server.coachTurns.last.fields, containsPair('threadId', 'old-talk'));
      expect(app.server.coachTurns.last.fields, isNot(contains('partner')));
    });

    test('a new conversation starts a new thread', () async {
      await speak();
      await finishVoices();
      await coach.startOver();
      expect(coach.turns, isEmpty);
      coach.topic = CoachTopic.exam;
      await speak();
      expect(app.server.coachTurns.last.fields, isNot(contains('threadId')));
      expect(app.server.coachTurns.last.fields['conversationContext'], 'ielts_dtm');
    });

    test('sends the phrase to repeat with the next answer until it is said or skipped', () async {
      app.server.answers['POST /api/v1/coach/turn'] = (_) =>
          lines(talkEvents(repeat: 'I think so'));
      await speak();
      await finishVoices();
      expect(coach.repeatTarget, 'I think so');

      app.server.answers['POST /api/v1/coach/turn'] = (_) => lines(talkEvents(turnId: 'turn-2'));
      await speak();
      await finishVoices();
      expect(app.server.coachTurns.last.fields['repairTarget'], 'I think so');
      expect(coach.repeatTarget, isEmpty);
      await speak();
      expect(app.server.coachTurns.last.fields, isNot(contains('repairTarget')));
    });

    test('sends the learner’s consent, accent and language', () async {
      coach.optInDataset = true;
      app.viewModel
        ..setAccentTarget(AccentTarget.uk)
        ..setUiLang(UiLang.ru);
      await speak();
      final fields = app.server.coachTurns.single.fields;
      expect(fields['optInDataset'], 'true');
      expect(fields['targetAccent'], 'UK');
      expect(fields['uiLang'], 'ru');
    });

    test('works without voices when the server could not make them', () async {
      app.server.answers['POST /api/v1/tts/speak'] = (_) => jsonAnswer({'error': 'x'}, 503);
      await speak();
      expect(coach.turns, hasLength(1));
      expect(coach.phase, SpeakingPhase.idle);
      expect(app.player.played, isEmpty);
    });

    test('says what went wrong and keeps the conversation', () async {
      await speak();
      await finishVoices();
      for (final (answer, problem) in <(Answer, Tr)>[
        ((_) => offline(), Tr.errorConnection),
        ((_) => jsonAnswer({'error': 'QUOTA_EXCEEDED', 'message': 'x'}, 429), Tr.errorDailyLimit),
        ((_) => jsonAnswer({'error': 'REQUEST_ERROR', 'message': 'x'}, 422), Tr.errorNoSpeech),
        ((_) => jsonAnswer({'error': 'INTERNAL_ERROR', 'message': 'stack'}, 500), Tr.errorGeneric),
        // The answer had begun when something went wrong
        (
          (_) => lines([
            {'type': 'heard', 'text': 'Hello'},
            {'type': 'error', 'status': 503, 'error': 'INTERNAL_ERROR', 'message': 'stack'},
          ]),
          Tr.errorGeneric,
        ),
        (
          (_) => lines([
            {'type': 'error', 'status': 429, 'error': 'QUOTA_EXCEEDED', 'message': 'x'},
          ]),
          Tr.errorDailyLimit,
        ),
        ((_) => lines(const []), Tr.errorConnection),
      ]) {
        app.server.answers['POST /api/v1/coach/turn'] = answer;
        await speak();
        expect(coach.problem, problem);
        expect(coach.phase, SpeakingPhase.idle);
        expect(coach.turns, hasLength(1));
      }
      expect(await coach.sendText('Hello'), isFalse, reason: 'the text goes back to the field');
      expect(coach.pendingText, isNull);
    });
  });

  group('Voices and the microphone', () {
    setUp(start);

    test('a voice is stopped before recording starts, and the next one does not follow', () async {
      await speak();
      app.log.clear();
      await coach.toggleMicrophone();
      await settle();
      expect(app.log, ['stop playing', 'record']);
      expect(coach.phase, SpeakingPhase.listening);
    });

    test('a voice can be skipped, and heard again', () async {
      await speak();
      await coach.skipVoice();
      await settle();
      expect(coach.phase, SpeakingPhase.idle);
      expect(app.player.isPlaying, isFalse);
      final asked = app.server.to('POST /api/v1/tts/speak').length;
      unawaited(app.viewModel.speaker.say('Why do you like it?', voice: coach.partner!.voice));
      await settle();
      expect(app.player.isPlaying, isTrue);
      expect(app.server.to('POST /api/v1/tts/speak'), hasLength(asked), reason: 'it is kept');
    });

    test('the explanation is read in the learner’s language, on request', () async {
      await speak();
      await finishVoices();
      final feedback = coach.turns.single.review!.feedback;
      unawaited(app.viewModel.speaker.explain(feedback));
      await settle();
      expect(app.player.played.last.text, 'uz: $feedback');
      expect(app.server.to('POST /api/v1/coach/speak-uz').single.json['uiLang'], 'uz_latn');
    });

    test('leaving the screen silences a voice', () async {
      await speak();
      app.viewModel.setTab(AppTab.words);
      await settle();
      expect(app.player.isPlaying, isFalse);
      expect(app.player.played, hasLength(1));
      expect(coach.phase, SpeakingPhase.idle);
    });

    test('leaving the screen ends a recording without sending it', () async {
      await coach.toggleMicrophone();
      app.recorder.hear(pcm(1000));
      await settle();
      app.viewModel.setTab(AppTab.words);
      await settle();
      expect(app.recorder.isRecording, isFalse);
      expect(coach.phase, SpeakingPhase.idle);
      expect(app.server.coachTurns, isEmpty);
    });

    test('leaving while the microphone is starting does not leave it on', () async {
      final starting = coach.toggleMicrophone();
      app.viewModel.setTab(AppTab.words);
      await starting;
      await settle();
      expect(app.recorder.isRecording, isFalse);
      expect(coach.phase, SpeakingPhase.idle);
    });

    test('an answer that arrives after leaving is kept but not spoken', () async {
      await coach.toggleMicrophone();
      app.recorder.hear(pcm(1000));
      await settle();
      app.server.answers['POST /api/v1/coach/turn'] = (_) {
        app.viewModel.setTab(AppTab.words);
        return lines(talkEvents());
      };
      await coach.toggleMicrophone();
      await settle();
      expect(coach.turns, hasLength(1));
      expect(coach.phase, SpeakingPhase.idle);
      expect(app.player.played, isEmpty);
    });
  });
}

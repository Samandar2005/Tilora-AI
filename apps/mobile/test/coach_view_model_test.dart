import 'package:fake_async/fake_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/domain/models/coach_turn.dart';
import 'package:tilora_mobile/domain/models/phonetic_rule.dart';
import 'package:tilora_mobile/l10n/app_strings.dart';
import 'package:tilora_mobile/ui/features/coach/view_models/coach_view_model.dart';

import 'support/fakes.dart';

void main() {
  late TestApp app;
  late CoachViewModel coach;

  Future<void> start([FakeServer? server]) async {
    app = await TestApp.start(token: 'saved', server: server);
    coach = app.viewModel.coach;
  }

  /// Taps the microphone, says something and waits for the answer. The voices are left playing.
  Future<void> speak() async {
    await coach.toggleMicrophone();
    app.recorder.hear(pcm(1000));
    app.recorder.hear(silence(1000));
    await settle();
  }

  Future<void> finishVoices() async {
    while (app.player.isPlaying) {
      app.player.finish();
      await settle();
    }
  }

  group('Recording', () {
    setUp(start);

    test('is sent by itself after the learner goes quiet, with its real length', () async {
      await coach.toggleMicrophone();
      expect(coach.phase, CoachPhase.listening);

      final speech = pcm(2300);
      app.recorder.hear(speech);
      await settle();
      expect(coach.phase, CoachPhase.hearing);
      expect(coach.micLevel.value, greaterThan(0.5));
      expect(app.server.coachTurns, isEmpty);

      app.recorder.hear(silence(900));
      await settle();
      expect(app.recorder.isRecording, isFalse);

      final sent = app.server.coachTurns.single;
      expect(sent.authorization, 'Bearer saved');
      expect(sent.file.name, 'audio');
      expect(sent.file.headers, contains('audio/wav'));
      expect(sent.file.bytes.sublist(44, 44 + speech.length), pcm(2300));
      expect(sent.fields, {
        'activeSpeechSec': '4', // 2.3 s of speech and 0.9 s of silence, rounded up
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
      expect(coach.phase, CoachPhase.listening, reason: 'still waiting for the first word');

      await coach.toggleMicrophone();
      await settle();
      expect(app.server.coachTurns, isEmpty);
      expect(coach.problem, Tr.errorNoSpeech);
      expect(coach.phase, CoachPhase.idle);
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
      app.server.answers['POST /api/v1/coach/live-voice-turn'] = (_) => offline();
      await speak();
      expect(coach.problem, Tr.errorConnection);
      expect(app.server.voiceBuffers, hasLength(2));
      expect(app.server.voiceBuffers.last, everyElement(0));
    });

    test('does not start without permission', () async {
      app.recorder.allowed = false;
      await coach.toggleMicrophone();
      expect(coach.problem, Tr.errorMicDenied);
      expect(coach.phase, CoachPhase.idle);
      expect(app.log, isEmpty);

      // Allowed in the phone's settings meanwhile
      app.recorder.allowed = true;
      await coach.toggleMicrophone();
      expect(coach.problem, isNull);
      expect(coach.phase, CoachPhase.listening);
    });

    test('tells the learner when the microphone does not work', () async {
      app.recorder.broken = true;
      await coach.toggleMicrophone();
      expect(coach.problem, Tr.errorMicFailed);
      expect(coach.phase, CoachPhase.idle);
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
      time.flushMicrotasks();
      coach.toggleMicrophone();
      time.flushMicrotasks();
      for (var second = 0; second < 59; second += 1) {
        app.recorder.hear(pcm(1000, amplitude: 0.1));
        time.elapse(const Duration(seconds: 1));
      }
      expect(coach.phase, CoachPhase.hearing);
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

    test('shows the answer and plays the feedback first, then the partner', () async {
      await speak();
      final turn = coach.turns.single;
      expect(turn.learnerText, 'I sink it is good');
      expect(turn.clearPercent, 82);
      expect(turn.fixes.single.word, 'think');
      expect(turn.betterVariant, 'I reckon it’s pretty good');
      expect(turn.partnerReply, 'Why do you like it?');

      expect(coach.phase, CoachPhase.playingFeedback);
      expect(app.player.played, [(text: 'uz voice', mimeType: 'audio/wav')]);
      app.player.finish();
      await settle();
      expect(coach.phase, CoachPhase.playingPartner);
      expect(app.player.played.last, (text: 'en voice', mimeType: 'audio/mpeg'));
      app.player.finish();
      await settle();
      expect(coach.phase, CoachPhase.idle);
    });

    test('continues the same thread on the next turn, spoken or typed', () async {
      await speak();
      await finishVoices();
      await speak();
      await finishVoices();
      expect(await coach.sendText('  Because it saves time. '), isTrue);

      final sent = app.server.coachTurns;
      expect(sent[0].fields, isNot(contains('threadId')));
      expect(sent[1].fields['threadId'], 'thread-1');
      expect(sent[2].json, {
        'threadId': 'thread-1',
        'conversationContext': 'daily_life',
        'targetAccent': 'US',
        'uiLang': 'uz_latn',
        'textInput': 'Because it saves time.',
        'activeSpeechSec': 0,
      });
      expect(coach.turns, hasLength(3));
      expect(coach.turns.last.typed, isTrue);
      expect(coach.turns.last.learnerText, 'Because it saves time.');
      expect(coach.turns.last.clearPercent, isNull); // whatever number the answer carries
    });

    test('shows no score and no sound advice when the voice was not rated', () async {
      app.server.answers['POST /api/v1/coach/live-voice-turn'] =
          (_) => jsonAnswer(coachAnswer(clear: null));
      await speak();
      expect(coach.turns.single.clearPercent, isNull);
      expect(coach.turns.single.fixes, isEmpty);
      expect(coach.turns.single.partnerReply, 'Why do you like it?');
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
      app.server.answers['POST /api/v1/coach/live-voice-turn'] =
          (_) => jsonAnswer(coachAnswer(repeat: 'I think so'));
      await speak();
      await finishVoices();
      expect(coach.repeatTarget, 'I think so');
      expect(coach.turns.single.partnerReply, isEmpty);

      app.server.answers['POST /api/v1/coach/live-voice-turn'] = (_) => jsonAnswer(coachAnswer());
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
      app.server.answers['POST /api/v1/coach/live-voice-turn'] =
          (_) => jsonAnswer(coachAnswer(feedbackVoice: null, englishVoice: null));
      await speak();
      expect(coach.turns, hasLength(1));
      expect(coach.phase, CoachPhase.idle);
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
      ]) {
        app.server.answers['POST /api/v1/coach/live-voice-turn'] = answer;
        await speak();
        expect(coach.problem, problem);
        expect(coach.phase, CoachPhase.idle);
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
      expect(coach.phase, CoachPhase.listening);
    });

    test('skipping the feedback goes on to the partner', () async {
      await speak();
      await coach.skipVoice();
      await settle();
      expect(coach.phase, CoachPhase.playingPartner);
      await coach.skipVoice();
      await settle();
      expect(coach.phase, CoachPhase.idle);
    });

    test('leaving the screen silences a voice', () async {
      await speak();
      app.viewModel.setTab(1);
      await settle();
      expect(app.player.isPlaying, isFalse);
      expect(app.player.played, hasLength(1), reason: 'the partner does not start either');
      expect(coach.phase, CoachPhase.idle);
    });

    test('leaving the screen ends a recording without sending it', () async {
      await coach.toggleMicrophone();
      app.recorder.hear(pcm(1000));
      await settle();
      app.viewModel.setTab(1);
      await settle();
      expect(app.recorder.isRecording, isFalse);
      expect(coach.phase, CoachPhase.idle);
      expect(app.server.coachTurns, isEmpty);
    });

    test('leaving while the microphone is starting does not leave it on', () async {
      final starting = coach.toggleMicrophone();
      app.viewModel.setTab(1);
      await starting;
      await settle();
      expect(app.recorder.isRecording, isFalse);
      expect(coach.phase, CoachPhase.idle);
    });

    test('an answer that arrives after leaving is kept but not spoken', () async {
      await coach.toggleMicrophone();
      app.recorder.hear(pcm(1000));
      await settle();
      app.server.answers['POST /api/v1/coach/live-voice-turn'] = (_) {
        app.viewModel.setTab(1);
        return jsonAnswer(coachAnswer());
      };
      await coach.toggleMicrophone();
      await settle();
      expect(coach.turns, hasLength(1));
      expect(coach.phase, CoachPhase.idle);
      expect(app.player.played, isEmpty);
    });
  });
}

import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:tilora_mobile/domain/use_cases/clip_upload.dart';
import 'package:tilora_mobile/domain/use_cases/speech_capture.dart';
import 'package:tilora_mobile/domain/use_cases/speech_parts.dart';
import 'package:tilora_mobile/ui/features/home/view_models/app_view_model.dart';

import 'support/fakes.dart';

void main() {
  group('A clip on its way while it is spoken', () {
    test('is the same sound as the recording, without the silence around it', () async {
      final got = <int, Uint8List>{};
      final buffers = <Uint8List>[];
      final capture = SpeechCapture(
        upload: ClipUpload((id, index, sound) async {
          got[index] = Uint8List.fromList(sound);
          buffers.add(sound);
        }),
      )..add(silence(3000));
      expect(got, isEmpty);
      capture
        ..add(pcm(1200))
        ..add(silence(500))
        ..add(pcm(900))
        ..add(silence(320));
      final before = got.values.fold(0, (sum, piece) => sum + piece.length);
      capture.add(silence(700));
      expect(capture.isFinished, isTrue);

      final recording = capture.finish()!;
      final sound = recording.wav.sublist(44);
      expect(before, sound.length, reason: 'nothing is left to send when the pause is over');
      expect((await recording.sent)?.pieces, got.length);
      expect([for (var i = 0; i < got.length; i += 1) ...got[i]!], sound);
      expect(recording.duration, const Duration(milliseconds: 500 + 1200 + 500 + 900 + 300));
      expect(buffers.expand((buffer) => buffer), everyElement(0), reason: 'wiped');
    });

    test('is tried twice, then given up', () async {
      var tries = 0;
      final once = ClipUpload((_, _, _) async {
        tries += 1;
        if (tries == 1) throw http.ClientException('lost');
      })..add(pcm(1000));
      expect(await once.finish(), isNotNull);
      final never = ClipUpload((_, _, _) async => throw http.ClientException('lost'))
        ..add(pcm(1000));
      expect(await never.finish(), isNull);
      expect(await ClipUpload((_, _, _) async {}).finish(), isNull);
    });
  });

  group('Thinking', () {
    test('may take beginners longer', () {
      Duration pause(String level) => SpeechCapture.pauseFor(level);
      expect(['A1', 'A2', 'B1', 'B2', 'C1'].map((level) => pause(level).inMilliseconds), [
        1500,
        1500,
        1250,
        1000,
        1000,
      ]);
      final capture = SpeechCapture(endSilence: pause('A2'))
        ..add(pcm(600))
        ..add(silence(1300));
      expect(capture.isFinished, isFalse);
      capture.add(silence(220));
      expect(capture.isFinished, isTrue);
    });

    test('ends in a noisy place, too', () {
      final capture = SpeechCapture()
        ..add(pcm(1500, amplitude: 0.038)) // steady noise, louder than a quiet voice
        ..add(pcm(900));
      expect(capture.hasSpeech, isTrue);
      capture.add(pcm(1000, amplitude: 0.038));
      expect(capture.isFinished, isTrue);
    });
  });

  test('a line is split after its first real sentence, as in the web app', () {
    expect(speechParts('Oh, that sounds tiring! Do you take the bus? Or do you drive?'), [
      'Oh, that sounds tiring!',
      'Do you take the bus? Or do you drive?',
    ]);
    expect(speechParts('Oh! That sounds tiring.'), ['Oh! That sounds tiring.']);
    expect(speechParts('It picks up at 8 a.m. Monday, says Mr. Lee. Is that fine?'), [
      'It picks up at 8 a.m. Monday, says Mr. Lee.',
      'Is that fine?',
    ]);
    expect(speechParts('  '), isEmpty);
  });

  group('A talk', () {
    late TestApp app;

    Future<void> say() async {
      await app.viewModel.coach.toggleMicrophone();
      app.recorder.hear(pcm(1500));
      await settle();
      await app.viewModel.coach.toggleMicrophone();
      await settle();
    }

    setUp(() async {
      final server = FakeServer();
      server.answers['POST /api/v1/clips'] = (_) => http.Response('', 204);
      app = await TestApp.start(token: 'saved', server: server);
      app.viewModel.setTab(AppTab.talk);
      await app.arrive();
    });

    test('names the clip that is there already', () async {
      await say();
      final pieces = app.server.to('POST /api/v1/clips');
      expect(pieces, hasLength(2));
      final turn = app.server.coachTurns.single.fields;
      expect(turn['clipPieces'], '2');
      expect(turn['clipId'], hasLength(32));
      expect(app.server.voiceBuffers, isEmpty);
      expect(app.viewModel.coach.turns, hasLength(1));
    });

    test('sends the sound itself when the server lacks a piece', () async {
      final answer = app.server.answers['POST /api/v1/coach/turn']!;
      app.server.answers['POST /api/v1/coach/turn'] = (request) =>
          request.fields.containsKey('clipId')
          ? jsonAnswer({'error': 'CLIP_INCOMPLETE'}, 409)
          : answer(request);
      await say();
      expect(app.server.coachTurns, hasLength(2));
      expect(app.server.coachTurns.last.file.name, 'audio');
      expect(app.viewModel.coach.turns, hasLength(1));
      expect(app.viewModel.coach.problem, isNull);
    });

    test('is answered aloud from the first sentence on', () async {
      app.server.answers['POST /api/v1/coach/turn'] = (_) =>
          lines(talkEvents(reply: 'That sounds really nice. What did you buy there?'));
      unawaited(app.viewModel.coach.sendText('Hello'));
      await settle();
      expect(app.player.played.map((voice) => voice.text), ['That sounds really nice.']);
      app.player.finish();
      await settle();
      expect(app.player.played.last.text, 'What did you buy there?');
      await app.viewModel.coach.skipVoice();
      await settle();
      expect(app.player.isPlaying, isFalse);
    });
  });
}

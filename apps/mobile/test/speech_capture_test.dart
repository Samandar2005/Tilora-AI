import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/domain/use_cases/speech_capture.dart';

import 'support/fakes.dart';

void main() {
  group('WAV', () {
    test('has a correct header for 16 kHz mono PCM16, followed by the untouched samples', () {
      final audio = [
        Uint8List.fromList([1, 2, 3, 4]),
        Uint8List.fromList([5, 6]),
      ];
      final wav = SpeechCapture.encodeWav(audio);
      final header = ByteData.sublistView(wav);
      String ascii(int from) => latin1.decode(wav.sublist(from, from + 4));

      expect(wav, hasLength(44 + 6));
      expect(ascii(0), 'RIFF');
      expect(header.getUint32(4, Endian.little), 36 + 6);
      expect(ascii(8), 'WAVE');
      expect(ascii(12), 'fmt ');
      expect(header.getUint32(16, Endian.little), 16);
      expect(header.getUint16(20, Endian.little), 1, reason: 'PCM');
      expect(header.getUint16(22, Endian.little), 1, reason: 'channels');
      expect(header.getUint32(24, Endian.little), 16000, reason: 'samples per second');
      expect(header.getUint32(28, Endian.little), 32000, reason: 'bytes per second');
      expect(header.getUint16(32, Endian.little), 2, reason: 'bytes per sample');
      expect(header.getUint16(34, Endian.little), 16, reason: 'bits per sample');
      expect(ascii(36), 'data');
      expect(header.getUint32(40, Endian.little), 6);
      expect(wav.sublist(44), [1, 2, 3, 4, 5, 6]);
    });
  });

  group('Speech detection', () {
    test('silence and quiet noise are not a recording', () {
      final capture = SpeechCapture()
        ..add(silence(3000))
        ..add(pcm(3000, amplitude: 0.01));
      expect(capture.hasSpeech, isFalse);
      expect(capture.isFinished, isFalse);
      expect(capture.finish(), isNull);
    });

    test('a short click does not count as speech', () {
      final capture = SpeechCapture()
        ..add(pcm(60))
        ..add(silence(2000));
      expect(capture.hasSpeech, isFalse);
      expect(capture.finish(), isNull);
    });

    test('ends after about 900 ms of silence, and only once something was said', () {
      final capture = SpeechCapture()
        ..add(silence(5000))
        ..add(pcm(1000));
      expect(capture.hasSpeech, isTrue);

      capture.add(silence(860));
      expect(capture.isFinished, isFalse);
      capture.add(silence(60));
      expect(capture.isFinished, isTrue);
    });

    test('a pause between words does not end it', () {
      final capture = SpeechCapture()
        ..add(pcm(500))
        ..add(silence(700))
        ..add(pcm(500))
        ..add(silence(700));
      expect(capture.isFinished, isFalse);
    });

    test('drops the wait before the first word but keeps a short lead-in', () {
      final speech = pcm(1000);
      final capture = SpeechCapture()
        ..add(silence(10000))
        ..add(speech);
      final recording = capture.finish()!;

      expect(recording.duration, const Duration(milliseconds: 1500));
      expect(recording.wav, hasLength(44 + 1500 * 32));
      expect(recording.wav.sublist(44 + 500 * 32), speech);
    });

    test('puts chunks of any size back together without losing a byte', () {
      final speech = pcm(400);
      final capture = SpeechCapture();
      for (var i = 0; i < speech.length; i += 333) {
        capture.add(Uint8List.sublistView(speech, i, (i + 333).clamp(0, speech.length)));
      }
      expect(capture.finish()!.wav.sublist(44), speech);
    });

    test('is empty again after it was finished or discarded', () {
      final capture = SpeechCapture()..add(pcm(500));
      expect(capture.finish(), isNotNull);
      expect(capture.finish(), isNull);
      capture
        ..add(pcm(500))
        ..discard();
      expect(capture.finish(), isNull);
    });
  });

  test('wipeAudio overwrites the audio and tolerates read-only buffers', () {
    final audio = pcm(20);
    wipeAudio(audio);
    expect(audio, everyElement(0));
    wipeAudio(pcm(20).asUnmodifiableView());
  });
}

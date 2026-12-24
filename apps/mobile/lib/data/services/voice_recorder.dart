import 'dart:typed_data';

import 'package:record/record.dart';

import '../../domain/use_cases/speech_capture.dart';

/// The phone's microphone.
abstract interface class VoiceRecorder {
  /// Asks for the microphone if needed. `false` when the learner said no.
  Future<bool> requestPermission();

  /// Starts recording. Chunks are 16 kHz mono PCM16 little-endian.
  Future<Stream<Uint8List>> start();

  Future<void> stop();

  Future<void> dispose();
}

/// Records with the phone's own noise suppression and echo cancelling.
/// The audio only ever exists as a stream in memory: no file is created.
class MicrophoneRecorder implements VoiceRecorder {
  final AudioRecorder _recorder = AudioRecorder();

  @override
  Future<bool> requestPermission() => _recorder.hasPermission();

  @override
  Future<Stream<Uint8List>> start() => _recorder.startStream(
        const RecordConfig(
          encoder: AudioEncoder.pcm16bits,
          sampleRate: SpeechCapture.sampleRate,
          numChannels: 1,
          autoGain: true,
          echoCancel: true,
          noiseSuppress: true,
        ),
      );

  @override
  Future<void> stop() => _recorder.stop();

  @override
  Future<void> dispose() => _recorder.dispose();
}

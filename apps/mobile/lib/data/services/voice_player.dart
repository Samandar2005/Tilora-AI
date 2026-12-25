import 'dart:async';
import 'dart:typed_data';

import 'package:audioplayers/audioplayers.dart';

/// Plays the voices that come back from the server.
abstract interface class VoicePlayer {
  /// Completes when the voice has ended or [stop] was called. A [rate] below 1 plays it slower.
  Future<void> play(Uint8List audio, {required String mimeType, double rate = 1});

  Future<void> stop();

  Future<void> dispose();
}

/// Plays from memory on Android. iOS cannot, so there the package puts the voice into the app's
/// temporary folder first. Only the server's synthetic voices are played, never the learner's
/// recording, which must not touch the disk.
class SpeakerPlayer implements VoicePlayer {
  final AudioPlayer _player = AudioPlayer();
  Completer<void>? _playing;

  @override
  Future<void> play(Uint8List audio, {required String mimeType, double rate = 1}) async {
    await stop();
    final playing = _playing = Completer<void>();
    final ended = _player.onPlayerComplete.listen(
      (_) => _finish(playing),
      onError: (_) => _finish(playing), // a voice that breaks off must not block the conversation
    );
    try {
      await _player.play(BytesSource(audio, mimeType: mimeType));
      await _player.setPlaybackRate(rate);
      // Stopped while it was still loading, and no other voice has taken its place
      if (playing.isCompleted && _playing == null) await _player.stop();
      await playing.future;
    } finally {
      _finish(playing);
      await ended.cancel();
    }
  }

  @override
  Future<void> stop() async {
    final playing = _playing;
    if (playing == null) return;
    _playing = null;
    _finish(playing);
    await _player.stop();
  }

  @override
  Future<void> dispose() => _player.dispose();

  void _finish(Completer<void> playing) {
    if (!playing.isCompleted) playing.complete();
  }
}

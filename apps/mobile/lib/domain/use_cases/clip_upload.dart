import 'dart:math' as math;
import 'dart:typed_data';

import 'speech_capture.dart';

/// A clip that is at the server already; a request names it instead of carrying the sound.
typedef SentClip = ({String id, int pieces});

/// Sends a clip while it is being spoken, so that the answer does not wait for the upload. When
/// anything goes wrong the whole clip is sent the usual way instead.
class ClipUpload {
  ClipUpload(this._send);

  /// One second of 16 kHz PCM16: small enough to be there before the next one is full.
  static const int _pieceBytes = SpeechCapture.sampleRate * 2;

  final Future<void> Function(String id, int index, Uint8List sound) _send;

  final String _id = _newId();
  final BytesBuilder _buffer = BytesBuilder();
  final List<Future<bool>> _pieces = [];

  static String _newId() {
    final random = math.Random.secure();
    return [for (var i = 0; i < 16; i += 1) random.nextInt(256).toRadixString(16).padLeft(2, '0')]
        .join();
  }

  void add(Uint8List pcm) {
    _buffer.add(pcm);
    if (_buffer.length >= _pieceBytes) flush();
  }

  /// Sends what has not been sent yet: nobody is speaking at the moment.
  void flush() {
    if (_buffer.isEmpty) return;
    _pieces.add(_deliver(_pieces.length, _buffer.takeBytes()));
  }

  Future<bool> _deliver(int index, Uint8List sound) async {
    try {
      for (final isLast in [false, true]) {
        try {
          await _send(_id, index, sound);
          return true;
        } on Exception {
          if (isLast) return false; // a mobile network loses one now and then, but not twice
        }
      }
      return false;
    } finally {
      wipeAudio(sound);
    }
  }

  /// Completes when everything has arrived, with `null` when it has not.
  Future<SentClip?> finish() async {
    flush();
    final arrived = await Future.wait(_pieces);
    return arrived.isNotEmpty && arrived.every((it) => it)
        ? (id: _id, pieces: arrived.length)
        : null;
  }

  /// Forgets what is not on its way yet.
  void discard() => wipeAudio(_buffer.takeBytes());
}

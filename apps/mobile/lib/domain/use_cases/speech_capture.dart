import 'dart:math' as math;
import 'dart:typed_data';

/// Overwrites audio that is no longer needed.
void wipeAudio(Uint8List bytes) {
  try {
    bytes.fillRange(0, bytes.length, 0);
  } on UnsupportedError {
    // Buffers that belong to the platform channel can be read-only
  }
}

/// One finished recording, ready to send.
class VoiceRecording {
  const VoiceRecording({required this.wav, required this.duration});

  final Uint8List wav;
  final Duration duration;
}

/// Collects microphone audio in memory and decides, from its loudness, when the learner
/// has started and finished speaking.
///
/// Input is a stream of 16 kHz mono PCM16 little-endian chunks of any size.
class SpeechCapture {
  static const int sampleRate = 16000;

  static const int _frameMs = 20;
  static const int _frameBytes = sampleRate * 2 * _frameMs ~/ 1000;

  /// Loudness (RMS, 0..1) from which a frame counts as voice.
  static const double voiceThreshold = 0.02;

  /// Voice needed before it counts as speech, so that a tap or a click does not.
  static const Duration minSpeech = Duration(milliseconds: 200);

  /// Pause that ends the recording once speech was heard.
  static const Duration endSilence = Duration(milliseconds: 900);

  /// Audio kept from before the speech, so that soft first sounds are not cut off.
  static const Duration leadIn = Duration(milliseconds: 500);

  final Uint8List _frame = Uint8List(_frameBytes);
  int _frameFill = 0;

  final List<Uint8List> _frames = [];
  int _voicedMs = 0;
  int _silentMs = 0;

  /// Loudness of the latest frame, 0..1.
  double level = 0;

  /// Whether the learner has started speaking.
  bool get hasSpeech => _voicedMs >= minSpeech.inMilliseconds;

  /// Whether the learner has spoken and then gone quiet.
  bool get isFinished => hasSpeech && _silentMs >= endSilence.inMilliseconds;

  void add(Uint8List chunk) {
    var offset = 0;
    while (offset < chunk.length) {
      final count = math.min(_frameBytes - _frameFill, chunk.length - offset);
      _frame.setRange(_frameFill, _frameFill + count, chunk, offset);
      _frameFill += count;
      offset += count;
      if (_frameFill == _frameBytes) {
        _addFrame(Uint8List.fromList(_frame));
        _frameFill = 0;
      }
    }
  }

  void _addFrame(Uint8List frame) {
    level = rms(frame);
    _frames.add(frame);
    if (level >= voiceThreshold) {
      _voicedMs += _frameMs;
      _silentMs = 0;
      return;
    }
    _silentMs += _frameMs;
    if (hasSpeech) return;
    // Waiting for the first word is not part of the answer
    if (_silentMs >= leadIn.inMilliseconds) _voicedMs = 0;
    while (_voicedMs == 0 && _frames.length * _frameMs > leadIn.inMilliseconds) {
      wipeAudio(_frames.removeAt(0));
    }
  }

  /// The recording as a WAV file in memory, or `null` when nobody spoke. Empties the capture.
  VoiceRecording? finish() {
    final recording = hasSpeech
        ? VoiceRecording(
            wav: encodeWav(_frames),
            duration: Duration(milliseconds: _frames.length * _frameMs),
          )
        : null;
    discard();
    return recording;
  }

  /// Overwrites and drops everything captured so far.
  void discard() {
    _frames
      ..forEach(wipeAudio)
      ..clear();
    wipeAudio(_frame);
    _frameFill = 0;
    _voicedMs = 0;
    _silentMs = 0;
    level = 0;
  }

  /// Root mean square of PCM16 little-endian samples, 0..1.
  static double rms(Uint8List pcm) {
    final samples = pcm.length ~/ 2;
    if (samples == 0) return 0;
    final data = ByteData.sublistView(pcm);
    var sum = 0.0;
    for (var i = 0; i < samples; i += 1) {
      final sample = data.getInt16(i * 2, Endian.little) / 32768;
      sum += sample * sample;
    }
    return math.sqrt(sum / samples);
  }

  /// Puts a WAV header in front of 16 kHz mono PCM16 audio.
  static Uint8List encodeWav(List<Uint8List> pcm) {
    final dataLength = pcm.fold(0, (sum, part) => sum + part.length);
    final wav = Uint8List(44 + dataLength);
    final header = ByteData.sublistView(wav, 0, 44);
    void ascii(int offset, String text) => wav.setAll(offset, text.codeUnits);

    ascii(0, 'RIFF');
    header.setUint32(4, 36 + dataLength, Endian.little);
    ascii(8, 'WAVE');
    ascii(12, 'fmt ');
    header.setUint32(16, 16, Endian.little); // size of the format block
    header.setUint16(20, 1, Endian.little); // PCM
    header.setUint16(22, 1, Endian.little); // mono
    header.setUint32(24, sampleRate, Endian.little);
    header.setUint32(28, sampleRate * 2, Endian.little); // bytes per second
    header.setUint16(32, 2, Endian.little); // bytes per sample
    header.setUint16(34, 16, Endian.little); // bits per sample
    ascii(36, 'data');
    header.setUint32(40, dataLength, Endian.little);

    var offset = 44;
    for (final part in pcm) {
      wav.setAll(offset, part);
      offset += part.length;
    }
    return wav;
  }
}

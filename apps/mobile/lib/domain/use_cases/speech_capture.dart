import 'dart:math' as math;
import 'dart:typed_data';

import 'clip_upload.dart';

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
  const VoiceRecording({required this.wav, required this.duration, this.sent});

  final Uint8List wav;
  final Duration duration;

  /// Says under which name the server has it already, if it was sent while it was spoken.
  final Future<SentClip?>? sent;
}

/// Collects microphone audio in memory and decides, from its loudness, when the learner
/// has started and finished speaking.
///
/// Input is a stream of 16 kHz mono PCM16 little-endian chunks of any size.
class SpeechCapture {
  SpeechCapture({this.endSilence = const Duration(milliseconds: 900), this.upload});

  /// How long somebody may think in the middle of a sentence before it counts as finished.
  /// Beginners look for words longer. The same as in the web app.
  static Duration pauseFor(String level) => Duration(
    milliseconds: level.startsWith('A')
        ? 1500
        : level == 'B1'
        ? 1250
        : 1000,
  );

  static const int sampleRate = 16000;

  static const int _frameMs = 20;
  static const int _frameBytes = sampleRate * 2 * _frameMs ~/ 1000;

  /// Loudness (RMS, 0..1) from which a frame counts as voice in a quiet room.
  static const double voiceThreshold = 0.02;

  /// The same at most, however loud the room is, and how much louder a voice is than the noise.
  static const double _loudRoom = 0.06;
  static const double _aboveNoise = 2.2;

  /// Voice needed before it counts as speech, so that a tap or a click does not.
  static const Duration minSpeech = Duration(milliseconds: 200);

  /// Pause that ends the recording once speech was heard.
  final Duration endSilence;

  /// Gets everything that belongs to the recording as soon as that is certain.
  final ClipUpload? upload;

  /// Audio kept from before the speech, so that soft first sounds are not cut off.
  static const Duration leadIn = Duration(milliseconds: 500);

  /// Audio kept after it: a soft "s" or "t" at the end of a word.
  static const Duration tail = Duration(milliseconds: 300);

  final Uint8List _frame = Uint8List(_frameBytes);
  int _frameFill = 0;

  final List<Uint8List> _frames = [];
  int _voicedMs = 0;
  int _silentMs = 0;

  /// How many frames there were up to the last voice, and how many the upload has.
  int _voicedTo = 0;
  int _uploaded = 0;

  /// Tenths of a second of the last three seconds. Between words there is nothing but noise, so the
  /// quietest of them is how loud the room is.
  final List<double> _tenths = [];
  double _tenth = 0;
  int _tenthFrames = 0;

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
    final isVoice = level >= _threshold;
    _listenToRoom(level);
    _frames.add(frame);
    if (isVoice) {
      _voicedMs += _frameMs;
      _silentMs = 0;
      _voicedTo = _frames.length;
      if (hasSpeech) _passOn();
      return;
    }
    _silentMs += _frameMs;
    if (hasSpeech) {
      if (_silentMs <= tail.inMilliseconds) _passOn();
      if (_silentMs == tail.inMilliseconds) upload?.flush();
      return;
    }
    // Waiting for the first word is not part of the answer
    if (_silentMs >= leadIn.inMilliseconds) _voicedMs = 0;
    while (_voicedMs == 0 && _frames.length * _frameMs > leadIn.inMilliseconds) {
      wipeAudio(_frames.removeAt(0));
    }
  }

  double get _threshold {
    final noise = _tenths.isEmpty ? 0.0 : _tenths.reduce(math.min);
    return (noise * _aboveNoise).clamp(voiceThreshold, _loudRoom);
  }

  void _listenToRoom(double level) {
    _tenth += level;
    _tenthFrames += 1;
    if (_tenthFrames < 5) return;
    _tenths.add(_tenth / _tenthFrames);
    _tenth = 0;
    _tenthFrames = 0;
    if (_tenths.length > 30) _tenths.removeAt(0);
  }

  void _passOn() {
    while (_uploaded < _frames.length) {
      upload?.add(_frames[_uploaded]);
      _uploaded += 1;
    }
  }

  /// The recording as a WAV file in memory, or `null` when nobody spoke. Empties the capture.
  VoiceRecording? finish() {
    // The silence after the last word is not part of it
    final last = math.min(_frames.length, _voicedTo + tail.inMilliseconds ~/ _frameMs);
    final recording = hasSpeech
        ? VoiceRecording(
            wav: encodeWav(_frames.sublist(0, last)),
            duration: Duration(milliseconds: last * _frameMs),
            sent: upload?.finish(),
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
    _voicedTo = 0;
    _uploaded = 0;
    level = 0;
    upload?.discard();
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

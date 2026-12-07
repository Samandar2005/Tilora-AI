import 'dart:math' as math;

enum AudioConnectionState {
  idle,
  streaming,
  reconnecting,
  offlineCached,
}

/// Low-bandwidth 3G/4G & RAM-only audio configuration (Section 1.1 & 7.2):
/// - Opus 16 kbps (< 1.2 MB per 10 minutes, strictly < 3 MB limit)
/// - Local VAD energy gate to skip silence frames
/// - RNNoise suppression flag & Auto-Resume reconnect policy
class AudioPipelineService {
  static const int opusBitrateBps = 16000;
  static const int sampleRateHz = 16000;

  AudioConnectionState _state = AudioConnectionState.idle;
  int _reconnectAttempts = 0;
  bool rnNoiseEnabled = true;

  AudioConnectionState get state => _state;
  int get reconnectAttempts => _reconnectAttempts;

  /// Estimates network traffic in megabytes for a given speaking duration at 16 kbps Opus.
  double estimateTrafficMb(int speakingSeconds) {
    if (speakingSeconds <= 0) return 0;
    final bytes = (opusBitrateBps / 8.0) * speakingSeconds;
    return bytes / (1024.0 * 1024.0);
  }

  /// Local Voice Activity Detection (RMS energy gate) so dead silence is not streamed.
  bool hasSpeechEnergy(List<double> normalizedSamples, {double rmsThreshold = 0.025}) {
    if (normalizedSamples.isEmpty) return false;
    var sumSquares = 0.0;
    for (final s in normalizedSamples) {
      sumSquares += s * s;
    }
    final rms = math.sqrt(sumSquares / normalizedSamples.length);
    return rms >= rmsThreshold;
  }

  /// Auto-Resume state transition on 3G/4G packet drops (caps at 3 retries before offline fallback).
  Duration nextReconnectDelay() {
    _reconnectAttempts += 1;
    if (_reconnectAttempts > 3) {
      _state = AudioConnectionState.offlineCached;
      return Duration.zero;
    }
    _state = AudioConnectionState.reconnecting;
    return Duration(milliseconds: 400 * _reconnectAttempts);
  }

  void markStreaming() {
    _reconnectAttempts = 0;
    _state = AudioConnectionState.streaming;
  }

  void markIdle() {
    _reconnectAttempts = 0;
    _state = AudioConnectionState.idle;
  }
}

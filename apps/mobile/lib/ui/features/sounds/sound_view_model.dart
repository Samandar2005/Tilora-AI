import 'dart:math' as math;

import '../../../data/services/tilora_api_service.dart';
import '../../../domain/models/sound_try.dart';
import '../../../domain/use_cases/speech_capture.dart';
import '../../core/speaking_view_model.dart';

/// Saying words with one sound, and hearing how clear the sound was.
class SoundViewModel extends SpeakingViewModel {
  SoundViewModel({
    required this.ruleId,
    required this._api,
    required super.recorder,
    required super.speaker,
    required super.settings,
    math.Random? random,
  }) : _random = random ?? math.Random();

  static const int _wordsAtOnce = 3;

  final int ruleId;
  final TiloraApiService _api;
  final math.Random _random;

  List<String> _all = const [];
  List<int> _places = const [];
  SoundTry? _result;

  /// The words to say now, with braces around the letters that carry the sound.
  List<String> get words => [for (final place in _places) _all[place]];

  /// How the last try came out, or `null` before it.
  SoundTry? get result => _result;

  /// There is a pause after every word, so the learner taps when all are said.
  @override
  bool get endsAtPause => false;

  @override
  Duration get longest => const Duration(seconds: 15);

  Future<void> open() async {
    try {
      _all = await _api.fetchSoundWords(ruleId);
    } on ApiException {
      return; // the page is useful without it
    }
    _choose();
  }

  /// Other words with the same sound.
  void another() => _choose();

  void _choose() {
    final others = [
      for (var i = 0; i < _all.length; i += 1)
        if (!_places.contains(i)) i,
    ]..shuffle(_random);
    _places = others.take(_wordsAtOnce).toList()..sort();
    _result = null;
    changed();
  }

  @override
  Future<void> deliver({
    required VoiceRecording? recording,
    required String text,
    required bool Function() isCurrent,
  }) async {
    if (recording == null || _places.isEmpty) return;
    final result = await _api.sayWords(ruleId, _places, recording);
    if (!isCurrent()) return;
    _result = result;
    changed();
  }
}

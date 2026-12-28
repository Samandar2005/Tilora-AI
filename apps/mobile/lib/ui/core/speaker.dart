import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../data/app_settings.dart';
import '../../data/services/tilora_api_service.dart';
import '../../data/services/voice_player.dart';
import '../../domain/models/coach_turn.dart';
import '../../domain/models/phonetic_rule.dart';
import '../../domain/use_cases/speech_parts.dart';

/// Reads texts aloud: one voice at a time, and the same words are fetched only once.
class Speaker extends ChangeNotifier {
  Speaker({required this._api, required this._player, required this._settings});

  /// Voices kept in memory. The same word is heard again and again.
  static const int _kept = 40;

  final TiloraApiService _api;
  final VoicePlayer _player;
  final AppSettings _settings;

  final Map<String, Future<VoiceClip>> _clips = {};
  String? _saying;
  int _run = 0;

  bool isSaying(String text, {bool slow = false}) => _saying == _name(text, slow);

  /// Reads English aloud and completes when it has ended or was stopped. Returns what went wrong.
  /// The voice of the first sentence is asked for on its own, so that it is heard soon; the rest is
  /// made meanwhile.
  Future<ApiError?> say(String text, {bool slow = false, String voice = ''}) {
    final accent = _settings.accent;
    return _play(
      _name(text, slow),
      () => [
        for (final part in slow ? [text] : speechParts(text))
          _clip(
            '${accent.code}|$voice|$slow|$part',
            () => _api.speak(part, accent: accent, slow: slow, voice: voice),
          ),
      ],
    );
  }

  /// Reads an explanation in the learner's own language.
  Future<ApiError?> explain(String text) {
    final lang = _settings.uiLang;
    return _play(
      _name(text, false),
      () => [_clip('${lang.code}|$text', () => _api.speakExplanation(text, uiLang: lang))],
    );
  }

  /// Reads a line of the Uzbek companion, sentence after sentence.
  Future<ApiError?> sayUzbek(String text, {required bool isMan}) {
    // Only the script matters: in the Russian interface a Russian voice would read it
    final lang = _settings.uiLang == UiLang.uzCyrl ? UiLang.uzCyrl : UiLang.uzLatn;
    return _play(
      _name(text, false),
      () => [
        for (final part in speechParts(text))
          _clip('uz|$isMan|$part', () => _api.speakExplanation(part, uiLang: lang, isMan: isMan)),
      ],
    );
  }

  Future<void> stop() async {
    _run += 1;
    _show(null);
    await _stopPlayer();
  }

  /// The same words sound another way from now on. What is being heard goes on.
  void forgetClips() => _clips.clear();

  /// Forgets the voices of a learner who has signed out.
  void clear() {
    forgetClips();
    unawaited(stop());
  }

  static String _name(String text, bool slow) => slow ? 'slow|$text' : text;

  Future<ApiError?> _play(String name, List<Future<VoiceClip>> Function() load) async {
    final run = _run += 1;
    _show(name);
    await _stopPlayer();
    try {
      for (final coming in load()) {
        final clip = await coming;
        if (run != _run) return null;
        await _player.play(clip.bytes, mimeType: clip.mimeType, rate: clip.rate);
        if (run != _run) return null;
      }
      return null;
    } on ApiException catch (e) {
      return run == _run ? e.error : null;
    } on Object {
      return null; // the phone could not play it; the text is on the screen
    } finally {
      if (run == _run) _show(null);
    }
  }

  Future<VoiceClip> _clip(String key, Future<VoiceClip> Function() load) {
    final known = _clips.remove(key); // put back at the end: used last, dropped last
    final clip = known ?? load();
    _clips[key] = clip;
    if (known == null) {
      // A voice that could not be fetched is asked for again next time
      clip.then<void>(
        (_) {},
        onError: (Object _) {
          _clips.remove(key); // not returned: it is the failed future itself
        },
      );
      if (_clips.length > _kept) _clips.remove(_clips.keys.first);
    }
    return clip;
  }

  Future<void> _stopPlayer() async {
    try {
      await _player.stop();
    } on Object {
      // Nothing was playing
    }
  }

  void _show(String? name) {
    if (_saying == name) return;
    _saying = name;
    notifyListeners();
  }
}

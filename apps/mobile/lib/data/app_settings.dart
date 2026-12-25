import 'dart:async';

import 'package:flutter/material.dart' show ChangeNotifier, ThemeMode;

import '../domain/models/account.dart';
import '../domain/models/phonetic_rule.dart';
import 'local_store.dart';

/// Interface language, accent and look, remembered on the phone.
class AppSettings extends ChangeNotifier {
  AppSettings(this._store)
    : _uiLang = UiLang.fromCode(_store.read(languageKey)) ?? UiLang.uzLatn,
      _accent = AccentTarget.fromCode(_store.read(accentKey)) ?? AccentTarget.us,
      _themeMode = ThemeMode.values.asNameMap()[_store.read(themeKey)] ?? ThemeMode.system,
      _unsaved = _store.read(unsavedKey) == 'true';

  static const String languageKey = 'tilora.language';
  static const String accentKey = 'tilora.accent';
  static const String themeKey = 'tilora.theme';
  static const String unsavedKey = 'tilora.settings_unsaved';

  final LocalStore _store;
  UiLang _uiLang;
  AccentTarget _accent;
  ThemeMode _themeMode;
  bool _unsaved;

  UiLang get uiLang => _uiLang;
  AccentTarget get accent => _accent;

  /// The learner's level, "B1", or empty when nobody is signed in. Not kept on the phone.
  String level = '';

  /// Light, dark, or whatever the phone is set to.
  ThemeMode get themeMode => _themeMode;

  set themeMode(ThemeMode mode) {
    _themeMode = mode;
    unawaited(_store.write(themeKey, mode.name));
    notifyListeners();
  }

  /// Whether the learner chose something here that their profile on the server does not have yet.
  bool get unsaved => _unsaved;

  void choose({UiLang? uiLang, AccentTarget? accent}) {
    if ((uiLang ?? _uiLang) == _uiLang && (accent ?? _accent) == _accent) return;
    _apply(uiLang: uiLang, accent: accent, unsaved: true);
  }

  /// Takes over what the learner chose on another device.
  void adopt(UserProfile profile) =>
      _apply(uiLang: profile.uiLang, accent: profile.targetAccent, unsaved: false);

  void markSaved({required bool saved}) {
    _unsaved = !saved;
    unawaited(_store.write(unsavedKey, '$_unsaved'));
  }

  void _apply({UiLang? uiLang, AccentTarget? accent, required bool unsaved}) {
    _uiLang = uiLang ?? _uiLang;
    _accent = accent ?? _accent;
    unawaited(_store.write(languageKey, _uiLang.code));
    unawaited(_store.write(accentKey, _accent.code));
    markSaved(saved: !unsaved);
    notifyListeners();
  }
}

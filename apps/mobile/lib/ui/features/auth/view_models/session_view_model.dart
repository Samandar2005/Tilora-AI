import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../../../data/services/tilora_api_service.dart';
import '../../../../data/services/token_store.dart';
import '../../../../domain/models/account.dart';
import '../../../../domain/models/phonetic_rule.dart';

enum SessionStatus {
  restoring,

  /// This build has no server address it may use.
  notConfigured,
  signedOut,

  /// A saved session exists, but the server could not be asked about it.
  unreachable,
  signedIn,
}

/// Who is signed in. The methods that talk to the server throw [ApiException].
class SessionViewModel extends ChangeNotifier {
  SessionViewModel({required this._api, required this._tokens}) {
    _api.onSessionEnded = () => _end(byServer: true);
  }

  final TiloraApiService _api;
  final TokenStore _tokens;

  SessionStatus _status = SessionStatus.restoring;
  UserProfile? _user;
  bool _endedByServer = false;

  SessionStatus get status => _status;
  UserProfile? get user => _user;

  /// Whether the learner was signed out by the server and needs to be told why.
  bool get endedByServer => _endedByServer;

  /// Continues the session saved on the phone. Only an answer from the server ends it:
  /// without a connection the token is kept and this can be called again.
  Future<void> restore() async {
    if (_api.baseUrl == null) return _show(SessionStatus.notConfigured);
    _show(SessionStatus.restoring);
    final token = _api.token ??= await _tokens.read();
    if (token == null) return _show(SessionStatus.signedOut);
    try {
      final user = await _api.fetchProfile();
      if (_api.token != token) return;
      _user = user;
      _show(SessionStatus.signedIn);
    } on ApiException {
      if (_api.token == token) _show(SessionStatus.unreachable);
    }
  }

  /// Asks for the profile again: the level and the streak change while the learner practises.
  Future<void> refresh() async {
    final token = _api.token;
    if (_status != SessionStatus.signedIn || token == null) return;
    try {
      final user = await _api.fetchProfile();
      if (_api.token != token) return;
      _user = user;
      notifyListeners();
    } on ApiException {
      // What was known before stays
    }
  }

  Future<void> signIn(String identifier, String password) async =>
      _start(await _api.login(identifier, password));

  Future<void> register({
    required String username,
    required String displayName,
    required String password,
    required String email,
    required UiLang uiLang,
    required AccentTarget accent,
  }) async => _start(
    await _api.register(
      username: username,
      displayName: displayName,
      password: password,
      email: email,
      uiLang: uiLang,
      accent: accent,
    ),
  );

  /// Begins a sign-in with Telegram, or gives the signed-in account its Telegram.
  Future<TelegramDoor> openTelegramDoor() =>
      _api.openTelegramDoor(forAccount: _status == SessionStatus.signedIn);

  /// Whether somebody has agreed in Telegram. The learner is signed in then.
  Future<bool> passTelegramDoor(String secret) async {
    final session = await _api.passTelegramDoor(secret);
    if (session == null) return false;
    await _start(session);
    return true;
  }

  Future<void> signInDemo(UiLang uiLang) async => _start(await _api.signInDemo(uiLang));

  Future<void> requestPasswordReset(String email) => _api.requestPasswordReset(email);

  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async =>
      _start(await _api.changePassword(currentPassword: currentPassword, newPassword: newPassword));

  /// Gives a partner, or the reader of words and sentences, another voice.
  Future<void> chooseVoice({required String who, required String voice}) async {
    final token = _api.token;
    final user = await _api.chooseVoice(who: who, voice: voice);
    if (_api.token != token) return;
    _user = user;
    notifyListeners();
  }

  Future<void> changeEmail({required String email, required String password}) async {
    final token = _api.token;
    final user = await _api.changeEmail(email: email, password: password);
    if (_api.token != token) return;
    _user = user;
    notifyListeners();
  }

  Future<void> signOut() => _end(byServer: false);

  Future<void> deleteAccount({required String? password}) async {
    await _api.deleteAccount(password: password);
    await _end(byServer: false);
  }

  Future<void> _start(AuthSession session) async {
    _api.token = session.token;
    _user = session.user;
    _endedByServer = false;
    _show(SessionStatus.signedIn);
    await _tokens.write(session.token);
  }

  Future<void> _end({required bool byServer}) async {
    _api.token = null;
    _user = null;
    _endedByServer = byServer;
    _show(SessionStatus.signedOut);
    await _tokens.clear();
  }

  void _show(SessionStatus status) {
    _status = status;
    notifyListeners();
  }
}

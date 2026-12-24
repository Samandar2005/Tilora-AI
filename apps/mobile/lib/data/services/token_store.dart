import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Keeps the session token in the iOS Keychain or behind an Android Keystore key.
///
/// Never throws. If the phone's secure storage does not work, the learner stays signed in
/// until the app is closed and signs in again next time.
class TokenStore {
  const TokenStore([this._storage = const FlutterSecureStorage()]);

  static const String key = 'tilora.session_token';

  final FlutterSecureStorage _storage;

  Future<String?> read() async {
    try {
      return await _storage.read(key: key);
    } on Object {
      return null;
    }
  }

  Future<void> write(String token) async {
    try {
      await _storage.write(key: key, value: token);
    } on Object {
      await clear(); // an older token must not come back after a restart
    }
  }

  Future<void> clear() async {
    try {
      await _storage.delete(key: key);
    } on Object {
      // The server still rejects the token once it has expired
    }
  }
}

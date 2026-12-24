import 'package:shared_preferences/shared_preferences.dart';

/// Settings and review progress kept on the phone.
///
/// Never throws: when the phone's storage is damaged or unavailable the app still works,
/// it only forgets these values on restart.
class LocalStore {
  LocalStore(this._prefs);

  final SharedPreferences? _prefs;

  static Future<LocalStore> open() async {
    try {
      return LocalStore(await SharedPreferences.getInstance());
    } on Object {
      return LocalStore(null);
    }
  }

  String? read(String key) {
    try {
      return _prefs?.getString(key);
    } on Object {
      return null; // another type was stored under this key
    }
  }

  Future<void> write(String key, String value) async {
    try {
      await _prefs?.setString(key, value);
    } on Object {
      // Nothing useful to tell the learner: the value stays in memory for this run
    }
  }
}

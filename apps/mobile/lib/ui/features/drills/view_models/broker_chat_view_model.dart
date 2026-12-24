import 'package:flutter/foundation.dart';

import '../../../../data/app_settings.dart';
import '../../../../data/services/tilora_api_service.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/error_text.dart';

/// Written practice with an AI freight broker.
class BrokerChatViewModel extends ChangeNotifier {
  BrokerChatViewModel({required this._api, required this._settings});

  final TiloraApiService _api;
  final AppSettings _settings;

  /// How many earlier lines the AI is reminded of.
  static const int _historyLines = 12;

  List<ChatLine> _lines = const [];
  bool _sending = false;
  Tr? _problem;

  List<ChatLine> get lines => _lines;
  bool get sending => _sending;
  Tr? get problem => _problem;

  /// Whether the message got its answer. If not, it is taken back out of the dialogue.
  Future<bool> send(String text) async {
    final message = text.trim();
    if (message.isEmpty || _sending) return false;
    final earlier = _lines;
    final dialogue = _lines = [...earlier, ChatLine(fromLearner: true, text: message)];
    _sending = true;
    _problem = null;
    notifyListeners();

    try {
      final reply = await _api.sendBrokerMessage(
        message: message,
        history: earlier.length > _historyLines
            ? earlier.sublist(earlier.length - _historyLines)
            : earlier,
        uiLang: _settings.uiLang,
        accent: _settings.accent,
      );
      if (!identical(_lines, dialogue)) return false; // cleared meanwhile
      _lines = [...dialogue, ChatLine(fromLearner: false, text: reply)];
      _sending = false;
      notifyListeners();
      return true;
    } on ApiException catch (e) {
      if (!identical(_lines, dialogue)) return false;
      _lines = earlier;
      _sending = false;
      _problem = e.error.text;
      notifyListeners();
      return false;
    }
  }

  void clear() {
    _lines = const [];
    _sending = false;
    _problem = null;
    notifyListeners();
  }
}

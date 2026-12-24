import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../../../config/api_address.dart';
import '../../../../data/app_settings.dart';
import '../../../../data/local_store.dart';
import '../../../../data/repositories/offline_cache_repository.dart';
import '../../../../data/services/tilora_api_service.dart';
import '../../../../data/services/token_store.dart';
import '../../../../data/services/voice_player.dart';
import '../../../../data/services/voice_recorder.dart';
import '../../../../domain/models/phonetic_rule.dart';
import '../../../../domain/models/practice_drills.dart';
import '../../../../domain/models/sm2_card.dart';
import '../../auth/view_models/session_view_model.dart';
import '../../coach/view_models/coach_view_model.dart';
import '../../drills/view_models/broker_chat_view_model.dart';

/// Root view model: the selected tab, the offline practice, and how the session, the settings
/// and the conversations depend on each other.
class AppViewModel extends ChangeNotifier {
  AppViewModel({
    required LocalStore store,
    required this._api,
    required TokenStore tokens,
    required VoiceRecorder recorder,
    required VoicePlayer player,
  })  : settings = AppSettings(store),
        _practice = OfflineCacheRepository(store: store),
        session = SessionViewModel(api: _api, tokens: tokens) {
    coach = CoachViewModel(api: _api, recorder: recorder, player: player, settings: settings);
    brokerChat = BrokerChatViewModel(api: _api, settings: settings);
    session.addListener(_onSessionChanged);
    settings.addListener(notifyListeners);
  }

  static const int talkTab = 0;

  final TiloraApiService _api;
  final OfflineCacheRepository _practice;
  final AppSettings settings;
  final SessionViewModel session;
  late final CoachViewModel coach;
  late final BrokerChatViewModel brokerChat;

  int _selectedTab = talkTab;
  bool _wasSignedIn = false;
  bool _savingSettings = false;

  int get selectedTab => _selectedTab;
  UiLang get uiLang => settings.uiLang;
  AccentTarget get targetAccent => settings.accent;

  List<PhoneticRule> get rules => _practice.getTop12Rules();
  List<OfflineDrill> get drills => _practice.getOfflineDrills();
  List<Sm2Card> get dueCards => _practice.getDueCards();
  List<Sm2Card> get allCards => _practice.getAllCards();

  void setUiLang(UiLang lang) {
    settings.choose(uiLang: lang);
    unawaited(_saveSettings());
  }

  void setAccentTarget(AccentTarget accent) {
    settings.choose(accent: accent);
    unawaited(_saveSettings());
  }

  void setTab(int index) {
    if (_selectedTab == index) return;
    if (_selectedTab == talkTab) unawaited(coach.leave());
    _selectedTab = index;
    notifyListeners();
  }

  void gradeCard(String cardId, Sm2Quality quality) {
    unawaited(_practice.gradeCard(cardId, quality));
    notifyListeners();
  }

  /// The server this build talks to, or `null`. Only debug builds can change it.
  String? get serverAddress => _api.baseUrl;

  void changeServer(String address) {
    if (!kDebugMode) return;
    _api.baseUrl = ApiAddress.normalize(address, httpsOnly: false);
    unawaited(session.restore());
  }

  void _onSessionChanged() {
    final signedIn = session.status == SessionStatus.signedIn;
    if (signedIn && !_wasSignedIn) {
      if (settings.unsaved) {
        unawaited(_saveSettings());
      } else if (session.user case final user?) {
        settings.adopt(user);
      }
    }
    if (session.status == SessionStatus.signedOut) {
      unawaited(coach.forgetLearner());
      brokerChat.clear();
      if (session.endedByServer) setTab(talkTab); // where the sign-in form is
    }
    _wasSignedIn = signedIn;
    notifyListeners();
  }

  /// Copies the learner's choices to their profile. Without a connection they stay marked as
  /// unsaved and are sent after the next start.
  Future<void> _saveSettings() async {
    if (_savingSettings) return;
    _savingSettings = true;
    while (settings.unsaved && session.status == SessionStatus.signedIn) {
      final (uiLang, accent) = (settings.uiLang, settings.accent);
      try {
        await _api.updateProfile(uiLang: uiLang, accent: accent);
      } on ApiException {
        break;
      }
      if (settings.uiLang == uiLang && settings.accent == accent) settings.markSaved(saved: true);
    }
    _savingSettings = false;
  }

  @override
  void dispose() {
    session.dispose();
    coach.dispose();
    brokerChat.dispose();
    settings.dispose();
    super.dispose();
  }
}

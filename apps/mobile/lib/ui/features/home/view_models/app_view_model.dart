import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:flutter/material.dart' show ThemeMode;

import '../../../../config/api_address.dart';
import '../../../../config/app_build.dart';
import '../../../../data/app_settings.dart';
import '../../../../data/local_store.dart';
import '../../../../data/repositories/offline_cache_repository.dart';
import '../../../../data/services/tilora_api_service.dart';
import '../../../../data/services/token_store.dart';
import '../../../../data/services/voice_player.dart';
import '../../../../data/services/voice_recorder.dart';
import '../../../../domain/models/partner.dart';
import '../../../../domain/models/phonetic_rule.dart';
import '../../../../domain/models/practice_drills.dart';
import '../../../../domain/models/scene.dart';
import '../../../../domain/models/today.dart';
import '../../../../domain/models/voice_choice.dart';
import '../../../core/speaker.dart';
import '../../auth/view_models/session_view_model.dart';
import '../../coach/view_models/coach_view_model.dart';
import '../../homework/homework_view_model.dart';
import '../../mate/mate_view_model.dart';
import '../../scenes/view_models/scene_view_model.dart';
import '../../sounds/sound_view_model.dart';
import '../../words/view_models/words_view_model.dart';
import 'hub_view_model.dart';

/// The five parts of the app, the same as on the web.
enum AppTab { today, talk, words, sounds, scenes }

/// Root view model: the selected tab, and how the session, the settings, the words and the
/// conversations depend on each other.
class AppViewModel extends ChangeNotifier {
  AppViewModel({
    required LocalStore store,
    required this.api,
    required TokenStore tokens,
    required this._recorder,
    required this._player,
    this.openLink = _openOutside,
    this._build = AppBuild.number,
  }) : settings = AppSettings(store),
       _practice = OfflineCacheRepository(store: store),
       session = SessionViewModel(api: api, tokens: tokens),
       hub = HubViewModel(api: api) {
    speaker = Speaker(api: api, player: _player, settings: settings);
    coach = CoachViewModel(api: api, recorder: _recorder, speaker: speaker, settings: settings);
    words = WordsViewModel(api: api, store: store, settings: settings, practice: _practice);
    session.addListener(_onSessionChanged);
    settings.addListener(notifyListeners);
  }

  final TiloraApiService api;

  /// Opens a link in the app it belongs to, or in the browser.
  final Future<bool> Function(Uri link) openLink;
  static Future<bool> _openOutside(Uri link) =>
      launchUrl(link, mode: LaunchMode.externalApplication);

  /// The number of this build; 0 when it was not made to be handed out.
  final int _build;
  Uri? _newerApp;

  /// Where a newer version of the app can be had, if there is one.
  Uri? get newerApp => _newerApp;

  final VoiceRecorder _recorder;
  final VoicePlayer _player;
  final OfflineCacheRepository _practice;
  final AppSettings settings;
  final SessionViewModel session;
  final HubViewModel hub;
  late final Speaker speaker;
  late final CoachViewModel coach;
  late final WordsViewModel words;

  AppTab _tab = AppTab.today;
  bool _wasSignedIn = false;
  bool _savingSettings = false;

  AppTab get tab => _tab;
  UiLang get uiLang => settings.uiLang;
  AccentTarget get targetAccent => settings.accent;
  ThemeMode get themeMode => settings.themeMode;
  bool get isSignedIn => session.status == SessionStatus.signedIn;

  List<PhoneticRule> get rules => _practice.getTop12Rules();
  List<OfflineDrill> get drills => _practice.getOfflineDrills();

  void setUiLang(UiLang lang) {
    settings.choose(uiLang: lang);
    unawaited(_saveSettings());
  }

  void setAccentTarget(AccentTarget accent) {
    settings.choose(accent: accent);
    unawaited(_saveSettings());
  }

  /// Gives [partner] another voice or, without one, whoever reads words and sentences. Returns what
  /// went wrong.
  Future<ApiError?> chooseVoice(Partner? partner, String voice) async {
    try {
      await session.chooseVoice(who: partner?.id ?? VoiceChoice.reader, voice: voice);
    } on ApiException catch (e) {
      return e.error;
    }
    if (partner == null) {
      speaker.forgetClips();
    } else {
      coach.giveVoice(partner.id, voice);
    }
    return null;
  }

  /// Asks whether the app has a newer version. It does not come from a store that would say so.
  Future<void> lookForNewerApp() async {
    if (_build == 0 || api.baseUrl == null) return;
    try {
      _newerApp = await api.findNewerApp(_build);
      notifyListeners();
    } on ApiException {
      // It is asked again at the next start
    }
  }

  void setTab(AppTab tab) {
    if (_tab == tab) return;
    unawaited(quiet());
    _tab = tab;
    notifyListeners();
    // What was done elsewhere has to be ticked off
    if (tab == AppTab.today) unawaited(refreshToday());
  }

  /// Nothing is recorded or played behind the learner's back.
  Future<void> quiet() async {
    await coach.leave();
    await speaker.stop();
  }

  Future<void> refreshToday() async {
    if (!isSignedIn) return;
    await words.send(); // the plan and the homework count what was reviewed
    await Future.wait([hub.refreshToday(), words.refresh(), session.refresh()]);
  }

  /// Whether somebody has agreed in Telegram to what was begun here.
  Future<bool> passTelegramDoor(String secret) async {
    final wasSignedIn = isSignedIn;
    if (!await session.passTelegramDoor(secret)) return false;
    if (wasSignedIn) {
      // The words and talks of the bot have come with it
      unawaited(refreshToday());
      unawaited(coach.open(partnerId: session.user?.partnerId ?? ''));
    }
    return true;
  }

  /// Whether the learner may play a scene. One that a teacher has given is open without Pro.
  bool canPlay(Scene scene) =>
      scene.isFree || scene.isOwn || (session.user?.isPro ?? false) || hub.isGiven(scene);

  /// The page that shows it disposes of it.
  SceneViewModel playScene(Scene scene) => SceneViewModel(
    scene: scene,
    api: api,
    recorder: _recorder,
    speaker: speaker,
    settings: settings,
  );

  HomeworkViewModel answerHomework(Homework homework) => HomeworkViewModel(
    homework: homework,
    api: api,
    recorder: _recorder,
    speaker: speaker,
    settings: settings,
  );

  /// The page that shows it disposes of it.
  MateViewModel talkInUzbek() =>
      MateViewModel(api: api, recorder: _recorder, speaker: speaker, settings: settings);

  SoundViewModel practiseSound(int ruleId) => SoundViewModel(
    ruleId: ruleId,
    api: api,
    recorder: _recorder,
    speaker: speaker,
    settings: settings,
  );

  /// The server this build talks to, or `null`. Only debug builds can change it.
  String? get serverAddress => api.baseUrl;

  void changeServer(String address) {
    if (!kDebugMode) return;
    api.baseUrl = ApiAddress.normalize(address, httpsOnly: false);
    unawaited(session.restore());
  }

  void _onSessionChanged() {
    final user = session.user;
    settings.level = user?.level.name ?? '';
    if (isSignedIn && !_wasSignedIn && user != null) {
      if (settings.unsaved) {
        unawaited(_saveSettings());
      } else {
        settings.adopt(user);
      }
      unawaited(words.open(user.id));
      unawaited(words.send().then((_) => hub.open()));
      unawaited(coach.open(partnerId: user.partnerId));
    }
    if (session.status == SessionStatus.unreachable) words.openKept();
    if (session.status == SessionStatus.signedOut) {
      unawaited(coach.forgetLearner());
      unawaited(words.close(keep: session.endedByServer));
      speaker.clear();
      hub.clear();
      if (session.endedByServer) setTab(AppTab.today); // where the sign-in form is
    }
    _wasSignedIn = isSignedIn;
    notifyListeners();
  }

  /// Copies the learner's choices to their profile. Without a connection they stay marked as
  /// unsaved and are sent after the next start.
  Future<void> _saveSettings() async {
    if (_savingSettings) return;
    _savingSettings = true;
    while (settings.unsaved && isSignedIn) {
      final (uiLang, accent) = (settings.uiLang, settings.accent);
      try {
        await api.updateProfile(uiLang: uiLang, accent: accent);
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
    words.dispose();
    hub.dispose();
    speaker.dispose();
    settings.dispose();
    unawaited(_recorder.dispose());
    unawaited(_player.dispose());
    super.dispose();
  }
}

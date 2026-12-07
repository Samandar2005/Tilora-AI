import 'package:flutter/foundation.dart';
import '../../../../data/repositories/offline_cache_repository.dart';
import '../../../../data/services/audio_pipeline_service.dart';
import '../../../../data/services/tilora_api_service.dart';
import '../../../../domain/models/phonetic_rule.dart';
import '../../../../domain/models/practice_drills.dart';
import '../../../../domain/models/sm2_card.dart';

/// Root application ViewModel managing 4-alphabet localization, US/UK accent,
/// offline drills, SM-2 review queue, live API connectivity, and 3G/4G Opus pipeline.
class AppViewModel extends ChangeNotifier {
  AppViewModel({
    required this.cacheRepo,
    required this.audioPipeline,
    TiloraApiService? apiService,
  }) : apiService = apiService ?? TiloraApiService();

  final OfflineCacheRepository cacheRepo;
  final AudioPipelineService audioPipeline;
  final TiloraApiService apiService;

  UiLang _uiLang = UiLang.uzLatn;
  AccentTarget _targetAccent = AccentTarget.us;
  int _selectedTab = 0;

  bool _checkingApi = false;
  ApiHealthStatus? _apiHealth;
  String? _apiError;
  bool _sendingChat = false;
  String? _lastAiReply;
  bool _optInDataset = false;
  LiveVoiceCoachResult? _liveCoachResult;

  UiLang get uiLang => _uiLang;
  AccentTarget get targetAccent => _targetAccent;
  int get selectedTab => _selectedTab;
  bool get checkingApi => _checkingApi;
  ApiHealthStatus? get apiHealth => _apiHealth;
  String? get apiError => _apiError;
  bool get sendingChat => _sendingChat;
  String? get lastAiReply => _lastAiReply;
  bool get optInDataset => _optInDataset;
  LiveVoiceCoachResult? get liveCoachResult => _liveCoachResult;

  List<PhoneticRule> get rules => cacheRepo.getTop12Rules();
  List<OfflineDrill> get drills => cacheRepo.getOfflineDrills();
  List<Sm2Card> get dueCards => cacheRepo.getDueCards();
  List<Sm2Card> get allCards => cacheRepo.getAllCards();

  void setUiLang(UiLang lang) {
    if (_uiLang == lang) return;
    _uiLang = lang;
    notifyListeners();
  }

  void setAccentTarget(AccentTarget accent) {
    if (_targetAccent == accent) return;
    _targetAccent = accent;
    notifyListeners();
  }

  void setTab(int index) {
    if (_selectedTab == index) return;
    _selectedTab = index;
    notifyListeners();
  }

  void gradeSm2Card(String cardId, Sm2Quality quality) {
    cacheRepo.gradeCard(cardId, quality);
    notifyListeners();
  }

  void simulate3gReconnect() {
    audioPipeline.nextReconnectDelay();
    notifyListeners();
  }

  void toggleRnNoise(bool enabled) {
    audioPipeline.rnNoiseEnabled = enabled;
    notifyListeners();
  }

  void setOptInDataset(bool enabled) {
    _optInDataset = enabled;
    notifyListeners();
  }

  void setLiveCoachResult(LiveVoiceCoachResult res) {
    _liveCoachResult = res;
    notifyListeners();
  }

  void updateApiBaseUrl(String nextUrl) {
    apiService.baseUrl = nextUrl.trim();
    notifyListeners();
  }

  Future<void> checkApiConnection() async {
    _checkingApi = true;
    _apiError = null;
    notifyListeners();
    try {
      _apiHealth = await apiService.checkHealth();
    } catch (err) {
      _apiHealth = null;
      _apiError = err.toString();
    } finally {
      _checkingApi = false;
      notifyListeners();
    }
  }

  Future<void> askLiveCoach(String utterance) async {
    if (utterance.trim().isEmpty) return;
    _sendingChat = true;
    _apiError = null;
    notifyListeners();
    try {
      _lastAiReply = await apiService.sendRoleplayTurn(
        scenarioSlug: 'dispatch-rate-negotiation',
        userUtterance: utterance.trim(),
        accentCode: _targetAccent.code,
        uiLangCode: _uiLang.code,
      );
    } catch (err) {
      _apiError = err.toString();
    } finally {
      _sendingChat = false;
      notifyListeners();
    }
  }
}

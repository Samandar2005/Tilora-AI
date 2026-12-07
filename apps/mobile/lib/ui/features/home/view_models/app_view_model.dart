import 'package:flutter/foundation.dart';
import '../../../../data/repositories/offline_cache_repository.dart';
import '../../../../data/services/audio_pipeline_service.dart';
import '../../../../domain/models/phonetic_rule.dart';
import '../../../../domain/models/practice_drills.dart';
import '../../../../domain/models/sm2_card.dart';

/// Root application ViewModel managing 4-alphabet localization, US/UK accent,
/// offline drills, SM-2 review queue, and 3G/4G Opus audio pipeline state.
class AppViewModel extends ChangeNotifier {
  AppViewModel({
    required this.cacheRepo,
    required this.audioPipeline,
  });

  final OfflineCacheRepository cacheRepo;
  final AudioPipelineService audioPipeline;

  UiLang _uiLang = UiLang.uzLatn;
  AccentTarget _targetAccent = AccentTarget.us;
  int _selectedTab = 0;

  UiLang get uiLang => _uiLang;
  AccentTarget get targetAccent => _targetAccent;
  int get selectedTab => _selectedTab;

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
}

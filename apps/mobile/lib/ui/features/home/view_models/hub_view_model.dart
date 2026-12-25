import 'package:flutter/foundation.dart';

import '../../../../data/services/tilora_api_service.dart';
import '../../../../domain/models/account.dart';
import '../../../../domain/models/scene.dart';
import '../../../../domain/models/today.dart';

/// What the server has ready for the learner: the day's plan, homework, scenes, measured sounds.
class HubViewModel extends ChangeNotifier {
  HubViewModel({required this._api});

  final TiloraApiService _api;

  List<PlanStep>? _plan;
  List<Homework> _homework = const [];
  List<Scene> _scenes = const [];
  List<Scene> _ownScenes = const [];
  List<StudyGroup> _groups = const [];
  Map<int, int> _soundScores = const {};
  int _session = 0;
  bool _disposed = false;

  /// `null` until it has arrived. What this app cannot do itself comes last.
  List<PlanStep>? get plan => _plan == null
      ? null
      : [
          for (final isHere in [true, false])
            for (final step in _plan!)
              if (step.kind.isHere == isHere) step,
        ];

  /// What is still to do first, then what is done or late.
  List<Homework> get homework => [
    for (final open in [true, false])
      for (final item in _homework)
        if (item.isOpen == open) item,
  ];
  List<Scene> get scenes => _scenes;

  /// Scenes the learner made in the web app.
  List<Scene> get ownScenes => _ownScenes;
  List<StudyGroup> get groups => _groups;

  /// 0..100 by sound, for those that were measured.
  Map<int, int> get soundScores => _soundScores;

  Scene? sceneOf(String slug) =>
      [..._scenes, ..._ownScenes].where((scene) => scene.slug == slug).firstOrNull;

  /// Whether a teacher has given this scene: then it is open without Pro.
  bool isGiven(Scene scene) =>
      _homework.any((item) => item.kind == HomeworkKind.scene && item.slug == scene.slug);

  /// Loads what changes during a day. Each part fills in when it arrives; one that does not leaves
  /// the others alone.
  Future<void> refreshToday() => Future.wait([
    _load(_api.fetchPlan, (plan) => _plan = plan),
    _load(_api.fetchHomework, (homework) => _homework = homework),
    _load(_api.fetchSoundScores, (scores) => _soundScores = scores),
  ]);

  Future<void> refreshScenes() => _load(_api.fetchScenes, (scenes) {
    _scenes = scenes.catalogue;
    _ownScenes = scenes.own;
  });

  Future<void> refreshGroups() => _load(_api.fetchGroups, (groups) => _groups = groups);

  Future<void> open() =>
      Future.wait([refreshToday(), refreshScenes(), refreshGroups()]).then((_) {});

  void clear() {
    _session += 1;
    _plan = null;
    _homework = const [];
    _scenes = const [];
    _ownScenes = const [];
    _groups = const [];
    _soundScores = const {};
    notifyListeners();
  }

  Future<void> _load<T>(Future<T> Function() fetch, void Function(T) apply) async {
    final session = _session;
    try {
      final result = await fetch();
      if (_disposed || session != _session) return;
      apply(result);
      notifyListeners();
    } on ApiException {
      // What was there before stays
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

import 'dart:async';
import 'dart:math' as math;

import '../../../../data/services/tilora_api_service.dart';
import '../../../../domain/models/scene.dart';
import '../../../../domain/use_cases/clip_upload.dart';
import '../../../../domain/use_cases/speech_capture.dart';
import '../../../core/speaking_view_model.dart';

/// One role-play: the other person speaks first, and goals are ticked off along the way.
class SceneViewModel extends SpeakingViewModel {
  SceneViewModel({
    required this.scene,
    required this._api,
    required super.recorder,
    required super.speaker,
    required super.settings,
  }) {
    _begin();
  }

  /// The API takes at most as many lines, spoken and saved.
  static const int _maxLines = 30;

  final Scene scene;
  final TiloraApiService _api;

  List<ChatLine> _lines = const [];
  List<String> _goalsDone = const [];
  String? _threadId;
  bool _isOpening = true;

  List<ChatLine> get lines => _lines;

  /// Whether the learner has said something in this talk.
  bool get isUnderWay => _lines.any((line) => line.fromLearner);

  /// Whether a saved talk is still being looked up.
  bool get isOpening => _isOpening;

  /// The saved talk on the server, or `null` before the first answer.
  String? get threadId => _threadId;

  bool isDone(String goalId) => _goalsDone.contains(goalId);
  int get goalsReached => scene.goals.where((goal) => isDone(goal.id)).length;

  /// Goes on with a talk that was saved here or in the web app.
  Future<void> open() async {
    try {
      final saved = await _api.fetchSceneTalk(scene);
      if (saved != null && saved.lines.isNotEmpty && !isUnderWay && isReady) {
        _threadId = saved.id;
        _lines = saved.lines;
        _goalsDone = saved.goalsDone;
      }
    } on ApiException {
      // It starts from the beginning
    }
    _isOpening = false;
    changed();
  }

  /// Plays the scene once more. The earlier talk stays saved.
  Future<void> startAgain() async {
    _begin();
    _threadId = null;
    await abandon();
  }

  void _begin() {
    _goalsDone = const [];
    _lines = [if (scene.opening.isNotEmpty) ChatLine(fromLearner: false, text: scene.opening)];
  }

  @override
  ClipUpload newUpload() => ClipUpload(_api.sendClipPiece);

  @override
  Future<void> deliver({
    required VoiceRecording? recording,
    required String text,
    required bool Function() isCurrent,
  }) async {
    final answer = await _api.sendSceneTurn(
      scene: scene,
      recording: recording,
      text: text,
      history: _lines,
      goalsDone: _goalsDone,
      uiLang: settings.uiLang,
      accent: settings.accent,
    );
    if (!isCurrent()) return;
    final all = [
      ..._lines,
      ChatLine(fromLearner: true, text: answer.heard),
      ChatLine(fromLearner: false, text: answer.reply),
    ];
    _lines = List.unmodifiable(all.sublist(math.max(0, all.length - _maxLines)));
    _goalsDone = answer.goalsDone;
    unawaited(_save(isCurrent));
    answerAloud(answer.reply, voice: scene.voice);
  }

  Future<void> _save(bool Function() isCurrent) async {
    try {
      final id = await _api.saveSceneTalk(
        id: _threadId,
        scene: scene,
        title: scene.titles[settings.uiLang] ?? scene.slug,
        lines: _lines,
        goalsDone: _goalsDone,
        accent: settings.accent,
      );
      if (isCurrent() && id.isNotEmpty) _threadId = id;
    } on ApiException {
      // The talk goes on; the next answer saves all of it again
    }
  }
}

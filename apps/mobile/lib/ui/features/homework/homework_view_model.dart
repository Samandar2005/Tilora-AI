import '../../../data/services/tilora_api_service.dart';
import '../../../domain/models/today.dart';
import '../../../domain/use_cases/speech_capture.dart';
import '../../core/speaking_view_model.dart';

/// Answering a teacher's question aloud, and the marks that come back at once.
class HomeworkViewModel extends SpeakingViewModel {
  HomeworkViewModel({
    required this.homework,
    required this._api,
    required super.recorder,
    required super.speaker,
    required super.settings,
  }) : _answer = homework.answer,
       _score = homework.score,
       _best = homework.score,
       _attempts = homework.attempts;

  /// The API allows as many.
  static const int _maxAttempts = 5;

  final Homework homework;
  final TiloraApiService _api;

  MarkedAnswer? _answer;
  int? _score;
  int? _best;
  int _attempts;

  /// The marked answer on the screen: the best one so far, or the one just given.
  MarkedAnswer? get answer => _answer;
  int? get score => _score;

  /// The best score so far, or `null` before the first answer.
  int? get best => _best;

  /// After the last day only those who have not answered yet still can.
  bool get isClosed => homework.isLate && _best != null;
  bool get canTry => !isClosed && _attempts < _maxAttempts;

  /// Somebody who thinks about a long answer pauses in it.
  @override
  bool get endsAtPause => false;

  @override
  Duration get longest => const Duration(minutes: 2);

  /// Puts the marked answer away and listens to a new one.
  Future<void> tryAgain() async {
    if (!canTry) return;
    _answer = null;
    await toggleMicrophone();
  }

  @override
  Future<void> deliver({
    required VoiceRecording? recording,
    required String text,
    required bool Function() isCurrent,
  }) async {
    if (recording == null) return;
    final result = await _api.answerHomework(homework.id, recording);
    if (!isCurrent()) return;
    _answer = result.answer;
    _score = result.score;
    _best = result.best;
    _attempts = result.attempts;
    changed();
  }
}

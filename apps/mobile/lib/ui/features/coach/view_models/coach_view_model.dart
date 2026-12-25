import 'dart:async';
import 'dart:math' as math;

import '../../../../data/services/tilora_api_service.dart';
import '../../../../domain/json_reader.dart';
import '../../../../domain/models/coach_turn.dart';
import '../../../../domain/use_cases/clip_upload.dart';
import '../../../../domain/use_cases/speech_capture.dart';
import '../../../core/speaking_view_model.dart';

/// The conversation with the partner, who answers at once, and the coach, whose corrections follow.
class CoachViewModel extends SpeakingViewModel {
  CoachViewModel({
    required this._api,
    required super.recorder,
    required super.speaker,
    required super.settings,
  });

  static const int _maxTurns = 40;

  final TiloraApiService _api;

  List<CoachTurn> _turns = const [];
  CoachTopic _topic = CoachTopic.daily;
  String _threadId = '';
  String _repeatTarget = '';
  bool _optInDataset = false;

  List<CoachTurn> get turns => _turns;
  CoachTopic get topic => _topic;

  /// The conversation on the server, or empty before the first answer.
  String get threadId => _threadId;

  /// The phrase the learner was asked to say again, or empty.
  String get repeatTarget => _repeatTarget;

  /// Whether the learner agreed that recordings are stored for training the accent model.
  bool get optInDataset => _optInDataset;

  set topic(CoachTopic topic) {
    _topic = topic;
    changed();
  }

  set optInDataset(bool value) {
    _optInDataset = value;
    changed();
  }

  /// Goes on with the last conversation, also when it was held in the web app.
  Future<void> resume() async {
    if (_turns.isNotEmpty || !isReady) return;
    try {
      final last = await _api.fetchLastTalk();
      if (last == null || last.turns.isEmpty || _turns.isNotEmpty || !isReady) return;
      _threadId = last.id;
      _topic = last.topic;
      _turns = _latest(last.turns);
      changed();
    } on ApiException {
      // The learner starts a new one instead
    }
  }

  /// Goes on without repeating the phrase.
  void skipRepeat() {
    _repeatTarget = '';
    changed();
  }

  Future<void> startOver() async {
    _turns = const [];
    _threadId = '';
    _repeatTarget = '';
    await abandon();
  }

  /// Forgets everything about the learner who was signed in, including their consent.
  Future<void> forgetLearner() {
    _optInDataset = false;
    _topic = CoachTopic.daily;
    return startOver();
  }

  @override
  ClipUpload newUpload() => ClipUpload(_api.sendClipPiece);

  @override
  Future<void> deliver({
    required VoiceRecording? recording,
    required String text,
    required bool Function() isCurrent,
  }) async {
    final replied = Completer<String>();
    var heard = text;
    var turnId = '';
    final events = _api.sendCoachTurn(
      recording: recording,
      text: text,
      threadId: _threadId,
      topic: _topic,
      repeatTarget: _repeatTarget,
      uiLang: settings.uiLang,
      accent: settings.accent,
      optInDataset: _optInDataset,
    );
    // Not a loop: the corrections still arrive while the learner is giving the next answer
    events.listen(
      (event) {
        if (!isCurrent()) return;
        switch (event) {
          case LearnerHeard(:final text):
            heard = text;
            showPending(text);
          case PartnerReplied():
            turnId = event.turnId;
            _threadId = event.threadId;
            _repeatTarget = '';
            _turns = _latest([
              ..._turns,
              CoachTurn(
                id: event.turnId,
                learnerText: heard,
                typed: recording == null,
                partnerReply: event.text,
                ideas: event.ideas,
                isReviewing: true,
              ),
            ]);
            replied.complete(event.text);
          case TurnReviewed(:final analysis):
            _review(event.turnId, analysis);
        }
      },
      onError: (Object error) {
        if (!replied.isCompleted) return replied.completeError(error);
        if (isCurrent()) _review(turnId, null);
      },
      onDone: () {
        if (!replied.isCompleted) {
          return replied.completeError(const ApiException(ApiError.connection));
        }
        if (isCurrent()) _review(turnId, null);
      },
    );
    final reply = await replied.future;
    if (isCurrent()) answerAloud(reply);
  }

  static List<CoachTurn> _latest(List<CoachTurn> turns) =>
      List.unmodifiable(turns.sublist(math.max(0, turns.length - _maxTurns)));

  /// Puts the corrections under their turn. Without an [analysis] the turn stays without them.
  void _review(String turnId, Map<String, Object?>? analysis) {
    final index = _turns.indexWhere((turn) => turn.id == turnId && turn.isReviewing);
    if (index < 0) return;
    final turn = _turns[index];
    final heard = analysis?.text('heard_transcript') ?? '';
    // What was heard by the one who also listened to the sounds is closer to what was said
    final learnerText = turn.typed || heard.isEmpty ? turn.learnerText : heard;
    final review = analysis == null
        ? null
        : TurnReview.fromJson(analysis, learnerText: learnerText, typed: turn.typed);
    _turns = List.unmodifiable([
      ..._turns.take(index),
      CoachTurn(
        id: turn.id,
        learnerText: learnerText,
        typed: turn.typed,
        partnerReply: turn.partnerReply,
        ideas: turn.ideas,
        review: review,
      ),
      ..._turns.skip(index + 1),
    ]);
    if (index == _turns.length - 1) _repeatTarget = review?.repeatTarget ?? '';
    changed();
  }
}

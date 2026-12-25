import 'dart:async';
import 'dart:math' as math;

import '../../../../data/services/tilora_api_service.dart';
import '../../../../domain/json_reader.dart';
import '../../../../domain/models/coach_turn.dart';
import '../../../../domain/models/partner.dart';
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

  /// After this long a conversation is over, as on the web and in the bot: next time the partner
  /// begins a new one.
  static const Duration _sameTalk = Duration(hours: 6);

  final TiloraApiService _api;

  List<CoachTurn> _turns = const [];
  List<Partner> _partners = const [];
  String _partnerId = '';
  SavedTalk? _older;
  CoachTopic _topic = CoachTopic.daily;
  String _threadId = '';
  String _repeatTarget = '';
  bool _optInDataset = false;

  List<CoachTurn> get turns => _turns;

  /// The people to talk to; empty until they are known.
  List<Partner> get partners => _partners;

  /// Who the conversation is with, or `null` when nobody is known.
  Partner? get partner =>
      _partners.where((partner) => partner.id == _partnerId).firstOrNull ?? _partners.firstOrNull;

  /// The last conversation, when it is from another day and can be gone on with.
  SavedTalk? get older => _older;

  /// How often the learner has spoken in this conversation; the partner may have begun it.
  int get answersCount => _turns.where((turn) => turn.learnerText.isNotEmpty).length;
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

  /// Loads who there is to talk to, and goes on with the last conversation, also when it was held in
  /// the web app. One from another day is only offered.
  Future<void> open({String partnerId = ''}) async {
    if (_turns.isEmpty) _partnerId = partnerId;
    await Future.wait([_loadPartners(), _resume()]);
  }

  Future<void> _loadPartners() async {
    try {
      _partners = await _api.fetchPartners();
      changed();
    } on ApiException {
      // Everybody can talk to the first one without choosing
    }
  }

  Future<void> _resume() async {
    if (_turns.isNotEmpty || !isReady) return;
    try {
      final last = await _api.fetchLastTalk();
      if (last == null || last.turns.isEmpty || _turns.isNotEmpty || !isReady) return;
      final updatedAt = last.updatedAt;
      if (updatedAt == null || DateTime.now().difference(updatedAt) < _sameTalk) {
        goOnWith(last);
      } else if (last.wasAnswered) {
        _older = last;
        changed();
      }
    } on ApiException {
      // The learner starts a new one instead
    }
  }

  void goOnWith(SavedTalk talk) {
    _threadId = talk.id;
    _topic = talk.topic;
    if (talk.partnerId.isNotEmpty) _partnerId = talk.partnerId;
    _turns = _latest(talk.turns);
    _older = null;
    changed();
  }

  /// Chooses who to talk to, and lets them say hello, so that their voice is known.
  Future<void> choose(Partner partner) async {
    if (!isReady) return;
    _partnerId = partner.id;
    changed();
    await sayLine('Hi! I’m ${partner.name}.', voice: partner.voice);
  }

  /// The partner says the first line of a new conversation.
  Future<void> begin() => letThemBegin((isCurrent) async {
    final line = await _api.openTalk(
      partnerId: partner?.id ?? '',
      topic: _topic,
      uiLang: settings.uiLang,
      accent: settings.accent,
    );
    if (!isCurrent()) return;
    _threadId = line.threadId;
    if (line.partnerId.isNotEmpty) _partnerId = line.partnerId;
    _turns = List.unmodifiable([
      CoachTurn(
        id: line.turnId,
        learnerText: '',
        typed: false,
        partnerReply: line.text,
        ideas: line.ideas,
      ),
    ]);
    answerAloud(line.text, voice: partner?.voice ?? '');
  });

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
    _partnerId = '';
    _older = null;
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
      partnerId: partner?.id ?? '',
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
            if (event.partnerId.isNotEmpty) _partnerId = event.partnerId;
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
    if (isCurrent()) answerAloud(reply, voice: partner?.voice ?? '');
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

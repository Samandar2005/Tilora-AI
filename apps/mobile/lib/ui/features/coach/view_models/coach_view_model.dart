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
  bool _isAsking = false;
  String _fixingId = '';
  String _practisedRule = '';
  HowToSay? _given;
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

  /// Something else to talk about, in the learner's words; empty for one of the topics.
  String get ownTopic => _ownTopic;
  String _ownTopic = '';
  String get _context => _ownTopic.isEmpty ? _topic.code : _ownTopic;

  /// The conversation on the server, or empty before the first answer.
  String get threadId => _threadId;

  /// The phrase the learner was asked to say again, or empty.
  String get repeatTarget => _repeatTarget;

  /// Whether the next thing said or written is a question in the learner's own language.
  bool get isAsking => _isAsking;

  /// The turn whose mistake is being put right, or `null`.
  CoachTurn? get fixing =>
      _fixingId.isEmpty ? null : _turns.where((turn) => turn.id == _fixingId).firstOrNull;

  /// A rule that used to go wrong and was right in the last answer, or empty.
  String get practisedRule => _practisedRule;

  /// How to say what the learner has asked about, until they have said it.
  HowToSay? get given => _given;

  /// Whether the learner agreed that recordings are stored for training the accent model.
  bool get optInDataset => _optInDataset;

  set topic(CoachTopic topic) {
    _topic = topic;
    _ownTopic = '';
    changed();
  }

  /// Leaves the talk for a new one about [topic].
  Future<void> talkAbout(String topic) async {
    await startOver();
    _ownTopic = topic.trim();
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
    _endHelp();
    _threadId = talk.id;
    _topic = talk.topic;
    _ownTopic = '';
    if (talk.partnerId.isNotEmpty) _partnerId = talk.partnerId;
    _turns = _latest(talk.turns);
    _older = null;
    changed();
  }

  /// The learner has given a partner another voice.
  void giveVoice(String partnerId, String voice) {
    _partners = [
      for (final partner in _partners) partner.id == partnerId ? partner.withVoice(voice) : partner,
    ];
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
      topic: _context,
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

  void _endHelp() {
    _isAsking = false;
    _fixingId = '';
    _given = null;
  }

  /// "How do I say…?": the next words are in the learner's own language.
  Future<void> askHow() async {
    if (!isReady) return;
    _endHelp();
    _isAsking = true;
    changed();
    if (!isTyping) await toggleMicrophone();
  }

  /// Goes back to the talk without an answer, or with the answer read.
  Future<void> endHelp() async {
    final wasListening = _isAsking || _fixingId.isNotEmpty;
    _endHelp();
    changed();
    if (wasListening) await leave();
  }

  /// The learner wants to put the mistake of [turn] right: the next words are for that.
  Future<void> beginFix(CoachTurn turn) async {
    if (!isReady) return;
    _endHelp();
    _fixingId = turn.id;
    changed();
    if (!isTyping) await toggleMicrophone();
  }

  /// Shows what would have been right.
  Future<void> showAnswer(CoachTurn turn) =>
      letThemBegin((isCurrent) => _settle(turn.id, isCurrent, giveUp: true));

  Future<void> _settle(
    String turnId,
    bool Function() isCurrent, {
    VoiceRecording? recording,
    String text = '',
    bool giveUp = false,
  }) async {
    showPending(null); // it is not said to the partner
    final (:end, :hint) = await _api.fixMistake(
      recording: recording,
      text: text,
      giveUp: giveUp,
      threadId: _threadId,
      turnId: turnId,
      uiLang: settings.uiLang,
    );
    if (!isCurrent()) return;
    _turns = List.unmodifiable([
      for (final turn in _turns) turn.id == turnId ? turn.corrected(end, hint) : turn,
    ]);
    if (end != null) _fixingId = '';
  }

  Future<void> _findWords(VoiceRecording? recording, String text, bool Function() isCurrent) async {
    showPending(null); // it is not said to the partner
    try {
      final given = await _api.askHowToSay(
        recording: recording,
        text: text,
        threadId: _threadId,
        uiLang: settings.uiLang,
        accent: settings.accent,
      );
      if (!isCurrent()) return;
      _given = given;
      _isAsking = false;
    } on ApiException catch (e) {
      if (isCurrent()) {
        final canWrite = e.error == ApiError.writeInstead;
        _isAsking = canWrite;
        if (canWrite) isTyping = true;
      }
      rethrow;
    }
  }

  /// "I did not understand": the partner says the line of [turn] again, more simply and slowly.
  Future<void> saySimpler(CoachTurn turn) => letThemBegin((isCurrent) async {
    final line =
        turn.simpler ??
        await _api.saySimpler(
          threadId: _threadId,
          turnId: turn.id,
          uiLang: settings.uiLang,
          accent: settings.accent,
        );
    if (!isCurrent()) return;
    _turns = List.unmodifiable([
      for (final item in _turns) item.id == turn.id ? item.explained(line) : item,
    ]);
    answerAloud(line.text, voice: partner?.voice ?? '', slow: true);
  });

  /// Goes on without repeating the phrase.
  void skipRepeat() {
    _repeatTarget = '';
    changed();
  }

  Future<void> startOver() async {
    _endHelp();
    _practisedRule = '';
    _turns = const [];
    _threadId = '';
    _repeatTarget = '';
    await abandon();
  }

  /// Forgets everything about the learner who was signed in, including their consent.
  Future<void> forgetLearner() {
    _optInDataset = false;
    _topic = CoachTopic.daily;
    _ownTopic = '';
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
    if (_isAsking) return _findWords(recording, text, isCurrent);
    if (_fixingId.isNotEmpty) {
      return _settle(_fixingId, isCurrent, recording: recording, text: text);
    }
    final replied = Completer<String>();
    var heard = text;
    var turnId = '';
    final events = _api.sendCoachTurn(
      recording: recording,
      text: text,
      threadId: _threadId,
      partnerId: partner?.id ?? '',
      topic: _context,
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
            _given = null;
            _practisedRule = '';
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
          case TurnReviewed(:final analysis, :final practisedRule):
            if (event.turnId == _turns.lastOrNull?.id) _practisedRule = practisedRule;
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
      turn.reviewed(review, learnerText: learnerText),
      ..._turns.skip(index + 1),
    ]);
    if (index == _turns.length - 1) _repeatTarget = review?.repeatTarget ?? '';
    changed();
  }
}

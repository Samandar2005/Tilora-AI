import 'dart:async';

import '../../../data/services/tilora_api_service.dart';
import '../../../domain/models/coach_turn.dart';
import '../../../domain/models/mate.dart';
import '../../../domain/use_cases/clip_upload.dart';
import '../../../domain/use_cases/speech_capture.dart';
import '../../../l10n/app_strings.dart';
import '../../core/error_text.dart';
import '../../core/speaking_view_model.dart';

/// One line of a talk in Uzbek.
class MateLine {
  MateLine(this.text, {required this.fromLearner, this.learned = const []});

  final String text;
  final bool fromLearner;

  /// What the companion has remembered from it.
  List<MateFact> learned;

  /// The same in English, once it was asked for.
  HowToSay? english;
  bool isTranslating = false;
}

/// Talks in Uzbek with a companion who remembers: about anything, about a question, or a debate.
class MateViewModel extends SpeakingViewModel {
  MateViewModel({
    required this._api,
    required super.recorder,
    required super.speaker,
    required super.settings,
  });

  final TiloraApiService _api;

  MateHome? _home;
  Tr? _loadProblem;
  MateSetting _setting = const MateSetting();
  bool _isPrivate = false;
  List<MateLine>? _lines;
  List<String> _ideas = const [];
  List<MateFact> _facts = const [];
  String _threadId = '';

  MateHome? get home => _home;
  Tr? get loadProblem => _loadProblem;
  MateSetting get setting => _setting;

  /// Whether nothing of the talk is kept.
  bool get isPrivate => _isPrivate;
  set isPrivate(bool value) {
    _isPrivate = value;
    changed();
  }

  /// `null` before a talk.
  List<MateLine>? get lines => _lines;
  List<String> get ideas => _ideas;

  /// What the companion knows about the learner, newest first.
  List<MateFact> get facts => _facts;

  /// The saved talk; empty for a private one.
  String get threadId => _threadId;

  MatePerson? get person =>
      _home?.people.where((person) => person.id == _setting.person).firstOrNull;

  bool get canBegin =>
      _home != null && (_setting.mode == MateMode.free || _setting.topic.trim().isNotEmpty);

  /// Whether there is enough to look back on.
  bool get canFinish =>
      _threadId.isNotEmpty && (_lines ?? const []).where((line) => line.fromLearner).length > 1;

  set setting(MateSetting setting) {
    _setting = setting;
    changed();
  }

  Future<void> load() async {
    _loadProblem = null;
    changed();
    try {
      final home = await _api.fetchMate(settings.uiLang);
      _home = home;
      _facts = home.facts;
      if (_setting.person.isEmpty) _setting = _setting.change(person: home.person);
    } on ApiException catch (e) {
      _loadProblem = e.error.text;
    }
    changed();
  }

  /// Begins a talk: the companion says the first line.
  Future<void> begin() async {
    if (!canBegin || !isReady) return;
    _threadId = '';
    _ideas = const [];
    _lines = [];
    final isOpen = await letThemBegin((isCurrent) async {
      final answer = await _api.openMate(_setting, isPrivate: _isPrivate, uiLang: settings.uiLang);
      if (!isCurrent()) return;
      _threadId = answer.threadId;
      _lines = [MateLine(answer.reply, fromLearner: false)];
      _ideas = answer.ideas;
      answerAloud(answer.reply);
    });
    if (!isOpen && (_lines?.isEmpty ?? false)) {
      _lines = null;
      changed();
    }
  }

  /// Opens a saved talk. Returns what went wrong.
  Future<ApiError?> goOn(String id) async {
    try {
      final (:setting, :lines) = await _api.fetchMateThread(id);
      await abandon();
      _isPrivate = false;
      _setting = setting;
      _threadId = id;
      _ideas = const [];
      _lines = [for (final line in lines) MateLine(line.text, fromLearner: line.fromLearner)];
      changed();
      return null;
    } on ApiException catch (e) {
      return e.error;
    }
  }

  /// Back to the first page. What was said is kept, unless it was private.
  Future<void> close() async {
    _lines = null;
    _ideas = const [];
    _threadId = '';
    await abandon();
    await load();
  }

  Future<ApiError?> deleteThread(String id) => _try(() async {
    await _api.deleteMateThread(id);
    await load();
  });

  /// Forgets one thing, or everything without an [id].
  Future<ApiError?> forget([String id = 'all']) => _try(() async {
    _facts = await _api.forgetMateFact(id);
    final known = {for (final fact in _facts) fact.id};
    for (final line in _lines ?? const <MateLine>[]) {
      line.learned = [
        for (final fact in line.learned)
          if (known.contains(fact.id)) fact,
      ];
    }
    changed();
  });

  /// Says a line of the learner in English.
  Future<ApiError?> translate(MateLine line) => _try(() async {
    line.isTranslating = true;
    changed();
    try {
      line.english = await _api.askHowToSay(
        text: line.text.length > 400 ? line.text.substring(0, 400) : line.text,
        threadId: '',
        uiLang: settings.uiLang,
        accent: settings.accent,
      );
    } finally {
      line.isTranslating = false;
      changed();
    }
  });

  static Future<ApiError?> _try(Future<void> Function() work) async {
    try {
      await work();
      return null;
    } on ApiException catch (e) {
      return e.error;
    }
  }

  /// The companion speaks Uzbek, with a voice of their own.
  @override
  Future<void> read(String text, {String voice = '', bool slow = false}) =>
      speaker.sayUzbek(text, isMan: person?.isMan ?? false);

  @override
  ClipUpload newUpload() => ClipUpload(_api.sendClipPiece);

  @override
  Future<void> deliver({
    required VoiceRecording? recording,
    required String text,
    required bool Function() isCurrent,
  }) async {
    final lines = _lines ?? const <MateLine>[];
    final answer = await _api.sendMateTurn(
      _setting,
      threadId: _threadId,
      recording: recording,
      text: text,
      isPrivate: _isPrivate,
      history: [for (final line in lines) ChatLine(fromLearner: line.fromLearner, text: line.text)],
      uiLang: settings.uiLang,
    );
    if (!isCurrent()) return;
    _threadId = answer.threadId;
    _lines = [
      ...lines,
      MateLine(answer.heard, fromLearner: true, learned: answer.learned),
      MateLine(answer.reply, fromLearner: false),
    ];
    _facts = [...answer.learned, ..._facts];
    _ideas = answer.ideas;
    changed();
    // Whoever writes may be where nobody should hear it
    if (recording != null) answerAloud(answer.reply);
  }
}

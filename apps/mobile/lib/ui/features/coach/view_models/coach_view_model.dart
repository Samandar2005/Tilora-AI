import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';

import '../../../../data/app_settings.dart';
import '../../../../data/services/tilora_api_service.dart';
import '../../../../data/services/voice_player.dart';
import '../../../../data/services/voice_recorder.dart';
import '../../../../domain/models/coach_turn.dart';
import '../../../../domain/use_cases/speech_capture.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/error_text.dart';

enum CoachPhase {
  idle,

  /// The microphone is being switched on, or the learner is being asked for permission.
  starting,
  listening,

  /// The learner is speaking.
  hearing,
  thinking,
  playingFeedback,
  playingPartner,
}

/// The spoken conversation with the coach.
///
/// The learner's voice exists only in memory: it is overwritten as soon as it was sent or
/// is not needed.
class CoachViewModel extends ChangeNotifier {
  CoachViewModel({
    required this._api,
    required this._recorder,
    required this._player,
    required this._settings,
  });

  /// A recording is sent after this time even if the learner is still speaking.
  static const Duration maxRecording = Duration(seconds: 60);

  static const int _maxTurns = 40;

  /// Older turns keep their text but give up their voices, which take up memory.
  static const int _turnsWithVoice = 8;

  final TiloraApiService _api;
  final VoiceRecorder _recorder;
  final VoicePlayer _player;
  final AppSettings _settings;

  CoachPhase _phase = CoachPhase.idle;
  List<CoachTurn> _turns = const [];
  CoachTopic _topic = CoachTopic.daily;
  String _threadId = '';
  String _repeatTarget = '';
  String? _pendingText;
  Tr? _problem;
  bool _optInDataset = false;

  SpeechCapture? _capture;
  StreamSubscription<Uint8List>? _microphone;
  Timer? _recordingLimit;
  Future<void> _opening = Future<void>.value();

  /// Changes when the learner moves on, so that work still under way does not start a voice
  /// or the microphone behind their back.
  int _run = 0;

  /// Changes when the conversation is dropped, so that late answers to it are dropped too.
  int _conversation = 0;

  CoachPhase get phase => _phase;
  List<CoachTurn> get turns => _turns;
  CoachTopic get topic => _topic;

  /// The phrase the learner was asked to say again, or empty.
  String get repeatTarget => _repeatTarget;

  /// A typed answer that is on its way to the server.
  String? get pendingText => _pendingText;

  Tr? get problem => _problem;

  /// Whether the learner agreed that recordings are stored for training the accent model.
  bool get optInDataset => _optInDataset;

  bool get isPlaying =>
      _phase == CoachPhase.playingFeedback || _phase == CoachPhase.playingPartner;

  /// Whether a new answer can be given now.
  bool get isReady => _phase == CoachPhase.idle || isPlaying;

  /// Loudness of the microphone, 0..1.
  final ValueNotifier<double> micLevel = ValueNotifier(0);

  set topic(CoachTopic topic) {
    _topic = topic;
    notifyListeners();
  }

  set optInDataset(bool value) {
    _optInDataset = value;
    notifyListeners();
  }

  /// Starts listening, or sends what was said so far.
  Future<void> toggleMicrophone() async {
    if (isReady) {
      await _startRecording();
    } else if (_capture != null) {
      await _finishRecording();
    }
  }

  /// Sends a typed answer. `false` means it did not reach the coach.
  Future<bool> sendText(String text) async {
    final answer = text.trim();
    if (answer.isEmpty || !isReady) return false;
    _run += 1;
    _pendingText = answer;
    unawaited(_stopPlayer());
    return _exchange(text: answer);
  }

  /// Ends the voice that is playing; the next one of the same turn follows.
  Future<void> skipVoice() => _stopPlayer();

  Future<void> replay(CoachTurn turn, {required bool feedback}) async {
    final voice = feedback ? turn.feedbackVoice : turn.englishVoice;
    if (voice == null || !isReady) return;
    await _play([
      (feedback ? CoachPhase.playingFeedback : CoachPhase.playingPartner, voice),
    ]);
  }

  /// Goes on without repeating the phrase.
  void skipRepeat() {
    _repeatTarget = '';
    notifyListeners();
  }

  /// Called when the learner leaves the screen or the app: nothing is recorded or played there.
  /// An answer that is already on its way still arrives.
  Future<void> leave() async {
    if (_phase == CoachPhase.idle) return;
    _run += 1;
    final capture = _capture;
    if (_phase != CoachPhase.thinking) _show(CoachPhase.idle);
    if (capture != null) {
      await _closeMicrophone();
      capture.discard();
    }
    await _stopPlayer();
  }

  Future<void> startOver() async {
    _conversation += 1;
    _run += 1;
    final capture = _capture;
    _turns = const [];
    _threadId = '';
    _repeatTarget = '';
    _pendingText = null;
    _problem = null;
    _show(CoachPhase.idle);
    if (capture != null) {
      await _closeMicrophone();
      capture.discard();
    }
    await _stopPlayer();
  }

  /// Forgets everything about the learner who was signed in, including their consent.
  Future<void> forgetLearner() {
    _optInDataset = false;
    _topic = CoachTopic.daily;
    return startOver();
  }

  Future<void> _startRecording() async {
    final run = _run += 1;
    _problem = null;
    _show(CoachPhase.starting);
    final previous = _opening;
    final opening = _opening = previous.then((_) => _openMicrophone(run));
    await opening;
  }

  Future<void> _openMicrophone(int run) async {
    if (run != _run) return;
    try {
      await _stopPlayer();
      final allowed = await _recorder.requestPermission();
      if (run != _run) return;
      if (!allowed) return _fail(Tr.errorMicDenied);

      final chunks = await _recorder.start();
      if (run != _run) return await _recorder.stop();

      final capture = _capture = SpeechCapture();
      _recordingLimit = Timer(maxRecording, () => unawaited(_finishRecording()));
      _microphone = chunks.listen(
        (chunk) => _onAudio(capture, chunk),
        // Neither happens when the recording is ended here: the microphone was lost
        onError: (_) => unawaited(_finishRecording(ifSilent: Tr.errorMicFailed)),
        onDone: () => unawaited(_finishRecording(ifSilent: Tr.errorMicFailed)),
      );
      _show(CoachPhase.listening);
    } on Object {
      if (run == _run) _fail(Tr.errorMicFailed);
    }
  }

  void _onAudio(SpeechCapture capture, Uint8List chunk) {
    capture.add(chunk); // also what still arrives while the microphone is being switched off
    if (identical(capture, _capture)) {
      micLevel.value = math.min(1, capture.level * 5);
      if (_phase == CoachPhase.listening && capture.hasSpeech) _show(CoachPhase.hearing);
      if (capture.isFinished) unawaited(_finishRecording());
    }
    wipeAudio(chunk);
  }

  Future<void> _finishRecording({Tr ifSilent = Tr.errorNoSpeech}) async {
    final capture = _capture;
    if (capture == null) return;
    final run = _run;
    final conversation = _conversation;
    _show(CoachPhase.thinking);
    await _closeMicrophone();

    if (run != _run) {
      capture.discard();
      if (conversation == _conversation) _show(CoachPhase.idle);
      return;
    }
    final recording = capture.finish();
    if (recording == null) return _fail(ifSilent);
    await _exchange(recording: recording);
  }

  Future<void> _closeMicrophone() async {
    final microphone = _microphone;
    _capture = null;
    _microphone = null;
    _recordingLimit?.cancel();
    micLevel.value = 0;
    try {
      await _recorder.stop();
    } on Object {
      // It was already off
    }
    unawaited(microphone?.cancel());
  }

  Future<bool> _exchange({VoiceRecording? recording, String text = ''}) async {
    final run = _run;
    final conversation = _conversation;
    _problem = null;
    _show(CoachPhase.thinking);

    final ({CoachTurn turn, String threadId}) answer;
    try {
      answer = await _api.sendCoachTurn(
        recording: recording,
        text: text,
        threadId: _threadId,
        topic: _topic,
        repeatTarget: _repeatTarget,
        uiLang: _settings.uiLang,
        accent: _settings.accent,
        optInDataset: _optInDataset,
      );
    } on ApiException catch (e) {
      if (conversation == _conversation) _fail(e.error.text);
      return false;
    } finally {
      if (recording != null) wipeAudio(recording.wav);
    }
    if (conversation != _conversation) return false;

    final turn = answer.turn;
    _threadId = answer.threadId;
    _repeatTarget = turn.repeatTarget;
    _pendingText = null;
    _addTurn(turn);
    if (run != _run) {
      _show(CoachPhase.idle); // the learner has left: the answer waits for them in silence
      return true;
    }
    unawaited(_play([
      if (turn.feedbackVoice case final voice?) (CoachPhase.playingFeedback, voice),
      if (turn.englishVoice case final voice?) (CoachPhase.playingPartner, voice),
    ]));
    return true;
  }

  void _addTurn(CoachTurn turn) {
    final all = [..._turns, turn];
    final kept = all.sublist(math.max(0, all.length - _maxTurns));
    final silent = kept.length - _turnsWithVoice;
    _turns = List.unmodifiable([
      for (final (index, item) in kept.indexed) index < silent ? item.withoutVoices() : item,
    ]);
  }

  Future<void> _play(List<(CoachPhase, VoiceClip)> voices) async {
    final run = _run += 1;
    for (final (phase, voice) in voices) {
      _show(phase);
      try {
        await _player.play(voice.bytes, mimeType: voice.mimeType);
      } on Object {
        // The text is on the screen and the voice can be started again by hand
      }
      if (run != _run) return;
    }
    _show(CoachPhase.idle);
  }

  Future<void> _stopPlayer() async {
    try {
      await _player.stop();
    } on Object {
      // Nothing was playing
    }
  }

  void _fail(Tr problem) {
    _pendingText = null;
    _problem = problem;
    _show(CoachPhase.idle);
  }

  void _show(CoachPhase phase) {
    _phase = phase;
    notifyListeners();
  }

  @override
  void dispose() {
    _run += 1;
    _conversation += 1;
    _recordingLimit?.cancel();
    unawaited(_microphone?.cancel());
    _capture?.discard();
    unawaited(_recorder.dispose());
    unawaited(_player.dispose());
    micLevel.dispose();
    super.dispose();
  }
}

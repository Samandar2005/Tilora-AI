import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';

import '../../data/app_settings.dart';
import '../../data/services/tilora_api_service.dart';
import '../../data/services/voice_recorder.dart';
import '../../domain/use_cases/clip_upload.dart';
import '../../domain/use_cases/speech_capture.dart';
import '../../l10n/app_strings.dart';
import 'error_text.dart';
import 'speaker.dart';

enum SpeakingPhase {
  idle,

  /// The microphone is being switched on, or the learner is being asked for permission.
  starting,
  listening,

  /// The learner is speaking.
  hearing,
  thinking,

  /// The other person is speaking.
  playing,
}

/// Something the learner answers aloud or in writing: a conversation, a scene, homework.
///
/// The learner's voice exists only in memory: it is overwritten as soon as it was sent or is not
/// needed.
abstract class SpeakingViewModel extends ChangeNotifier {
  SpeakingViewModel({required this._recorder, required this.speaker, required this.settings});

  final VoiceRecorder _recorder;

  @protected
  final Speaker speaker;

  @protected
  final AppSettings settings;

  /// A recording is sent after this time even if the learner is still speaking.
  Duration get longest => const Duration(seconds: 60);

  /// Whether a pause ends the recording. If not, the learner taps when they are done.
  bool get endsAtPause => true;

  /// Sends a recording while it is being spoken, where the server takes it like that.
  @protected
  ClipUpload? newUpload() => null;

  SpeakingPhase _phase = SpeakingPhase.idle;
  String? _pendingText;
  Tr? _problem;

  SpeechCapture? _capture;
  StreamSubscription<Uint8List>? _microphone;
  Timer? _recordingLimit;
  Future<void> _opening = Future<void>.value();
  bool _disposed = false;

  /// Changes when the learner moves on, so that work still under way does not start a voice or the
  /// microphone behind their back.
  int _run = 0;

  /// Changes when the conversation is dropped, so that late answers to it are dropped too.
  int _conversation = 0;

  SpeakingPhase get phase => _phase;

  /// What the learner has just said or typed, while the answer is on its way.
  String? get pendingText => _pendingText;
  Tr? get problem => _problem;
  bool get isPlaying => _phase == SpeakingPhase.playing;
  bool get isRecording => _phase == SpeakingPhase.listening || _phase == SpeakingPhase.hearing;

  /// Whether the learner writes instead of speaking.
  bool get isTyping => _isTyping;
  bool _isTyping = false;
  set isTyping(bool value) {
    _isTyping = value;
    changed();
  }

  /// Whether a new answer can be given now.
  bool get isReady => _phase == SpeakingPhase.idle || isPlaying;

  /// Loudness of the microphone, 0..1.
  final ValueNotifier<double> micLevel = ValueNotifier(0);

  /// Sends an answer and shows what comes back. An [ApiException] is shown to the learner.
  /// [isCurrent] turns false when the conversation was dropped meanwhile.
  @protected
  Future<void> deliver({
    required VoiceRecording? recording,
    required String text,
    required bool Function() isCurrent,
  });

  /// Starts listening, or sends what was said so far.
  Future<void> toggleMicrophone() async {
    if (isReady) {
      await _startRecording();
    } else if (_capture != null) {
      await _finishRecording();
    }
  }

  /// Sends a typed answer. `false` means that it did not arrive.
  Future<bool> sendText(String text) async {
    final answer = text.trim();
    if (answer.isEmpty || !isReady) return false;
    _run += 1;
    _pendingText = answer;
    unawaited(speaker.stop());
    return _exchange(text: answer);
  }

  /// Ends the voice that is playing.
  Future<void> skipVoice() async {
    if (!isPlaying) return;
    _run += 1;
    _show(SpeakingPhase.idle);
    await speaker.stop();
  }

  /// Called when the learner leaves the screen or the app: nothing is recorded or played there.
  /// An answer that is already on its way still arrives.
  Future<void> leave() async {
    if (_phase == SpeakingPhase.idle) return;
    _run += 1;
    if (_phase != SpeakingPhase.thinking) _show(SpeakingPhase.idle);
    await _dropRecording();
    await speaker.stop();
  }

  /// Drops the conversation, together with anything still on its way.
  @protected
  Future<void> abandon() async {
    _conversation += 1;
    _run += 1;
    _pendingText = null;
    _problem = null;
    _show(SpeakingPhase.idle);
    await _dropRecording();
    await speaker.stop();
  }

  /// Reads the other person's line aloud, unless the learner has left meanwhile.
  @protected
  void answerAloud(String text, {String voice = '', bool slow = false}) {
    if (_phase != SpeakingPhase.thinking || _left) {
      _show(SpeakingPhase.idle);
      return;
    }
    unawaited(sayLine(text, voice: voice, slow: slow));
  }

  /// How the other person sounds: in English, if nothing else is said.
  @protected
  Future<void> read(String text, {String voice = '', bool slow = false}) =>
      speaker.say(text, voice: voice, slow: slow);

  /// Reads a line aloud, once more or for the first time.
  Future<void> sayLine(String text, {String voice = '', bool slow = false}) async {
    final run = _run += 1;
    _show(SpeakingPhase.playing);
    await read(text, voice: voice, slow: slow);
    if (run == _run) _show(SpeakingPhase.idle);
  }

  @protected
  void showPending(String? text) {
    _pendingText = text;
    notifyListeners();
  }

  /// Tells listeners about a change, unless nobody is there any more.
  @protected
  void changed() {
    if (!_disposed) notifyListeners();
  }

  /// Whether the learner has moved on since the answer that is being delivered was given.
  bool get _left => _deliveringRun != _run;
  int _deliveringRun = 0;

  Future<void> _startRecording() async {
    final run = _run += 1;
    _problem = null;
    _show(SpeakingPhase.starting);
    final opening = _opening = _opening.then((_) => _openMicrophone(run));
    await opening;
  }

  Future<void> _openMicrophone(int run) async {
    if (run != _run) return;
    try {
      await speaker.stop();
      final allowed = await _recorder.requestPermission();
      if (run != _run) return;
      if (!allowed) return _fail(Tr.errorMicDenied);

      final chunks = await _recorder.start();
      if (run != _run) return await _recorder.stop();

      final capture = _capture = SpeechCapture(
        endSilence: SpeechCapture.pauseFor(settings.level),
        upload: newUpload(),
      );
      _recordingLimit = Timer(longest, () => unawaited(_finishRecording()));
      _microphone = chunks.listen(
        (chunk) => _onAudio(capture, chunk),
        // Neither happens when the recording is ended here: the microphone was lost
        onError: (_) => unawaited(_finishRecording(ifSilent: Tr.errorMicFailed)),
        onDone: () => unawaited(_finishRecording(ifSilent: Tr.errorMicFailed)),
      );
      _show(SpeakingPhase.listening);
    } on Object {
      if (run == _run) _fail(Tr.errorMicFailed);
    }
  }

  void _onAudio(SpeechCapture capture, Uint8List chunk) {
    capture.add(chunk); // also what still arrives while the microphone is being switched off
    if (identical(capture, _capture)) {
      micLevel.value = math.min(1, capture.level * 5);
      if (_phase == SpeakingPhase.listening && capture.hasSpeech) _show(SpeakingPhase.hearing);
      if (endsAtPause && capture.isFinished) unawaited(_finishRecording());
    }
    wipeAudio(chunk);
  }

  Future<void> _finishRecording({Tr ifSilent = Tr.errorNoSpeech}) async {
    final capture = _capture;
    if (capture == null) return;
    final run = _run;
    final conversation = _conversation;
    _show(SpeakingPhase.thinking);
    await _closeMicrophone();

    if (run != _run) {
      capture.discard();
      if (conversation == _conversation) _show(SpeakingPhase.idle);
      return;
    }
    final recording = capture.finish();
    if (recording == null) return _fail(ifSilent);
    await _exchange(recording: recording);
  }

  Future<void> _dropRecording() async {
    final capture = _capture;
    if (capture == null) return;
    await _closeMicrophone();
    capture.discard();
  }

  Future<void> _closeMicrophone() async {
    final microphone = _microphone;
    _capture = null;
    _microphone = null;
    _recordingLimit?.cancel();
    if (!_disposed) micLevel.value = 0;
    try {
      await _recorder.stop();
    } on Object {
      // It was already off
    }
    unawaited(microphone?.cancel());
  }

  Future<bool> _exchange({VoiceRecording? recording, String text = ''}) async {
    try {
      return await _waitFor(
        (isCurrent) => deliver(recording: recording, text: text, isCurrent: isCurrent),
      );
    } finally {
      if (recording != null) wipeAudio(recording.wav);
    }
  }

  /// Lets the other person speak first: [begin] gets their line and shows it.
  @protected
  Future<bool> letThemBegin(Future<void> Function(bool Function() isCurrent) begin) async {
    if (!isReady) return false;
    _run += 1;
    unawaited(speaker.stop());
    return _waitFor(begin);
  }

  /// Waits for the other person's line. `false` means that it did not come.
  Future<bool> _waitFor(Future<void> Function(bool Function() isCurrent) work) async {
    final conversation = _conversation;
    bool isCurrent() => !_disposed && conversation == _conversation;
    _deliveringRun = _run;
    _problem = null;
    _show(SpeakingPhase.thinking);
    try {
      await work(isCurrent);
    } on ApiException catch (e) {
      if (isCurrent()) _fail(e.error.text);
      return false;
    }
    if (!isCurrent()) return false;
    if (_phase == SpeakingPhase.thinking) _show(SpeakingPhase.idle);
    return true;
  }

  void _fail(Tr problem) {
    _pendingText = null;
    _problem = problem;
    _show(SpeakingPhase.idle);
  }

  void _show(SpeakingPhase phase) {
    if (_disposed) return;
    _phase = phase;
    if (phase != SpeakingPhase.thinking) _pendingText = null;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _run += 1;
    _conversation += 1;
    unawaited(_dropRecording());
    if (_phase == SpeakingPhase.playing) unawaited(speaker.stop());
    micLevel.dispose();
    super.dispose();
  }
}

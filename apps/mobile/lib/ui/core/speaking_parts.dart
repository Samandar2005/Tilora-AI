import 'package:flutter/material.dart';

import '../../l10n/app_strings.dart';
import 'abr.dart';
import 'abr_icon.dart';
import 'silk.dart';
import 'speaking_view_model.dart';
import 'submit_form.dart';

extension on SpeakingPhase {
  SilkMode get silk => switch (this) {
    SpeakingPhase.idle || SpeakingPhase.starting => SilkMode.idle,
    SpeakingPhase.listening || SpeakingPhase.hearing => SilkMode.live,
    SpeakingPhase.thinking => SilkMode.busy,
    SpeakingPhase.playing => SilkMode.play,
  };
}

/// The microphone: a pearl that lies in the hollow of the silk and rides on the voice.
class MicStage extends StatelessWidget {
  const MicStage({super.key, required this.viewModel, required this.strings, this.height = 124});

  final SpeakingViewModel viewModel;
  final AppStrings strings;
  final double height;

  static const Color _lapis = Color(0xFF1E32B4);

  @override
  Widget build(BuildContext context) {
    final phase = viewModel.phase;
    final isRecording = viewModel.isRecording;
    final isWaiting = phase == SpeakingPhase.starting || phase == SpeakingPhase.thinking;
    return ClipRRect(
      borderRadius: BorderRadius.circular(26),
      child: SizedBox(
        height: height,
        child: Stack(
          fit: StackFit.expand,
          children: [
            Silk(SilkPose.stage, mode: phase.silk, level: viewModel.micLevel),
            Center(
              child: ValueListenableBuilder(
                valueListenable: viewModel.micLevel,
                builder: (context, level, pearl) =>
                    Transform.scale(scale: 1 + level * 0.09, child: pearl),
                child: Tooltip(
                  message: strings(isRecording ? Tr.micFinish : Tr.micStart),
                  child: Semantics(
                    button: true,
                    enabled: !isWaiting,
                    child: GestureDetector(
                      onTap: isWaiting ? null : viewModel.toggleMicrophone,
                      child: Container(
                        width: 76,
                        height: 76,
                        decoration: const BoxDecoration(
                          shape: BoxShape.circle,
                          // Some graphics chips leave holes where two colours of the pearl meet:
                          // they show this and not the dark silk
                          color: Color(0xFFE6EAFC),
                          boxShadow: [
                            BoxShadow(
                              color: Color(0x8C060C3C),
                              blurRadius: 18,
                              offset: Offset(0, 10),
                            ),
                          ],
                        ),
                        child: DecoratedBox(
                          decoration: const BoxDecoration(
                            shape: BoxShape.circle,
                            gradient: RadialGradient(
                              center: Alignment(-0.32, -0.48),
                              radius: 0.95,
                              colors: [
                                Color(0xFFFFFFFF),
                                Color(0xFFFFFFFF),
                                Color(0xFFF1F3FF),
                                Color(0xFFC9D0F4),
                                Color(0xFFA7B1E6),
                              ],
                              stops: [0, 0.22, 0.46, 0.78, 1],
                            ),
                          ),
                          child: Center(
                            child: isWaiting
                                ? const SizedBox.square(
                                    dimension: 26,
                                    child: CircularProgressIndicator(strokeWidth: 3, color: _lapis),
                                  )
                                : AbrIcon(
                                    isRecording ? AbrIcons.send : AbrIcons.mic,
                                    size: 32,
                                    color: _lapis,
                                  ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The one place to answer from: the microphone, or a text field for noisy places.
class SpeakingDock extends StatefulWidget {
  const SpeakingDock({
    super.key,
    required this.viewModel,
    required this.strings,
    this.invitation = Tr.micIdle,
    this.hint = Tr.typeHint,
    this.isEnglish = true,
  });

  final SpeakingViewModel viewModel;
  final AppStrings strings;

  /// What is said under the microphone while nothing happens.
  final Tr invitation;

  /// What to write.
  final Tr hint;

  /// The reading type is for English only.
  final bool isEnglish;

  @override
  State<SpeakingDock> createState() => _SpeakingDockState();
}

class _SpeakingDockState extends State<SpeakingDock> {
  final TextEditingController _text = TextEditingController();

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _sendText() async {
    final text = _text.text;
    if (text.trim().isEmpty || !widget.viewModel.isReady) return;
    _text.clear();
    final delivered = await widget.viewModel.sendText(text);
    // Give the text back instead of making the learner type it again
    if (!delivered && mounted && _text.text.isEmpty) _text.text = text;
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.strings;
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 4, 16, MediaQuery.paddingOf(context).bottom + 6),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (widget.viewModel.problem case final problem?)
            Padding(padding: const EdgeInsets.only(bottom: 10), child: ProblemNote(s(problem))),
          if (widget.viewModel.isTyping) _composer(s) else _voice(s),
        ],
      ),
    );
  }

  Widget _composer(AppStrings s) {
    final vm = widget.viewModel;
    return Row(
      children: [
        IconButton(
          onPressed: () => vm.isTyping = false,
          tooltip: s(Tr.speakInstead),
          icon: const AbrIcon(AbrIcons.mic, size: 24),
        ),
        Expanded(
          child: TextField(
            controller: _text,
            autofocus: true,
            maxLength: 1000,
            minLines: 1,
            maxLines: 4,
            style: widget.isEnglish ? AbrText.english(18) : const TextStyle(fontSize: 16.5),
            textInputAction: TextInputAction.send,
            onSubmitted: (_) => _sendText(),
            decoration: InputDecoration(counterText: '', hintText: s(widget.hint)),
          ),
        ),
        IconButton(
          onPressed: vm.isReady ? _sendText : null,
          tooltip: s(Tr.send),
          icon: vm.phase == SpeakingPhase.thinking
              ? const SizedBox.square(
                  dimension: 22,
                  child: CircularProgressIndicator(strokeWidth: 2.5),
                )
              : const AbrIcon(AbrIcons.send, size: 24),
        ),
      ],
    );
  }

  Widget _voice(AppStrings s) {
    final vm = widget.viewModel;
    final abr = Abr.of(context);
    return Column(
      children: [
        MicStage(viewModel: vm, strings: s),
        Row(
          children: [
            IconButton(
              onPressed: vm.isReady ? () => vm.isTyping = true : null,
              tooltip: s(Tr.typeInstead),
              color: abr.muted,
              icon: const AbrIcon(AbrIcons.keyboard, size: 22),
            ),
            Expanded(
              child: SpeakingStatus(viewModel: vm, strings: s, invitation: widget.invitation),
            ),
            // As wide as the keyboard button, so the text stays under the microphone
            if (vm.isPlaying)
              IconButton(
                onPressed: vm.skipVoice,
                tooltip: s(Tr.skip),
                color: abr.muted,
                icon: const AbrIcon(AbrIcons.skip, size: 22),
              )
            else
              const SizedBox(width: 48),
          ],
        ),
      ],
    );
  }
}

/// What is going on, in words.
class SpeakingStatus extends StatelessWidget {
  const SpeakingStatus({
    super.key,
    required this.viewModel,
    required this.strings,
    this.invitation = Tr.micIdle,
  });

  final SpeakingViewModel viewModel;
  final AppStrings strings;
  final Tr invitation;

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Text(
      strings(switch (viewModel.phase) {
        SpeakingPhase.idle => invitation,
        SpeakingPhase.starting => Tr.micStarting,
        SpeakingPhase.listening => Tr.micListening,
        SpeakingPhase.hearing => viewModel.endsAtPause ? Tr.micHearing : Tr.homeworkTapStop,
        SpeakingPhase.thinking => Tr.thinking,
        SpeakingPhase.playing => Tr.playingPartner,
      }),
      textAlign: TextAlign.center,
      style: const TextStyle(fontSize: 14.5, height: 1.3, fontWeight: FontWeight.w500),
    ),
  );
}

/// What the other person says. The latest line is large and arrives word by word.
class PartnerLine extends StatelessWidget {
  const PartnerLine(
    this.text, {
    super.key,
    required this.isLatest,
    this.listen,
    this.isEnglish = true,
  });

  final String text;
  final bool isLatest;

  /// Reads the line aloud again.
  final Widget? listen;

  /// The reading type is for English only.
  final bool isEnglish;

  TextStyle get _style => switch ((isEnglish, isLatest)) {
    (true, true) => AbrText.english(21),
    (true, false) => AbrText.english(18),
    (false, true) => const TextStyle(fontSize: 18.5, height: 1.5),
    (false, false) => const TextStyle(fontSize: 16.5, height: 1.5),
  };

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(right: 12, top: 6, bottom: 6),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Padding(
            padding: const EdgeInsets.only(top: 6),
            child: isLatest
                ? ArrivingText(text, style: _style)
                : Text(text, style: _style.copyWith(color: Abr.of(context).muted)),
          ),
        ),
        ?listen,
      ],
    ),
  );
}

/// What the learner says.
class LearnerBubble extends StatelessWidget {
  const LearnerBubble({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    return Align(
      alignment: Alignment.centerRight,
      child: Container(
        margin: const EdgeInsets.only(left: 36, top: 8, bottom: 8),
        padding: const EdgeInsets.fromLTRB(16, 11, 14, 9),
        decoration: BoxDecoration(
          color: abr.surface,
          boxShadow: abr.lift,
          borderRadius: const BorderRadius.only(
            topLeft: Radius.circular(18),
            topRight: Radius.circular(18),
            bottomLeft: Radius.circular(18),
            bottomRight: Radius.circular(5),
          ),
        ),
        child: child,
      ),
    );
  }
}

/// A line that arrives word by word, the way it is spoken.
class ArrivingText extends StatefulWidget {
  const ArrivingText(this.text, {super.key, required this.style});

  final String text;
  final TextStyle style;

  @override
  State<ArrivingText> createState() => _ArrivingTextState();
}

class _ArrivingTextState extends State<ArrivingText> with SingleTickerProviderStateMixin {
  static const int _betweenWordsMs = 34;
  static const int _wordMs = 320;

  late final List<String> _words = RegExp(r'\S+\s*')
      .allMatches(widget.text)
      .map((match) => match.group(0)!)
      .toList();
  late final AnimationController _arrival = AnimationController(
    vsync: this,
    duration: Duration(milliseconds: _words.length * _betweenWordsMs + _wordMs),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _arrival.value = 1;
    } else if (_arrival.value == 0) {
      _arrival.forward();
    }
  }

  @override
  void dispose() {
    _arrival.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final style = widget.style.copyWith(color: widget.style.color ?? Abr.of(context).ink);
    return Semantics(
      label: widget.text,
      excludeSemantics: true,
      child: AnimatedBuilder(
        animation: _arrival,
        builder: (context, _) {
          if (_arrival.isCompleted) return Text(widget.text, style: style);
          final elapsed = _arrival.value * _arrival.duration!.inMilliseconds;
          return Text.rich(
            TextSpan(
              children: [
                for (final (index, word) in _words.indexed)
                  TextSpan(
                    text: word,
                    style: style.copyWith(
                      color: style.color!.withValues(
                        alpha: ((elapsed - index * _betweenWordsMs) / _wordMs).clamp(0, 1),
                      ),
                    ),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }
}

import 'package:flutter/material.dart';

import '../../../../domain/models/coach_turn.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/submit_form.dart';
import '../../../core/tilora_theme.dart';
import '../../home/view_models/app_view_model.dart';
import '../view_models/coach_view_model.dart';
import 'live_coach_view.dart';

/// The dialogue with the partner, and right under the partner's last line the microphone.
class ConversationView extends StatelessWidget {
  const ConversationView({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  Widget build(BuildContext context) {
    final coach = viewModel.coach;
    return ListenableBuilder(
      listenable: coach,
      builder: (context, _) {
        final s = AppStrings(viewModel.uiLang);
        final isEmpty = coach.turns.isEmpty && coach.pendingText == null;
        return Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 8, 6),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      s(coach.topic.text),
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: TiloraTheme.deepIndigo,
                      ),
                    ),
                  ),
                  AccentPicker(viewModel: viewModel),
                  IconButton(
                    onPressed: !isEmpty && coach.isReady ? coach.startOver : null,
                    tooltip: s(Tr.newConversation),
                    icon: const Icon(Icons.add_comment_outlined),
                  ),
                ],
              ),
            ),
            Expanded(
              child: isEmpty ? _TopicPicker(coach: coach, s: s) : _Dialogue(coach: coach, s: s),
            ),
            _Dock(coach: coach, s: s),
          ],
        );
      },
    );
  }
}

extension on CoachTopic {
  Tr get text => switch (this) {
        CoachTopic.daily => Tr.topicDaily,
        CoachTopic.introduction => Tr.topicIntroduction,
        CoachTopic.work => Tr.topicWork,
        CoachTopic.travel => Tr.topicTravel,
        CoachTopic.dispatch => Tr.topicDispatch,
        CoachTopic.exam => Tr.topicExam,
      };
}

class _TopicPicker extends StatelessWidget {
  const _TopicPicker({required this.coach, required this.s});

  final CoachViewModel coach;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Column(
          children: [
            Text(
              s(Tr.topicTitle),
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 22,
                fontWeight: FontWeight.w800,
                color: TiloraTheme.deepIndigo,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              s(Tr.topicHint),
              textAlign: TextAlign.center,
              style: const TextStyle(color: TiloraTheme.mutedText),
            ),
            const SizedBox(height: 16),
            Wrap(
              spacing: 8,
              runSpacing: 4,
              alignment: WrapAlignment.center,
              children: [
                for (final topic in CoachTopic.values)
                  ChoiceChip(
                    label: Text(s(topic.text)),
                    selected: coach.topic == topic,
                    onSelected: (_) => coach.topic = topic,
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _Dialogue extends StatelessWidget {
  const _Dialogue({required this.coach, required this.s});

  final CoachViewModel coach;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final turns = coach.turns;
    // Built from the bottom up, so the partner's last line stays next to the microphone
    return ListView(
      reverse: true,
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
      children: [
        if (coach.repeatTarget.isNotEmpty) _RepeatStrip(coach: coach, s: s),
        if (coach.pendingText case final text?)
          _Bubble(fromLearner: true, child: Text(text, style: _Bubble.lineStyle)),
        for (var i = turns.length - 1; i >= 0; i -= 1)
          _TurnView(
            key: ValueKey(i),
            turn: turns[i],
            isLast: i == turns.length - 1,
            coach: coach,
            s: s,
          ),
      ],
    );
  }
}

class _TurnView extends StatefulWidget {
  const _TurnView({
    super.key,
    required this.turn,
    required this.isLast,
    required this.coach,
    required this.s,
  });

  final CoachTurn turn;
  final bool isLast;
  final CoachViewModel coach;
  final AppStrings s;

  @override
  State<_TurnView> createState() => _TurnViewState();
}

class _TurnViewState extends State<_TurnView> {
  /// What the learner chose; until then only the latest feedback is open.
  bool? _open;

  @override
  Widget build(BuildContext context) {
    final (:turn, :s, :coach) = (turn: widget.turn, s: widget.s, coach: widget.coach);
    final open = _open ?? widget.isLast;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Bubble(
          fromLearner: true,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(turn.learnerText, style: _Bubble.lineStyle),
              Wrap(
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 8,
                children: [
                  if (turn.clearPercent case final pct?)
                    Text(
                      s(Tr.clearPercent, {'pct': pct}),
                      style: const TextStyle(fontSize: 13, color: TiloraTheme.mutedText),
                    ),
                  TextButton.icon(
                    onPressed: () => setState(() => _open = !open),
                    icon: Icon(open ? Icons.expand_less : Icons.expand_more, size: 18),
                    label: Text(s(Tr.feedback)),
                  ),
                ],
              ),
            ],
          ),
        ),
        if (open) _Feedback(turn: turn, coach: coach, s: s),
        if (turn.partnerReply.isNotEmpty)
          _Bubble(
            fromLearner: false,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(child: Text(turn.partnerReply, style: _Bubble.lineStyle)),
                if (turn.englishVoice != null)
                  _ListenButton(coach: coach, turn: turn, label: s(Tr.listenPartner)),
              ],
            ),
          ),
      ],
    );
  }
}

/// What the coach says about one answer, most useful first.
class _Feedback extends StatelessWidget {
  const _Feedback({required this.turn, required this.coach, required this.s});

  final CoachTurn turn;
  final CoachViewModel coach;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    const heading = TextStyle(
      fontSize: 13,
      fontWeight: FontWeight.w700,
      color: TiloraTheme.mutedText,
    );
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (turn.feedback.isNotEmpty) Text(turn.feedback),
            if (turn.feedbackVoice != null)
              TextButton.icon(
                onPressed: coach.isReady ? () => coach.replay(turn, feedback: true) : null,
                icon: const Icon(Icons.volume_up_outlined, size: 20),
                label: Text(s(Tr.listenFeedback)),
              ),
            if (!turn.typed && turn.clearPercent == null)
              Text(s(Tr.notRated), style: const TextStyle(color: TiloraTheme.mutedText)),
            if (turn.fixes.isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(s(Tr.fixesTitle), style: heading),
              for (final fix in turn.fixes)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(
                          text: fix.word,
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                        if (fix.wrongPart.isNotEmpty)
                          TextSpan(
                            text: ' (${fix.wrongPart})',
                            style: const TextStyle(color: TiloraTheme.danger),
                          ),
                        TextSpan(text: ': ${fix.howToFix}'),
                      ],
                    ),
                  ),
                ),
            ],
            if (turn.betterVariant.isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(s(Tr.betterTitle), style: heading),
              const SizedBox(height: 4),
              Text(
                turn.betterVariant,
                style: const TextStyle(
                  fontWeight: FontWeight.w700,
                  color: TiloraTheme.emeraldTeal,
                ),
              ),
              if (turn.betterReason.isNotEmpty) Text(turn.betterReason),
            ],
          ],
        ),
      ),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble({required this.fromLearner, required this.child});

  static const TextStyle lineStyle = TextStyle(fontSize: 17, height: 1.35);

  final bool fromLearner;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: EdgeInsets.fromLTRB(fromLearner ? 40 : 0, 8, fromLearner ? 0 : 40, 8),
      padding: const EdgeInsets.fromLTRB(14, 10, 10, 10),
      decoration: BoxDecoration(
        color: fromLearner ? const Color(0xFFE1EFF0) : TiloraTheme.pureWhite,
        borderRadius: BorderRadius.circular(16),
        border: fromLearner ? null : Border.all(color: const Color(0xFFDCE4EE)),
      ),
      child: child,
    );
  }
}

/// Plays the English voice of a turn again.
class _ListenButton extends StatelessWidget {
  const _ListenButton({required this.coach, required this.turn, required this.label});

  final CoachViewModel coach;
  final CoachTurn turn;
  final String label;

  @override
  Widget build(BuildContext context) => IconButton(
        onPressed: coach.isReady ? () => coach.replay(turn, feedback: false) : null,
        tooltip: label,
        icon: const Icon(Icons.volume_up_outlined),
      );
}

/// The one place to answer from: the microphone, or a text field for noisy places.
class _Dock extends StatefulWidget {
  const _Dock({required this.coach, required this.s});

  final CoachViewModel coach;
  final AppStrings s;

  @override
  State<_Dock> createState() => _DockState();
}

class _DockState extends State<_Dock> {
  final TextEditingController _text = TextEditingController();
  bool _typing = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _sendText() async {
    final text = _text.text;
    if (text.trim().isEmpty || !widget.coach.isReady) return;
    _text.clear();
    final delivered = await widget.coach.sendText(text);
    // Give the text back instead of making the learner type it again
    if (!delivered && mounted && _text.text.isEmpty) _text.text = text;
  }

  @override
  Widget build(BuildContext context) {
    final (:coach, :s) = (coach: widget.coach, s: widget.s);
    return Material(
      color: TiloraTheme.pureWhite,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (coach.problem case final problem?)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: ProblemText(s(problem), textAlign: TextAlign.center),
                ),
              if (_typing) _composer(coach, s) else _voice(coach, s),
            ],
          ),
        ),
      ),
    );
  }

  Widget _composer(CoachViewModel coach, AppStrings s) => Row(
        children: [
          IconButton(
            onPressed: () => setState(() => _typing = false),
            tooltip: s(Tr.speakInstead),
            icon: const Icon(Icons.mic_none),
          ),
          Expanded(
            child: TextField(
              controller: _text,
              autofocus: true,
              maxLength: 1000,
              textInputAction: TextInputAction.send,
              onSubmitted: (_) => _sendText(),
              decoration: InputDecoration(
                border: const OutlineInputBorder(),
                isDense: true,
                counterText: '',
                hintText: s(Tr.typeHint),
              ),
            ),
          ),
          IconButton(
            onPressed: coach.isReady ? _sendText : null,
            tooltip: s(Tr.send),
            icon: coach.phase == CoachPhase.thinking
                ? const SizedBox.square(
                    dimension: 22,
                    child: CircularProgressIndicator(strokeWidth: 2.5),
                  )
                : const Icon(Icons.send),
          ),
        ],
      );

  Widget _voice(CoachViewModel coach, AppStrings s) => Column(
        children: [
          _MicrophoneButton(coach: coach, s: s),
          Row(
            children: [
              IconButton(
                onPressed: coach.isReady ? () => setState(() => _typing = true) : null,
                tooltip: s(Tr.typeInstead),
                icon: const Icon(Icons.keyboard_outlined),
              ),
              Expanded(
                child: Text(
                  s(switch (coach.phase) {
                    CoachPhase.idle => Tr.micIdle,
                    CoachPhase.starting => Tr.micStarting,
                    CoachPhase.listening => Tr.micListening,
                    CoachPhase.hearing => Tr.micHearing,
                    CoachPhase.thinking => Tr.thinking,
                    CoachPhase.playingFeedback => Tr.playingFeedback,
                    CoachPhase.playingPartner => Tr.playingPartner,
                  }),
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: TiloraTheme.mutedText),
                ),
              ),
              // As wide as the keyboard button, so the text stays under the microphone
              if (coach.isPlaying)
                IconButton(
                  onPressed: coach.skipVoice,
                  tooltip: s(Tr.skip),
                  icon: const Icon(Icons.skip_next_outlined),
                )
              else
                const SizedBox(width: 48),
            ],
          ),
        ],
      );
}

class _MicrophoneButton extends StatelessWidget {
  const _MicrophoneButton({required this.coach, required this.s});

  static const double _size = 84;
  static const double _ring = 14;

  final CoachViewModel coach;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final recording =
        coach.phase == CoachPhase.listening || coach.phase == CoachPhase.hearing;
    final waiting = coach.phase == CoachPhase.starting || coach.phase == CoachPhase.thinking;
    return SizedBox.square(
      dimension: _size + 2 * _ring,
      child: ValueListenableBuilder(
        valueListenable: coach.micLevel,
        builder: (context, level, button) => DecoratedBox(
          // The ring grows with the voice, so the learner sees that they are heard
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            border: Border.all(
              width: _ring,
              color: TiloraTheme.emeraldTeal.withValues(alpha: recording ? 0.12 + level * 0.5 : 0),
            ),
          ),
          child: button,
        ),
        child: Center(
          child: IconButton.filled(
            onPressed: waiting ? null : coach.toggleMicrophone,
            tooltip: s(recording ? Tr.micFinish : Tr.micStart),
            iconSize: 40,
            style: IconButton.styleFrom(
              fixedSize: const Size.square(_size),
              backgroundColor: recording ? TiloraTheme.emeraldTeal : TiloraTheme.deepIndigo,
            ),
            icon: waiting
                ? const SizedBox.square(dimension: 32, child: CircularProgressIndicator())
                : Icon(recording ? Icons.stop : Icons.mic),
          ),
        ),
      ),
    );
  }
}

/// The phrase to say again before the conversation goes on.
class _RepeatStrip extends StatelessWidget {
  const _RepeatStrip({required this.coach, required this.s});

  final CoachViewModel coach;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final turn = coach.turns.lastOrNull;
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.fromLTRB(14, 8, 4, 8),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF4E0),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  s(Tr.repeatTitle),
                  style: const TextStyle(fontSize: 13, color: Color(0xFF7A4C00)),
                ),
                Text(coach.repeatTarget, style: _Bubble.lineStyle),
              ],
            ),
          ),
          if (turn != null && turn.englishVoice != null)
            _ListenButton(coach: coach, turn: turn, label: s(Tr.listenSample)),
          IconButton(
            onPressed: coach.skipRepeat,
            tooltip: s(Tr.skip),
            icon: const Icon(Icons.close),
          ),
        ],
      ),
    );
  }
}

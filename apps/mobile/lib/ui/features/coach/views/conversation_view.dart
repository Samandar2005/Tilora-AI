import 'package:flutter/material.dart';

import '../../../../domain/models/coach_turn.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/abr_icon.dart';
import '../../../core/pieces.dart';
import '../../../core/speaking_parts.dart';
import '../../home/view_models/app_view_model.dart';
import '../view_models/coach_view_model.dart';
import 'feedback_parts.dart';
import 'talk_summary_page.dart';

/// The dialogue with the partner, and right under the partner's last line the microphone.
class ConversationView extends StatelessWidget {
  const ConversationView({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  Widget build(BuildContext context) {
    final coach = viewModel.coach;
    final muted = Abr.of(context).muted;
    return SafeArea(
      bottom: false,
      child: ListenableBuilder(
        listenable: coach,
        builder: (context, _) {
          final s = AppStrings(viewModel.uiLang);
          final isEmpty = coach.turns.isEmpty && coach.pendingText == null;
          return Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(18, 8, 8, 4),
                child: Row(
                  children: [
                    Expanded(
                      child: Semantics(
                        header: true,
                        child: Text(s(coach.topic.text), style: AbrText.title),
                      ),
                    ),
                    if (coach.turns.length > 1)
                      TextButton(
                        onPressed: coach.isReady
                            ? () => openPage<void>(
                                context,
                                TalkSummaryPage(viewModel: viewModel, threadId: coach.threadId),
                              )
                            : null,
                        child: Text(s(Tr.talkFinish)),
                      ),
                    if (!isEmpty)
                      IconButton(
                        onPressed: coach.isReady ? coach.startOver : null,
                        tooltip: s(Tr.newConversation),
                        color: muted,
                        icon: const AbrIcon(AbrIcons.plus, size: 22),
                      ),
                  ],
                ),
              ),
              Expanded(
                child: isEmpty
                    ? _TopicPicker(coach: coach, s: s)
                    : _Dialogue(viewModel: viewModel, s: s),
              ),
              SpeakingDock(viewModel: coach, strings: s),
            ],
          );
        },
      ),
    );
  }
}

extension CoachTopicText on CoachTopic {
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
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
      children: [
        Text(s(Tr.topicTitle), style: AbrText.page.copyWith(fontSize: 26)),
        const SizedBox(height: 14),
        for (var i = 0; i < CoachTopic.values.length; i += 2)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Expanded(child: _topic(context, CoachTopic.values[i])),
                  const SizedBox(width: 10),
                  Expanded(child: _topic(context, CoachTopic.values[i + 1])),
                ],
              ),
            ),
          ),
      ],
    );
  }

  Widget _topic(BuildContext context, CoachTopic topic) {
    final abr = Abr.of(context);
    final isChosen = coach.topic == topic;
    const shape = BorderRadius.all(Radius.circular(20));
    return Semantics(
      button: true,
      selected: isChosen,
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: shape,
          boxShadow: abr.lift,
          color: abr.surface,
          gradient: isChosen ? abr.window : null,
        ),
        child: Material(
          type: MaterialType.transparency,
          child: InkWell(
            borderRadius: shape,
            onTap: () => coach.topic = topic,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 6, 10, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Align(
                    alignment: Alignment.centerRight,
                    child: AnimatedScale(
                      scale: isChosen ? 1.12 : 1,
                      duration: motion(context, 260),
                      curve: Curves.easeOutBack,
                      child: SizedBox(height: 88, width: 112, child: Thing(topic.thing)),
                    ),
                  ),
                  const Spacer(),
                  const SizedBox(height: 4),
                  Text(
                    s(topic.text),
                    style: TextStyle(
                      height: 1.2,
                      fontWeight: FontWeight.w700,
                      color: isChosen ? Colors.white : null,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Dialogue extends StatelessWidget {
  const _Dialogue({required this.viewModel, required this.s});

  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final coach = viewModel.coach;
    final turns = coach.turns;
    final ideas = coach.isReady && coach.repeatTarget.isEmpty ? turns.lastOrNull?.ideas : null;
    // Built from the bottom up, so the partner's last line stays next to the microphone
    return ListView(
      reverse: true,
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
      children: [
        if (coach.repeatTarget.isNotEmpty)
          _RepeatStrip(viewModel: viewModel, s: s)
        else if (ideas != null && ideas.isNotEmpty)
          _Ideas(ideas: ideas, coach: coach, s: s),
        if (coach.pendingText case final text?)
          LearnerBubble(child: Text(text, style: AbrText.english(18.5))),
        for (var i = turns.length - 1; i >= 0; i -= 1)
          _TurnView(
            key: ValueKey(turns[i].id),
            turn: turns[i],
            isLast: i == turns.length - 1,
            viewModel: viewModel,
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
    required this.viewModel,
    required this.s,
  });

  final CoachTurn turn;
  final bool isLast;
  final AppViewModel viewModel;
  final AppStrings s;

  @override
  State<_TurnView> createState() => _TurnViewState();
}

class _TurnViewState extends State<_TurnView> {
  bool _isOpen = false;

  @override
  Widget build(BuildContext context) {
    final (:turn, :s, :viewModel) = (turn: widget.turn, s: widget.s, viewModel: widget.viewModel);
    final abr = Abr.of(context);
    final review = turn.review;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (turn.learnerText.isNotEmpty)
          LearnerBubble(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(turn.learnerText, style: AbrText.english(18.5)),
                // The one thing to take from this answer is there without opening anything
                if (review?.mistakes.firstOrNull case final mistake?)
                  Padding(padding: const EdgeInsets.only(top: 8), child: CorrectionLine(mistake)),
                if (turn.isReviewing)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const SizedBox.square(
                          dimension: 13,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        ),
                        const SizedBox(width: 8),
                        Flexible(
                          child: Text(
                            s(Tr.analysing),
                            style: AbrText.small.copyWith(color: abr.muted),
                          ),
                        ),
                      ],
                    ),
                  )
                else if (review != null)
                  Wrap(
                    crossAxisAlignment: WrapCrossAlignment.center,
                    spacing: 10,
                    children: [
                      if (review.clearPercent case final percent?)
                        Text(
                          s(Tr.clearPercent, {'pct': percent}),
                          style: AbrText.small.copyWith(color: abr.muted),
                        ),
                      TextButton.icon(
                        onPressed: () => setState(() => _isOpen = !_isOpen),
                        style: TextButton.styleFrom(
                          padding: const EdgeInsets.symmetric(horizontal: 6),
                          textStyle: const TextStyle(
                            fontFamily: AbrText.interface,
                            fontSize: 14,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        iconAlignment: IconAlignment.end,
                        icon: AnimatedRotation(
                          turns: _isOpen ? 0.5 : 0,
                          duration: motion(context, 200),
                          child: AbrIcon(AbrIcons.down, size: 18, color: abr.brandText),
                        ),
                        label: Text(s(Tr.feedback)),
                      ),
                    ],
                  ),
              ],
            ),
          ),
        if (_isOpen && review != null)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: FeedbackCard(review: review, isTyped: turn.typed, viewModel: viewModel, s: s),
          ),
        if (turn.partnerReply.isNotEmpty)
          PartnerLine(
            turn.partnerReply,
            isLatest: widget.isLast,
            listen: ListenButton(turn.partnerReply, speaker: viewModel.speaker, strings: s),
          ),
      ],
    );
  }
}

/// Ways to answer, for those who are stuck. One tap sends one.
class _Ideas extends StatelessWidget {
  const _Ideas({required this.ideas, required this.coach, required this.s});

  final List<String> ideas;
  final CoachViewModel coach;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 6, bottom: 6),
          child: Text(s(Tr.ideasTitle), style: AbrText.small.copyWith(color: abr.muted)),
        ),
        for (final idea in ideas.take(3))
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Material(
              color: abr.brandSoft,
              borderRadius: BorderRadius.circular(14),
              child: InkWell(
                borderRadius: BorderRadius.circular(14),
                onTap: () => coach.sendText(idea),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(14, 9, 14, 9),
                  child: Text(idea, style: AbrText.english(16.5)),
                ),
              ),
            ),
          ),
      ],
    );
  }
}

/// The phrase to say again before the conversation goes on.
class _RepeatStrip extends StatelessWidget {
  const _RepeatStrip({required this.viewModel, required this.s});

  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final coach = viewModel.coach;
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.fromLTRB(14, 8, 4, 8),
      decoration: BoxDecoration(color: abr.midSoft, borderRadius: BorderRadius.circular(14)),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(s(Tr.repeatTitle), style: TextStyle(fontSize: 13, color: abr.mid)),
                Text(coach.repeatTarget, style: AbrText.english(19)),
              ],
            ),
          ),
          ListenButton(coach.repeatTarget, speaker: viewModel.speaker, strings: s),
          IconButton(
            onPressed: coach.skipRepeat,
            tooltip: s(Tr.skip),
            color: abr.muted,
            icon: const AbrIcon(AbrIcons.close),
          ),
        ],
      ),
    );
  }
}

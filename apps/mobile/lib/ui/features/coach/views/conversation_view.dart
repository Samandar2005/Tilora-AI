import 'package:flutter/material.dart';

import '../../../../domain/models/coach_turn.dart';
import '../../../../domain/models/partner.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/abr_icon.dart';
import '../../../core/pieces.dart';
import '../../../core/speaking_parts.dart';
import '../../../core/speaking_view_model.dart';
import '../../home/view_models/app_view_model.dart';
import '../../settings/views/voices_page.dart';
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
              if (!isEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(18, 8, 8, 4),
                  child: Row(
                    children: [
                      if (coach.partner case final partner?)
                        Padding(
                          padding: const EdgeInsets.only(right: 10),
                          child: _PartnerBadge(partner),
                        ),
                      Expanded(
                        child: Semantics(
                          header: true,
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(coach.partner?.name ?? 'Tilora', style: AbrText.title),
                              Text(
                                s(coach.topic.text),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: AbrText.small.copyWith(color: muted),
                              ),
                            ],
                          ),
                        ),
                      ),
                      if (coach.answersCount > 1)
                        TextButton(
                          onPressed: coach.isReady
                              ? () => openPage<void>(
                                  context,
                                  TalkSummaryPage(viewModel: viewModel, threadId: coach.threadId),
                                )
                              : null,
                          child: Text(s(Tr.talkFinish)),
                        ),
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
                    ? _TalkStart(viewModel: viewModel, s: s)
                    : _Dialogue(viewModel: viewModel, s: s),
              ),
              if (coach.partner case final partner? when isEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 6, 16, 4),
                  child: SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: coach.isReady ? coach.begin : null,
                      child: Text(
                        s(Tr.partnerBegin, {'name': partner.name}),
                        textAlign: TextAlign.center,
                      ),
                    ),
                  ),
                ),
              SpeakingDock(
                viewModel: coach,
                strings: s,
                invitation: isEmpty && coach.partner != null ? Tr.partnerOrSelf : Tr.micIdle,
                hint: coach.isAsking ? Tr.howHint : Tr.typeHint,
              ),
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

/// The thing that stands for the partner, small, beside their name.
class _PartnerBadge extends StatelessWidget {
  const _PartnerBadge(this.partner);

  final Partner partner;

  @override
  Widget build(BuildContext context) => Container(
    width: 46,
    height: 42,
    padding: const EdgeInsets.all(3),
    decoration: BoxDecoration(
      gradient: Abr.of(context).window,
      borderRadius: BorderRadius.circular(13),
    ),
    child: Thing(partner.thing),
  );
}

/// Before a conversation: who with, and what about. The partner can then say the first word.
class _TalkStart extends StatelessWidget {
  const _TalkStart({required this.viewModel, required this.s});

  final AppViewModel viewModel;
  final AppStrings s;

  CoachViewModel get coach => viewModel.coach;

  @override
  Widget build(BuildContext context) {
    final partners = coach.partners;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
      children: [
        if (partners.isNotEmpty) ...[
          Text(s(Tr.partnerTitle), style: AbrText.page.copyWith(fontSize: 26)),
          const SizedBox(height: 14),
          for (var i = 0; i < partners.length; i += 2)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: IntrinsicHeight(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (final (n, partner) in partners.skip(i).take(2).indexed) ...[
                      if (n > 0) const SizedBox(width: 10),
                      Expanded(child: _partner(context, partner)),
                    ],
                  ],
                ),
              ),
            ),
          const SizedBox(height: 8),
        ],
        Text(s(Tr.topicTitle), style: AbrText.title),
        const SizedBox(height: 10),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [for (final topic in CoachTopic.values) _topic(context, topic)],
        ),
        if (coach.older case final older?) ...[const SizedBox(height: 18), _older(context, older)],
      ],
    );
  }

  Widget _partner(BuildContext context, Partner partner) {
    final abr = Abr.of(context);
    final isChosen = coach.partner?.id == partner.id;
    const shape = BorderRadius.all(Radius.circular(20));
    final card = Semantics(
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
            onTap: () => coach.choose(partner),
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
                      child: SizedBox(height: 88, width: 112, child: Thing(partner.thing)),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    partner.name,
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w800,
                      color: isChosen ? Colors.white : null,
                    ),
                  ),
                  Text(
                    partner.about[s.lang] ?? '',
                    style: AbrText.small.copyWith(
                      height: 1.35,
                      color: isChosen ? const Color(0xFFDFE4FF) : abr.muted,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
    if (!isChosen) return card;
    return Stack(
      fit: StackFit.passthrough,
      children: [
        card,
        Positioned(top: 2, left: 10, child: _voice(context, partner)),
      ],
    );
  }

  /// On the chosen card: a voice of one's own for this partner.
  Widget _voice(BuildContext context, Partner partner) {
    void open() => openPage<void>(context, VoicesPage(viewModel: viewModel, partner: partner));
    return Semantics(
      label: s(Tr.voiceOf, {'name': partner.name}),
      button: true,
      excludeSemantics: true,
      onTap: open,
      child: TextButton(
        onPressed: open,
        style: TextButton.styleFrom(
          backgroundColor: Colors.white,
          foregroundColor: const Color(0xFF1E32B4),
          minimumSize: const Size(0, 32),
          tapTargetSize: MaterialTapTargetSize.padded, // 8 more above it and below
          padding: const EdgeInsets.fromLTRB(9, 0, 12, 0),
          shape: const StadiumBorder(),
          textStyle: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          spacing: 5,
          children: [const AbrIcon(AbrIcons.talk, size: 16), Text(s(Tr.voiceWord))],
        ),
      ),
    );
  }

  Widget _topic(BuildContext context, CoachTopic topic) {
    final abr = Abr.of(context);
    final isChosen = coach.topic == topic;
    const shape = BorderRadius.all(Radius.circular(24));
    return Semantics(
      button: true,
      selected: isChosen,
      child: Material(
        color: isChosen ? abr.brand : abr.surface,
        borderRadius: shape,
        child: InkWell(
          borderRadius: shape,
          onTap: () => coach.topic = topic,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 48),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              child: Text(
                s(topic.text),
                style: TextStyle(
                  fontSize: 15,
                  height: 1.5,
                  fontWeight: FontWeight.w600,
                  color: isChosen ? Colors.white : null,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _older(BuildContext context, SavedTalk talk) {
    final abr = Abr.of(context);
    const shape = BorderRadius.all(Radius.circular(20));
    return Material(
      color: abr.surface,
      borderRadius: shape,
      child: InkWell(
        borderRadius: shape,
        onTap: coach.isReady ? () => coach.goOnWith(talk) : null,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 12, 12),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(s(Tr.talkGoOn), style: const TextStyle(fontWeight: FontWeight.w700)),
                    Text(
                      talk.turns.last.partnerReply,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: AbrText.english(16).copyWith(color: abr.muted),
                    ),
                  ],
                ),
              ),
              AbrIcon(AbrIcons.right, size: 20, color: abr.muted),
            ],
          ),
        ),
      ),
    );
  }
}

/// On a lower screen the learner's own line has often gone up, and its mistake with it.
const double _lowScreen = 700;

class _Dialogue extends StatelessWidget {
  const _Dialogue({required this.viewModel, required this.s});

  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final coach = viewModel.coach;
    final turns = coach.turns;
    final given = coach.given;
    final isLow = MediaQuery.sizeOf(context).height < _lowScreen;
    final praise = coach.practisedRule.isNotEmpty
        ? s(Tr.practised, {'rule': coach.practisedRule})
        : isLow && turns.lastOrNull?.mistakeEnd == MistakeEnd.self
        ? s(Tr.fixSelf)
        : '';
    // Built from the bottom up, so the partner's last line stays next to the microphone
    return ListView(
      reverse: true,
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
      children: [
        if (coach.isAsking)
          _AskingStrip(coach: coach, s: s)
        else if (coach.fixing case final turn? when turn.openMistake != null)
          _FixingStrip(turn: turn, coach: coach, s: s)
        else if (given != null)
          _GivenPhrases(given, viewModel: viewModel, s: s)
        else if (coach.repeatTarget.isNotEmpty)
          _RepeatStrip(viewModel: viewModel, s: s)
        else if (coach.isReady && turns.isNotEmpty)
          _Ideas(turn: turns.last, coach: coach, s: s),
        if (praise.isNotEmpty)
          Container(
            margin: const EdgeInsets.only(top: 6),
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
            decoration: BoxDecoration(
              color: Abr.of(context).strongSoft,
              borderRadius: BorderRadius.circular(14),
            ),
            child: Semantics(liveRegion: true, child: Text(praise, style: AbrText.small)),
          ),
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
                AnswerWithMistake(turn.learnerText, wrong: turn.openMistake?.said ?? ''),
                // The one thing to take from this answer is there without opening anything
                if (turn.openMistake != null) ...[
                  if (widget.isLast)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: FindMistake(turn, viewModel: viewModel, s: s),
                    ),
                ] else if (review?.mistakes.firstOrNull case final mistake?) ...[
                  Padding(padding: const EdgeInsets.only(top: 8), child: CorrectionLine(mistake)),
                  if (turn.mistakeEnd == MistakeEnd.self)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          AbrIcon(AbrIcons.check, size: 17, color: abr.strong),
                          const SizedBox(width: 5),
                          Flexible(
                            child: Text(
                              s(Tr.fixSelf),
                              style: AbrText.small.copyWith(
                                color: abr.strong,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],
                      ),
                    )
                  else if (turn.mistakeEnd == MistakeEnd.shown && mistake.why.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(mistake.why, style: AbrText.small),
                    ),
                ],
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
            child: FeedbackCard(turn: turn, review: review, viewModel: viewModel, s: s),
          ),
        if (turn.partnerReply.isNotEmpty)
          PartnerLine(
            turn.partnerReply,
            isLatest: widget.isLast,
            listen: ListenButton(
              turn.partnerReply,
              speaker: viewModel.speaker,
              strings: s,
              voice: viewModel.coach.partner?.voice ?? '',
            ),
          ),
        if (widget.isLast && turn.partnerReply.isNotEmpty)
          _Simpler(turn: turn, viewModel: viewModel, s: s),
      ],
    );
  }
}

/// Under the partner's last line: the same in easier words, and what it means on request.
class _Simpler extends StatefulWidget {
  const _Simpler({required this.turn, required this.viewModel, required this.s});

  final CoachTurn turn;
  final AppViewModel viewModel;
  final AppStrings s;

  @override
  State<_Simpler> createState() => _SimplerState();
}

class _SimplerState extends State<_Simpler> {
  bool _showsMeaning = false;

  @override
  Widget build(BuildContext context) {
    final (:turn, :viewModel, :s) = (turn: widget.turn, viewModel: widget.viewModel, s: widget.s);
    final coach = viewModel.coach;
    final simpler = turn.simpler;
    if (simpler == null) {
      return Align(
        alignment: Alignment.centerLeft,
        child: TextButton(
          onPressed: coach.isReady ? () => coach.saySimpler(turn) : null,
          child: Text(s(Tr.simplerAsk)),
        ),
      );
    }
    return Semantics(
      liveRegion: true,
      child: Container(
        margin: const EdgeInsets.only(right: 12, top: 4, bottom: 8),
        padding: const EdgeInsets.fromLTRB(14, 6, 4, 10),
        decoration: BoxDecoration(
          color: Abr.of(context).brandSoft,
          borderRadius: BorderRadius.circular(16),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(simpler.text, style: AbrText.english(18.5)),
                  ),
                ),
                ListenButton(
                  simpler.text,
                  speaker: viewModel.speaker,
                  strings: s,
                  slow: true,
                  voice: coach.partner?.voice ?? '',
                ),
              ],
            ),
            for (final (:english, :meaning) in simpler.words)
              Row(
                children: [
                  Expanded(child: EnglishWithMeaning(english, meaning)),
                  KeepWordButton(english, meaning: meaning, viewModel: viewModel, s: s),
                ],
              ),
            if (_showsMeaning)
              Padding(
                padding: const EdgeInsets.only(top: 6, right: 10),
                child: Text(simpler.meaning, style: const TextStyle(fontSize: 15, height: 1.45)),
              )
            else
              TextButton(
                onPressed: () => setState(() => _showsMeaning = true),
                style: TextButton.styleFrom(padding: EdgeInsets.zero),
                child: Text(s(Tr.simplerMeaning)),
              ),
          ],
        ),
      ),
    );
  }
}

/// While the learner asks how to say something in their own language.
class _AskingStrip extends StatelessWidget {
  const _AskingStrip({required this.coach, required this.s});

  final CoachViewModel coach;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.fromLTRB(14, 8, 4, 8),
      decoration: BoxDecoration(color: abr.brandSoft, borderRadius: BorderRadius.circular(14)),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(s(Tr.howAsk), style: const TextStyle(fontWeight: FontWeight.w700)),
                Text(
                  s(coach.isTyping ? Tr.howType : Tr.howSpeak),
                  style: AbrText.small.copyWith(color: abr.muted),
                ),
              ],
            ),
          ),
          if (coach.phase != SpeakingPhase.thinking)
            IconButton(
              onPressed: coach.endHelp,
              tooltip: s(Tr.close),
              color: abr.muted,
              icon: const AbrIcon(AbrIcons.close),
            ),
        ],
      ),
    );
  }
}

/// While the learner puts a mistake right.
class _FixingStrip extends StatelessWidget {
  const _FixingStrip({required this.turn, required this.coach, required this.s});

  final CoachTurn turn;
  final CoachViewModel coach;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final muted = AbrText.small.copyWith(color: abr.muted);
    final mistake = turn.openMistake;
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.fromLTRB(14, 8, 4, 8),
      decoration: BoxDecoration(color: abr.brandSoft, borderRadius: BorderRadius.circular(14)),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(s(coach.isTyping ? Tr.fixType : Tr.fixSpeak), style: muted),
                Text(mistake?.said ?? '', style: AbrText.english(18.5)),
                Text(turn.nextHint.isEmpty ? mistake?.hint ?? '' : turn.nextHint, style: muted),
              ],
            ),
          ),
          if (coach.phase != SpeakingPhase.thinking)
            IconButton(
              onPressed: coach.endHelp,
              tooltip: s(Tr.close),
              color: abr.muted,
              icon: const AbrIcon(AbrIcons.close),
            ),
        ],
      ),
    );
  }
}

/// How to say it: heard first, and then said by the learner, or sent with one tap.
class _GivenPhrases extends StatelessWidget {
  const _GivenPhrases(this.given, {required this.viewModel, required this.s});

  /// Longer ones are no phrases to learn by heart.
  static const int _longestKept = 120;
  static const int _longestMeaning = 200;

  final HowToSay given;
  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final coach = viewModel.coach;
    return Semantics(
      liveRegion: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(s(Tr.howNow), style: const TextStyle(fontWeight: FontWeight.w700)),
                    Text(given.heard, style: AbrText.small.copyWith(color: abr.muted)),
                  ],
                ),
              ),
              IconButton(
                onPressed: coach.endHelp,
                tooltip: s(Tr.close),
                color: abr.muted,
                icon: const AbrIcon(AbrIcons.close),
              ),
            ],
          ),
          for (final phrase in given.phrases)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Material(
                color: abr.brandSoft,
                borderRadius: BorderRadius.circular(14),
                child: Row(
                  children: [
                    Expanded(
                      child: InkWell(
                        borderRadius: BorderRadius.circular(14),
                        onTap: coach.isReady ? () => coach.sendText(phrase) : null,
                        child: Padding(
                          padding: const EdgeInsets.fromLTRB(14, 12, 4, 12),
                          child: Text(phrase, style: AbrText.english(16.5)),
                        ),
                      ),
                    ),
                    ListenButton(phrase, speaker: viewModel.speaker, strings: s),
                    if (phrase.length <= _longestKept)
                      KeepWordButton(
                        phrase,
                        meaning: given.heard.characters.take(_longestMeaning).toString(),
                        viewModel: viewModel,
                        s: s,
                      ),
                  ],
                ),
              ),
            ),
          if (given.note.isNotEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 2, 4, 6),
              child: Text(given.note, style: AbrText.small),
            ),
        ],
      ),
    );
  }
}

/// Ways to answer, for those who are stuck. One tap sends one.
class _Ideas extends StatelessWidget {
  const _Ideas({required this.turn, required this.coach, required this.s});

  final CoachTurn turn;
  final CoachViewModel coach;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final ideas = turn.ideas;
    final showsMistake = turn.openMistake != null && MediaQuery.sizeOf(context).height < _lowScreen;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: showsMistake
                  ? Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton(
                        onPressed: () => coach.beginFix(turn),
                        style: TextButton.styleFrom(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                        ),
                        child: Text(s(Tr.fixOne)),
                      ),
                    )
                  : Text(
                      ideas.isEmpty ? '' : s(Tr.ideasTitle),
                      style: AbrText.small.copyWith(color: abr.muted),
                    ),
            ),
            TextButton.icon(
              onPressed: coach.askHow,
              icon: AbrIcon(AbrIcons.bulb, size: 18, color: abr.brandText),
              label: Text(s(Tr.howAsk)),
            ),
          ],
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

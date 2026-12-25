import 'dart:async';

import 'package:flutter/material.dart';

import '../../../../data/services/tilora_api_service.dart';
import '../../../../domain/models/coach_turn.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/abr_icon.dart';
import '../../../core/pieces.dart';
import '../../home/view_models/app_view_model.dart';

/// What was said wrong, struck through, and how to say it.
class CorrectionLine extends StatelessWidget {
  const CorrectionLine(this.mistake, {super.key});

  final Correction mistake;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    return Text.rich(
      TextSpan(
        children: [
          TextSpan(
            text: mistake.said,
            style: AbrText.english(17).copyWith(
              color: abr.muted,
              decoration: TextDecoration.lineThrough,
              decorationColor: abr.weak,
              decorationThickness: 2,
            ),
          ),
          const TextSpan(text: '  '),
          TextSpan(text: mistake.correct, style: AbrText.english(17, bold: true)),
        ],
      ),
    );
  }
}

/// A hint, and the choice between finding the answer and seeing it.
class FindMistake extends StatelessWidget {
  const FindMistake(this.turn, {super.key, required this.viewModel, required this.s});

  /// A turn with an open mistake.
  final CoachTurn turn;
  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final coach = viewModel.coach;
    final hint = turn.nextHint.isEmpty ? turn.openMistake?.hint ?? '' : turn.nextHint;
    return Semantics(
      liveRegion: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(hint, style: AbrText.small),
          if (coach.fixing?.id != turn.id)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Wrap(
                spacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  FilledButton(
                    onPressed: coach.isReady ? () => coach.beginFix(turn) : null,
                    child: Text(s(Tr.fixMine)),
                  ),
                  TextButton(
                    onPressed: coach.isReady ? () => coach.showAnswer(turn) : null,
                    child: Text(s(Tr.fixShow)),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

/// What the learner said, with the words to look at again marked.
class AnswerWithMistake extends StatelessWidget {
  const AnswerWithMistake(this.text, {super.key, required this.wrong});

  final String text;

  /// The words that are wrong, or empty.
  final String wrong;

  @override
  Widget build(BuildContext context) {
    final style = AbrText.english(18.5);
    final at = wrong.isEmpty ? -1 : text.toLowerCase().indexOf(wrong.toLowerCase());
    if (at < 0) return Text(text, style: style);
    final abr = Abr.of(context);
    return Text.rich(
      TextSpan(
        style: style,
        children: [
          TextSpan(text: text.substring(0, at)),
          TextSpan(
            text: text.substring(at, at + wrong.length),
            style: TextStyle(
              backgroundColor: abr.brandSoft,
              decoration: TextDecoration.underline,
              decorationColor: abr.brandText,
              decorationThickness: 2,
            ),
          ),
          TextSpan(text: text.substring(at + wrong.length)),
        ],
      ),
    );
  }
}

/// A mistake with its reason, how the right version sounds, and more about it on request.
class CorrectionCard extends StatelessWidget {
  const CorrectionCard(this.mistake, {super.key, required this.viewModel, required this.s});

  final Correction mistake;
  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(child: CorrectionLine(mistake)),
            ListenButton(mistake.correct, speaker: viewModel.speaker, strings: s),
          ],
        ),
        if (mistake.why.isNotEmpty) Text(mistake.why, style: AbrText.small),
        WhyButton(said: mistake.said, better: mistake.correct, viewModel: viewModel, s: s),
      ],
    ),
  );
}

/// "Why?" under a correction: the reason and two examples.
class WhyButton extends StatefulWidget {
  const WhyButton({
    super.key,
    required this.said,
    required this.better,
    required this.viewModel,
    required this.s,
  });

  final String said;
  final String better;
  final AppViewModel viewModel;
  final AppStrings s;

  @override
  State<WhyButton> createState() => _WhyButtonState();
}

class _WhyButtonState extends State<WhyButton> {
  ({String answer, List<({String english, String meaning})> examples})? _answer;
  bool _isAsking = false;

  Future<void> _ask() async {
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _isAsking = true);
    try {
      final answer = await widget.viewModel.api.explain(said: widget.said, better: widget.better);
      if (mounted) setState(() => _answer = answer);
    } on ApiException catch (e) {
      tellProblem(messenger, widget.s, e.error);
    }
    if (mounted) setState(() => _isAsking = false);
  }

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final answer = _answer;
    if (answer == null) {
      return TextButton.icon(
        onPressed: _isAsking ? null : _ask,
        icon: _isAsking
            ? const SizedBox.square(dimension: 15, child: CircularProgressIndicator(strokeWidth: 2))
            : AbrIcon(AbrIcons.bulb, size: 18, color: abr.brandText),
        label: Text(widget.s(Tr.why)),
      );
    }
    return Semantics(
      liveRegion: true,
      child: Container(
        margin: const EdgeInsets.only(top: 6, bottom: 4),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: abr.brandSoft, borderRadius: BorderRadius.circular(14)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(answer.answer, style: const TextStyle(fontSize: 15, height: 1.45)),
            for (final (:english, :meaning) in answer.examples)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: EnglishWithMeaning(english, meaning),
              ),
          ],
        ),
      ),
    );
  }
}

class EnglishWithMeaning extends StatelessWidget {
  const EnglishWithMeaning(this.english, this.meaning, {super.key});

  final String english;
  final String meaning;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(english, style: AbrText.english(17.5)),
      if (meaning.isNotEmpty)
        Text(meaning, style: AbrText.small.copyWith(color: Abr.of(context).muted)),
    ],
  );
}

/// What the coach says about one answer, most useful first.
class FeedbackCard extends StatelessWidget {
  const FeedbackCard({
    super.key,
    required this.turn,
    required this.review,
    required this.viewModel,
    required this.s,
  });

  final CoachTurn turn;
  final TurnReview review;
  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    // Nothing here tells the answer while the learner may still find it
    final isOpen = turn.openMistake != null;
    Widget heading(Tr text) => Padding(
      padding: const EdgeInsets.only(top: 14, bottom: 2),
      child: Text(
        s(text),
        style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: abr.muted),
      ),
    );
    return AbrCard(
      padding: const EdgeInsets.fromLTRB(18, 14, 14, 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (!isOpen && review.feedback.isNotEmpty)
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(review.feedback),
                  ),
                ),
                ListenableBuilder(
                  listenable: viewModel.speaker,
                  builder: (context, _) => IconButton(
                    onPressed: () => unawaited(viewModel.speaker.explain(review.feedback)),
                    tooltip: s(Tr.listenFeedback),
                    icon: AbrIcon(
                      viewModel.speaker.isSaying(review.feedback)
                          ? AbrIcons.playing
                          : AbrIcons.play,
                      size: 22,
                    ),
                  ),
                ),
              ],
            ),
          if (!turn.typed && review.clearPercent == null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(s(Tr.notRated), style: AbrText.small.copyWith(color: abr.muted)),
            ),
          if (isOpen) ...[
            heading(Tr.mistakesHere),
            FindMistake(turn, viewModel: viewModel, s: s),
          ] else if (review.mistakes.isNotEmpty) ...[
            heading(Tr.mistakesHere),
            for (final mistake in review.mistakes)
              CorrectionCard(mistake, viewModel: viewModel, s: s),
          ],
          if (review.fixes.isNotEmpty) ...[
            heading(Tr.fixesTitle),
            for (final fix in review.fixes)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(text: fix.word, style: AbrText.english(18, bold: true)),
                      if (fix.wrongPart.isNotEmpty)
                        TextSpan(
                          text: '  ${fix.wrongPart}',
                          style: AbrText.sounds.copyWith(color: abr.weak),
                        ),
                      TextSpan(text: '\n${fix.howToFix}'),
                    ],
                  ),
                ),
              ),
          ],
          if (!isOpen && review.betterVariant.isNotEmpty) ...[
            heading(Tr.betterTitle),
            Row(
              children: [
                Expanded(child: Text(review.betterVariant, style: AbrText.english(19))),
                KeepWordButton(review.betterVariant, viewModel: viewModel, s: s),
                ListenButton(review.betterVariant, speaker: viewModel.speaker, strings: s),
              ],
            ),
            if (review.betterReason.isNotEmpty)
              Text(review.betterReason, style: AbrText.small.copyWith(color: abr.muted)),
          ],
        ],
      ),
    );
  }
}

/// Puts a phrase into the learner's words with one tap.
class KeepWordButton extends StatefulWidget {
  const KeepWordButton(
    this.text, {
    super.key,
    this.meaning = '',
    required this.viewModel,
    required this.s,
  });

  final String text;

  /// Known already, so nobody has to look it up.
  final String meaning;
  final AppViewModel viewModel;
  final AppStrings s;

  @override
  State<KeepWordButton> createState() => _KeepWordButtonState();
}

class _KeepWordButtonState extends State<KeepWordButton> {
  bool _isSaving = false;
  bool _isKept = false;

  Future<void> _keep() async {
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _isSaving = true);
    try {
      await widget.viewModel.words.add(widget.text, meaning: widget.meaning);
      _isKept = true;
    } on ApiException catch (e) {
      tellProblem(messenger, widget.s, e.error);
    }
    if (mounted) setState(() => _isSaving = false);
  }

  @override
  Widget build(BuildContext context) => IconButton(
    onPressed: _isSaving || _isKept ? null : _keep,
    tooltip: widget.s(_isKept ? Tr.keptWord : Tr.keepWord),
    icon: _isSaving
        ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2))
        : AbrIcon(
            _isKept ? AbrIcons.check : AbrIcons.plus,
            size: 22,
            color: _isKept ? Abr.of(context).strong : null,
          ),
  );
}

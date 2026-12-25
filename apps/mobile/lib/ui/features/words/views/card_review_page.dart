import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../../../domain/models/review_card.dart';
import '../../../../domain/use_cases/review_schedule.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/abr_icon.dart';
import '../../../core/pieces.dart';
import '../../../core/silk.dart';
import '../../home/view_models/app_view_model.dart';

/// One card at a time: recall, check, grade. A tap turns the card; a turned card can be thrown
/// left, up or right instead of pressing a grade.
class CardReviewPage extends StatefulWidget {
  const CardReviewPage({super.key, required this.viewModel, required this.cards});

  final AppViewModel viewModel;
  final List<ReviewCard> cards;

  @override
  State<CardReviewPage> createState() => _CardReviewPageState();
}

class _CardReviewPageState extends State<CardReviewPage> with TickerProviderStateMixin {
  static const double _throwFrom = 90;

  late final AnimationController _turn = AnimationController(vsync: this);
  late final AnimationController _flight = AnimationController(vsync: this);
  int _index = 0;
  bool _isRevealed = false;
  Offset _held = Offset.zero;
  Offset _target = Offset.zero;
  bool _isLeaving = false;

  @override
  void dispose() {
    _turn.dispose();
    _flight.dispose();
    super.dispose();
  }

  void _reveal() {
    if (_isRevealed || _isLeaving) return;
    setState(() => _isRevealed = true);
    _turn.animateTo(1, duration: motion(context, 460), curve: Curves.easeOutBack);
  }

  Future<void> _grade(ReviewGrade grade) async {
    if (!_isRevealed || _isLeaving) return;
    final size = MediaQuery.sizeOf(context);
    widget.viewModel.words.grade(widget.cards[_index], grade);
    setState(() {
      _isLeaving = true;
      _target = switch (grade) {
        ReviewGrade.hard => Offset(-size.width * 1.4, 60),
        ReviewGrade.good => Offset(0, -size.height * 1.1),
        ReviewGrade.easy => Offset(size.width * 1.4, 60),
      };
    });
    await _flight.animateTo(1, duration: motion(context, 300), curve: Curves.easeIn);
    if (!mounted) return;
    setState(() {
      _index += 1;
      _isRevealed = false;
      _isLeaving = false;
      _held = Offset.zero;
      _target = Offset.zero;
    });
    _turn.value = 0;
    _flight.value = 0;
  }

  static ReviewGrade? _gradeAt(Offset held) {
    if (held.dy < -110 && held.dy.abs() > held.dx.abs()) return ReviewGrade.good;
    if (held.dx.abs() < _throwFrom) return null;
    return held.dx < 0 ? ReviewGrade.hard : ReviewGrade.easy;
  }

  Future<void> _letGo() async {
    final grade = _isRevealed ? _gradeAt(_held) : null;
    if (grade != null) return _grade(grade);
    // Not far enough: the card springs back
    setState(() => _target = Offset.zero);
    await _flight.animateTo(1, duration: motion(context, 260), curve: Curves.easeOutBack);
    if (!mounted || _isLeaving) return;
    setState(() => _held = Offset.zero);
    _flight.value = 0;
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings(widget.viewModel.uiLang);
    final abr = Abr.of(context);
    final cards = widget.cards;
    final isDone = _index >= cards.length;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 14),
        child: Column(
          children: [
            Row(
              children: [
                IconButton(
                  onPressed: () => Navigator.of(context).maybePop(),
                  tooltip: s(Tr.close),
                  color: abr.muted,
                  icon: const AbrIcon(AbrIcons.close, size: 22),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(4),
                    child: TweenAnimationBuilder<double>(
                      tween: Tween(end: cards.isEmpty ? 1 : _index / cards.length),
                      duration: motion(context, 400),
                      curve: Curves.easeOut,
                      builder: (context, value, _) => LinearProgressIndicator(
                        value: value,
                        minHeight: 8,
                        color: abr.brand,
                        backgroundColor: abr.sunk,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                if (!isDone)
                  Text(
                    '${_index + 1} / ${cards.length}',
                    style: TextStyle(color: abr.muted, fontFeatures: AbrText.tabular),
                  ),
              ],
            ),
            const SizedBox(height: 10),
            Expanded(child: isDone ? _done(s, abr) : _deck(s, abr)),
          ],
        ),
      ),
    );
  }

  Widget _deck(AppStrings s, Abr abr) {
    final card = widget.cards[_index];
    final hint = _isRevealed ? _gradeAt(_held) : null;
    return Column(
      children: [
        Expanded(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460, maxHeight: 560),
              child: Stack(
                clipBehavior: Clip.none,
                fit: StackFit.expand,
                children: [
                  // The cards that are still to come
                  if (_index + 1 < widget.cards.length)
                    Transform.translate(
                      offset: const Offset(0, 12),
                      child: Transform.rotate(angle: 0.018, child: _CardFace(child: null)),
                    ),
                  AnimatedBuilder(
                    animation: Listenable.merge([_turn, _flight]),
                    builder: (context, _) {
                      final at = Offset.lerp(_held, _target, _flight.value)!;
                      final turned = _turn.value * math.pi;
                      final isBack = turned > math.pi / 2;
                      final lean = _isRevealed ? 0.0 : at.dx / 520;
                      return Transform(
                        alignment: Alignment.center,
                        transform: Matrix4.identity()
                          ..setEntry(3, 2, 0.0011)
                          ..translateByDouble(at.dx, at.dy, 0, 1)
                          ..rotateZ(at.dx / 1400)
                          ..rotateY(turned + lean),
                        child: Transform(
                          alignment: Alignment.center,
                          transform: Matrix4.rotationY(isBack ? math.pi : 0),
                          child: GestureDetector(
                            onTap: _reveal,
                            onPanUpdate: (details) {
                              if (_isLeaving) return;
                              setState(() => _held += details.delta * (_isRevealed ? 1 : 0.35));
                            },
                            onPanEnd: (_) => _letGo(),
                            onPanCancel: _letGo,
                            child: _CardFace(
                              edge: hint == null ? null : _toneOf(hint, abr),
                              child: isBack ? _back(card, s, abr) : _front(card, s, abr),
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                ],
              ),
            ),
          ),
        ),
        const SizedBox(height: 22),
        if (_isRevealed)
          Column(
            children: [
              Text(s(Tr.gradeAsk), style: AbrText.small.copyWith(color: abr.muted)),
              const SizedBox(height: 8),
              IntrinsicHeight(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (final grade in ReviewGrade.values) ...[
                      if (grade != ReviewGrade.hard) const SizedBox(width: 8),
                      Expanded(
                        child: FilledButton.tonal(
                          onPressed: () => _grade(grade),
                          style: FilledButton.styleFrom(
                            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 9),
                          ),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                s(switch (grade) {
                                  ReviewGrade.hard => Tr.gradeHard,
                                  ReviewGrade.good => Tr.gradeGood,
                                  ReviewGrade.easy => Tr.gradeEasy,
                                }),
                                textAlign: TextAlign.center,
                              ),
                              Text(
                                s(Tr.inDays, {
                                  'n': ReviewSchedule.nextInterval(card.memory, grade),
                                }),
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  fontSize: 12.5,
                                  height: 1.2,
                                  fontWeight: FontWeight.w400,
                                  color: abr.muted,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          )
        else
          FilledButton(
            onPressed: _reveal,
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
            child: Text(s(card is Mistake ? Tr.mistakeReveal : Tr.showAnswer)),
          ),
      ],
    );
  }

  static Color _toneOf(ReviewGrade grade, Abr abr) => switch (grade) {
    ReviewGrade.hard => abr.weak,
    ReviewGrade.good => abr.mid,
    ReviewGrade.easy => abr.strong,
  };

  Widget _front(ReviewCard card, AppStrings s, Abr abr) => switch (card) {
    LearnerWord() => Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          card.word,
          textAlign: TextAlign.center,
          style: AbrText.english(card.word.length > 16 ? 30 : 40, bold: true),
        ),
        if (card.ipa.isNotEmpty) ...[
          const SizedBox(height: 4),
          Text(
            card.ipa,
            textAlign: TextAlign.center,
            style: AbrText.sounds.copyWith(fontSize: 18, color: abr.muted),
          ),
        ],
        const SizedBox(height: 10),
        ListenButton(card.word, speaker: widget.viewModel.speaker, strings: s),
      ],
    ),
    Mistake() => Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          s(Tr.mistakeAsk),
          textAlign: TextAlign.center,
          style: AbrText.small.copyWith(color: abr.muted),
        ),
        const SizedBox(height: 14),
        Text(card.said, textAlign: TextAlign.center, style: AbrText.english(26)),
      ],
    ),
  };

  Widget _back(ReviewCard card, AppStrings s, Abr abr) => switch (card) {
    LearnerWord() => Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(card.word, style: AbrText.english(20).copyWith(color: abr.muted)),
        const SizedBox(height: 8),
        Text(
          card.meaning,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 24, height: 1.25, fontWeight: FontWeight.w700),
        ),
        if (card.sentence.isNotEmpty) ...[
          const SizedBox(height: 18),
          Text(card.sentence, textAlign: TextAlign.center, style: AbrText.english(19)),
        ],
        const SizedBox(height: 8),
        ListenButton(
          card.sentence.isEmpty ? card.word : card.sentence,
          speaker: widget.viewModel.speaker,
          strings: s,
        ),
      ],
    ),
    Mistake() => Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          card.said,
          textAlign: TextAlign.center,
          style: AbrText.english(19).copyWith(
            color: abr.muted,
            decoration: TextDecoration.lineThrough,
            decorationColor: abr.weak,
          ),
        ),
        const SizedBox(height: 10),
        Text(card.correct, textAlign: TextAlign.center, style: AbrText.english(28, bold: true)),
        if (card.why.isNotEmpty) ...[
          const SizedBox(height: 14),
          Text(card.why, textAlign: TextAlign.center),
        ],
        const SizedBox(height: 8),
        ListenButton(card.correct, speaker: widget.viewModel.speaker, strings: s),
      ],
    ),
  };

  Widget _done(AppStrings s, Abr abr) {
    final areMistakes = widget.cards.firstOrNull is Mistake;
    final count = {'n': widget.cards.length};
    return Column(
      children: [
        const Spacer(),
        const SizedBox(
          height: 230,
          child: OverflowBox(maxWidth: double.infinity, child: _WideSilk()),
        ),
        Semantics(
          liveRegion: true,
          child: Text(
            s(areMistakes ? Tr.mistakesReviewed : Tr.wordsReviewed, count),
            textAlign: TextAlign.center,
            style: AbrText.page.copyWith(fontSize: 26),
          ),
        ),
        const SizedBox(height: 10),
        Text(
          s(areMistakes ? Tr.mistakesDoneHint : Tr.reviewDoneHint),
          textAlign: TextAlign.center,
          style: TextStyle(color: abr.muted),
        ),
        const Spacer(flex: 2),
        FilledButton(
          onPressed: () {
            Navigator.of(context).pop();
            widget.viewModel.setTab(AppTab.talk);
          },
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
          child: Text(s(Tr.reviewToTalk)),
        ),
      ],
    );
  }
}

/// As wide as the screen, whatever the padding around it.
class _WideSilk extends StatelessWidget {
  const _WideSilk();

  @override
  Widget build(BuildContext context) => SizedBox(
    width: MediaQuery.sizeOf(context).width,
    child: const Silk(SilkPose.ribbon, unroll: true),
  );
}

class _CardFace extends StatelessWidget {
  const _CardFace({required this.child, this.edge});

  final Widget? child;

  /// The colour of the grade that letting go would give.
  final Color? edge;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: abr.surface,
        borderRadius: BorderRadius.circular(26),
        boxShadow: abr.lift,
      ),
      foregroundDecoration: BoxDecoration(
        borderRadius: BorderRadius.circular(26),
        border: Border.all(color: edge ?? abr.line, width: edge == null ? 1 : 3),
      ),
      child: Column(
        children: [
          const WovenBand(),
          Expanded(
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 18),
                child: child,
              ),
            ),
          ),
          const WovenBand(),
        ],
      ),
    );
  }
}

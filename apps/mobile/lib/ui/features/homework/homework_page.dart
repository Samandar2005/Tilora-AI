import 'dart:async';

import 'package:flutter/material.dart';

import '../../../domain/models/today.dart';
import '../../../l10n/app_strings.dart';
import '../../core/abr.dart';
import '../../core/abr_icon.dart';
import '../../core/pieces.dart';
import '../../core/speaking_parts.dart';
import '../../core/speaking_view_model.dart';
import '../../core/submit_form.dart';
import '../coach/views/feedback_parts.dart';
import '../home/view_models/app_view_model.dart';
import 'homework_view_model.dart';

/// Answering a teacher's question aloud, and the mark that comes back at once.
class HomeworkPage extends StatefulWidget {
  const HomeworkPage({super.key, required this.viewModel, required this.homework});

  final AppViewModel viewModel;
  final Homework homework;

  @override
  State<HomeworkPage> createState() => _HomeworkPageState();
}

class _HomeworkPageState extends State<HomeworkPage> {
  late final HomeworkViewModel _task = widget.viewModel.answerHomework(widget.homework);
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(onHide: _task.leave);
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    _task.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final vm = widget.viewModel;
    final s = AppStrings(vm.uiLang);
    final homework = widget.homework;
    final abr = Abr.of(context);
    return ListenableBuilder(
      listenable: _task,
      builder: (context, _) {
        final answer = _task.answer;
        return AbrPage(
          title: s(Tr.homeworkTitle),
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(child: Text(homework.title, style: AbrText.english(24))),
                ListenButton(homework.title, speaker: vm.speaker, strings: s),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              homework.note.isEmpty
                  ? s(Tr.homeworkHow)
                  : '${homework.teacherName}: ${homework.note}',
              style: TextStyle(color: abr.muted),
            ),
            const SizedBox(height: 18),
            if (answer != null) ...[
              _Marked(answer: answer, score: _task.score ?? 0, s: s),
              for (final mistake in answer.mistakes) CorrectionCard(mistake, viewModel: vm, s: s),
            ] else if (_task.canTry) ...[
              MicStage(viewModel: _task, strings: s, height: 148),
              const SizedBox(height: 10),
              if (_task.phase == SpeakingPhase.thinking)
                Text(s(Tr.homeworkMarking), textAlign: TextAlign.center)
              else if (_task.isRecording)
                _Countdown(from: _task.longest, s: s)
              else
                SpeakingStatus(viewModel: _task, strings: s),
            ],
            if (_task.problem case final problem?)
              Padding(padding: const EdgeInsets.only(top: 12), child: ProblemNote(s(problem))),
            const SizedBox(height: 14),
            if (_task.best case final best? when best != _task.score || answer == null)
              Text(s(Tr.homeworkBest, {'score': best}), style: TextStyle(color: abr.muted)),
            if (!_task.canTry)
              Text(
                s(_task.isClosed ? Tr.errorHomeworkClosed : Tr.errorNoAttempts),
                style: TextStyle(color: abr.muted),
              )
            else if (answer != null)
              FilledButton.tonalIcon(
                onPressed: _task.isReady ? _task.tryAgain : null,
                icon: AbrIcon(AbrIcons.mic, color: abr.ink),
                label: Text(s(Tr.homeworkAgain)),
              ),
          ],
        );
      },
    );
  }
}

class _Marked extends StatelessWidget {
  const _Marked({required this.answer, required this.score, required this.s});

  final MarkedAnswer answer;
  final int score;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final marks = [
      (Tr.homeworkContent, '${answer.content}/10'),
      (Tr.homeworkGrammar, '${answer.grammar}/10'),
      (Tr.homeworkVocabulary, '${answer.vocabulary}/10'),
      (Tr.homeworkClear, answer.clearPercent == null ? '–' : '${answer.clearPercent}%'),
    ];
    Widget mark((Tr, String) item) => Expanded(
      child: Container(
        constraints: const BoxConstraints(minHeight: 44),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(color: abr.sunk, borderRadius: BorderRadius.circular(12)),
        child: Row(
          children: [
            Expanded(
              // Smaller rather than broken in the middle of a word
              child: FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(
                  s(item.$1),
                  style: TextStyle(fontSize: 13.5, height: 1.2, color: abr.muted),
                ),
              ),
            ),
            const SizedBox(width: 6),
            Text(
              item.$2,
              style: const TextStyle(fontWeight: FontWeight.w700, fontFeatures: AbrText.tabular),
            ),
          ],
        ),
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Semantics(
              liveRegion: true,
              child: TweenAnimationBuilder<double>(
                tween: Tween(begin: 0, end: score.toDouble()),
                duration: motion(context, 900),
                curve: Curves.easeOutCubic,
                builder: (context, value, _) => Text(
                  '${value.round()}',
                  style: const TextStyle(
                    fontSize: 54,
                    height: 1,
                    fontWeight: FontWeight.w700,
                    letterSpacing: -1.6,
                    fontFeatures: AbrText.tabular,
                  ),
                ),
              ),
            ),
            const SizedBox(width: 16),
            Expanded(child: Text(answer.comment)),
          ],
        ),
        const SizedBox(height: 16),
        for (var i = 0; i < marks.length; i += 2)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [mark(marks[i]), const SizedBox(width: 6), mark(marks[i + 1])],
              ),
            ),
          ),
        Container(
          margin: const EdgeInsets.symmetric(vertical: 12),
          padding: const EdgeInsets.only(left: 14),
          decoration: BoxDecoration(
            border: Border(left: BorderSide(color: abr.line, width: 3)),
          ),
          child: Text(answer.transcript, style: AbrText.english(18)),
        ),
      ],
    );
  }
}

/// The time that is left for the answer.
class _Countdown extends StatefulWidget {
  const _Countdown({required this.from, required this.s});

  final Duration from;
  final AppStrings s;

  @override
  State<_Countdown> createState() => _CountdownState();
}

class _CountdownState extends State<_Countdown> {
  late int _left = widget.from.inSeconds;
  late final Timer _timer = Timer.periodic(const Duration(seconds: 1), (_) {
    if (_left > 0) setState(() => _left -= 1);
  });

  @override
  void initState() {
    super.initState();
    _timer; // starts it
  }

  @override
  void dispose() {
    _timer.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Text(
    '${_left ~/ 60}:${'${_left % 60}'.padLeft(2, '0')}  ·  ${widget.s(Tr.homeworkTapStop)}',
    textAlign: TextAlign.center,
    style: const TextStyle(fontWeight: FontWeight.w500, fontFeatures: AbrText.tabular),
  );
}

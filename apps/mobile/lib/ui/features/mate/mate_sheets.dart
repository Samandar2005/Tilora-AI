import 'package:flutter/material.dart';

import '../../../data/services/tilora_api_service.dart';
import '../../../domain/models/mate.dart';
import '../../../domain/use_cases/tashkent_day.dart';
import '../../../l10n/app_strings.dart';
import '../../core/abr.dart';
import '../../core/abr_icon.dart';
import '../../core/error_text.dart';
import '../../core/pieces.dart';
import '../../core/submit_form.dart';
import '../home/view_models/app_view_model.dart';
import 'mate_view_model.dart';

/// Saved talks, to go on with or to delete.
class MateHistoryPage extends StatelessWidget {
  const MateHistoryPage({super.key, required this.mate, required this.s});

  final MateViewModel mate;
  final AppStrings s;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: mate,
    builder: (context, _) {
      final threads = mate.home?.threads ?? const <MateThread>[];
      return AbrPage(
        title: s(Tr.mateHistory),
        children: [
          if (threads.isEmpty)
            Text(s(Tr.mateHistoryEmpty), style: TextStyle(color: Abr.of(context).muted))
          else
            RowsCard(
              children: [
                for (final thread in threads)
                  LinkRow(
                    title: thread.title,
                    text: thread.lastLine,
                    trailing: IconButton(
                      onPressed: () async {
                        final messenger = ScaffoldMessenger.of(context);
                        final error = await mate.deleteThread(thread.id);
                        if (error != null) tellProblem(messenger, s, error);
                      },
                      tooltip: '${s(Tr.mateDelete)}: ${thread.title}',
                      icon: const AbrIcon(AbrIcons.trash),
                    ),
                    onTap: () async {
                      final messenger = ScaffoldMessenger.of(context);
                      final navigator = Navigator.of(context);
                      final error = await mate.goOn(thread.id);
                      if (error != null) return tellProblem(messenger, s, error);
                      navigator.pop();
                    },
                  ),
              ],
            ),
        ],
      );
    },
  );
}

/// What the companion has been told. Each of it, or everything, can be forgotten.
class MateFactsPage extends StatefulWidget {
  const MateFactsPage({super.key, required this.mate, required this.s});

  final MateViewModel mate;
  final AppStrings s;

  @override
  State<MateFactsPage> createState() => _MateFactsPageState();
}

class _MateFactsPageState extends State<MateFactsPage> {
  bool _isAsking = false;

  Future<void> _forget([String id = 'all']) async {
    final messenger = ScaffoldMessenger.of(context);
    final error = await widget.mate.forget(id);
    if (error != null) tellProblem(messenger, widget.s, error);
    if (mounted) setState(() => _isAsking = false);
  }

  @override
  Widget build(BuildContext context) {
    final (:mate, :s) = (mate: widget.mate, s: widget.s);
    final abr = Abr.of(context);
    return ListenableBuilder(
      listenable: mate,
      builder: (context, _) {
        final facts = mate.facts;
        return AbrPage(
          title: s(Tr.mateFacts),
          children: [
            Text(
              s(facts.isEmpty ? Tr.mateFactsEmpty : Tr.mateFactsSub),
              style: TextStyle(color: abr.muted),
            ),
            if (facts.isNotEmpty) ...[
              const SizedBox(height: 14),
              RowsCard(
                children: [
                  for (final fact in facts)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(18, 6, 6, 6),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text.rich(
                              TextSpan(
                                text: fact.text,
                                children: [
                                  if (fact.day.isNotEmpty)
                                    TextSpan(
                                      text: ', ${dayName(fact.day, s.lang)}',
                                      style: TextStyle(color: abr.muted),
                                    ),
                                ],
                              ),
                            ),
                          ),
                          IconButton(
                            onPressed: () => _forget(fact.id),
                            tooltip: '${s(Tr.mateForget)}: ${fact.text}',
                            color: abr.muted,
                            icon: const AbrIcon(AbrIcons.trash),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 10),
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  onPressed: _isAsking ? _forget : () => setState(() => _isAsking = true),
                  style: _isAsking ? TextButton.styleFrom(foregroundColor: abr.weak) : null,
                  child: Text(s(_isAsking ? Tr.mateForgetSure : Tr.mateForgetAll)),
                ),
              ),
            ],
          ],
        );
      },
    );
  }
}

/// A look back on the talk; after a debate also how well it was argued.
class MateRecapPage extends StatefulWidget {
  const MateRecapPage({
    super.key,
    required this.viewModel,
    required this.threadId,
    required this.onEnglish,
    required this.onNew,
  });

  final AppViewModel viewModel;
  final String threadId;
  final VoidCallback onEnglish;
  final VoidCallback onNew;

  @override
  State<MateRecapPage> createState() => _MateRecapPageState();
}

class _MateRecapPageState extends State<MateRecapPage> {
  MateRecap? _recap;
  ApiError? _problem;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _problem = null);
    try {
      final vm = widget.viewModel;
      final recap = await vm.api.recapMate(widget.threadId, uiLang: vm.uiLang);
      if (mounted) setState(() => _recap = recap);
    } on ApiException catch (e) {
      if (mounted) setState(() => _problem = e.error);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings(widget.viewModel.uiLang);
    final recap = _recap;
    final debate = recap?.debate;
    return AbrPage(
      title: s(Tr.mateRecap),
      children: [
        if (_problem case final problem?) ...[
          ProblemNote(s(problem.text)),
          const SizedBox(height: 12),
          FilledButton.tonal(onPressed: _load, child: Text(s(Tr.retry))),
        ] else if (recap == null)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 40),
            child: Center(child: CircularProgressIndicator()),
          )
        else ...[
          if (debate != null) ...[
            _Score(marks: debate.marks, total: debate.total, s: s),
            const SizedBox(height: 18),
          ],
          Text(recap.summary, style: const TextStyle(fontSize: 17, height: 1.5)),
          for (final (title, text) in [
            if (debate == null)
              (Tr.mateView, recap.view)
            else ...[
              (Tr.mateBest, debate.best),
              (Tr.mateWeak, debate.weak),
              (Tr.mateStronger, debate.stronger),
            ],
            (Tr.mateThink, recap.question),
          ])
            if (text.isNotEmpty) ...[SectionTitle(s(title)), Text(text)],
        ],
        const SizedBox(height: 24),
        FilledButton(onPressed: widget.onEnglish, child: Text(s(Tr.mateToEnglish))),
        const SizedBox(height: 8),
        FilledButton.tonal(
          onPressed: () {
            Navigator.of(context).pop();
            widget.onNew();
          },
          child: Text(s(Tr.newConversation)),
        ),
      ],
    );
  }
}

/// The judge's marks.
class _Score extends StatelessWidget {
  const _Score({required this.marks, required this.total, required this.s});

  final MateMarks marks;
  final int total;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    return AbrCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 12,
            children: [
              Text(s(Tr.mateScore), style: AbrText.strong),
              Text('$total / 100', style: AbrText.page.copyWith(fontSize: 26)),
            ],
          ),
          const SizedBox(height: 6),
          for (final (label, mark) in [
            (Tr.mateArgument, marks.argument),
            (Tr.mateProof, marks.proof),
            (Tr.mateAnswering, marks.answering),
            (Tr.mateManner, marks.manner),
          ])
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(
                children: [
                  Expanded(flex: 6, child: Text(s(label), style: AbrText.small)),
                  const SizedBox(width: 12),
                  Expanded(
                    flex: 5,
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(4),
                      child: LinearProgressIndicator(
                        value: mark / 10,
                        minHeight: 8,
                        color: abr.brand,
                        backgroundColor: abr.sunk,
                      ),
                    ),
                  ),
                  SizedBox(
                    width: 34,
                    child: Text(
                      '$mark',
                      textAlign: TextAlign.right,
                      style: AbrText.strong.copyWith(fontFeatures: AbrText.tabular),
                    ),
                  ),
                ],
              ),
            ),
          const SizedBox(height: 6),
          Text(s(Tr.mateScoreNote), style: AbrText.small.copyWith(color: abr.muted)),
        ],
      ),
    );
  }
}

import 'package:flutter/material.dart';

import '../../../../data/services/tilora_api_service.dart';
import '../../../../domain/models/coach_turn.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/error_text.dart';
import '../../../core/pieces.dart';
import '../../../core/submit_form.dart';
import '../../home/view_models/app_view_model.dart';
import 'feedback_parts.dart';

/// What came out of a talk: the main mistakes, phrases to take along, and what to do next.
class TalkSummaryPage extends StatefulWidget {
  const TalkSummaryPage({super.key, required this.viewModel, required this.threadId});

  final AppViewModel viewModel;
  final String threadId;

  @override
  State<TalkSummaryPage> createState() => _TalkSummaryPageState();
}

class _TalkSummaryPageState extends State<TalkSummaryPage> {
  TalkSummary? _summary;
  ApiError? _problem;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _problem = null);
    try {
      final summary = await widget.viewModel.api.summarizeTalk(widget.threadId);
      if (!mounted) return;
      setState(() => _summary = summary);
      if (summary.mistakes.isNotEmpty) await widget.viewModel.words.refresh(); // they are there now
    } on ApiException catch (e) {
      if (mounted) setState(() => _problem = e.error);
    }
  }

  @override
  Widget build(BuildContext context) {
    final vm = widget.viewModel;
    final s = AppStrings(vm.uiLang);
    final summary = _summary;
    return AbrPage(
      title: s(Tr.summaryTitle),
      children: [
        if (_problem case final problem?) ...[
          ProblemNote(s(problem.text)),
          const SizedBox(height: 12),
          FilledButton.tonal(onPressed: _load, child: Text(s(Tr.retry))),
        ] else if (summary == null)
          Row(
            children: [
              const SizedBox.square(
                dimension: 18,
                child: CircularProgressIndicator(strokeWidth: 2.5),
              ),
              const SizedBox(width: 12),
              Expanded(child: Text(s(Tr.summaryLoading))),
            ],
          )
        else ...[
          Text(summary.text, style: const TextStyle(fontSize: 17, height: 1.5)),
          SectionTitle(s(Tr.summaryMistakes)),
          if (summary.mistakes.isEmpty)
            Text(s(Tr.summaryNoMistakes), style: TextStyle(color: Abr.of(context).muted))
          else
            AbrCard(
              padding: const EdgeInsets.fromLTRB(18, 10, 10, 10),
              child: Column(
                children: [
                  for (final mistake in summary.mistakes)
                    CorrectionCard(mistake, viewModel: vm, s: s),
                ],
              ),
            ),
          if (summary.phrases.isNotEmpty) ...[
            SectionTitle(s(Tr.summaryPhrases)),
            RowsCard(
              children: [
                for (final (:english, :meaning) in summary.phrases)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(18, 10, 6, 10),
                    child: Row(
                      children: [
                        Expanded(child: EnglishWithMeaning(english, meaning)),
                        KeepWordButton(english, meaning: meaning, viewModel: vm, s: s),
                        ListenButton(english, speaker: vm.speaker, strings: s),
                      ],
                    ),
                  ),
              ],
            ),
          ],
          if (summary.nextStep.isNotEmpty) ...[
            SectionTitle(s(Tr.summaryNext)),
            Text(summary.nextStep),
          ],
        ],
      ],
    );
  }
}

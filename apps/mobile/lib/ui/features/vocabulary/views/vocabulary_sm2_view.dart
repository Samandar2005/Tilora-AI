import 'package:flutter/material.dart';

import '../../../../domain/models/sm2_card.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/tilora_theme.dart';
import '../../home/view_models/app_view_model.dart';

/// Reviewing the word cards that are due today.
class VocabularySm2View extends StatefulWidget {
  const VocabularySm2View({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  State<VocabularySm2View> createState() => _VocabularySm2ViewState();
}

class _VocabularySm2ViewState extends State<VocabularySm2View> {
  bool _revealed = false;

  @override
  Widget build(BuildContext context) {
    final uiLang = widget.viewModel.uiLang;
    final s = AppStrings(uiLang);
    final due = widget.viewModel.dueCards;

    if (due.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(Icons.check_circle, size: 52, color: TiloraTheme.emeraldTeal),
                  const SizedBox(height: 12),
                  Text(
                    s(Tr.reviewDone),
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                      color: TiloraTheme.deepIndigo,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    final card = due.first;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          s(Tr.reviewCount, {'left': due.length, 'total': widget.viewModel.allCards.length}),
          style: const TextStyle(
            fontWeight: FontWeight.w700,
            color: TiloraTheme.deepIndigo,
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              children: [
                Chip(label: Text(s(Tr.ruleNumber, {'n': card.ruleId}))),
                const SizedBox(height: 12),
                Text(
                  card.word,
                  style: const TextStyle(
                    fontSize: 30,
                    fontWeight: FontWeight.w900,
                    color: TiloraTheme.deepIndigo,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  card.ipa,
                  style: const TextStyle(
                    fontSize: 18,
                    color: TiloraTheme.emeraldTeal,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 16),
                if (_revealed) ...[
                  Text(
                    card.meanings[uiLang] ?? '',
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: 10),
                  Text(
                    card.exampleSentence,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      fontStyle: FontStyle.italic,
                      color: TiloraTheme.mutedText,
                    ),
                  ),
                ] else
                  OutlinedButton(
                    onPressed: () => setState(() => _revealed = true),
                    child: Text(s(Tr.showAnswer)),
                  ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        if (_revealed)
          Wrap(
            spacing: 8,
            runSpacing: 8,
            alignment: WrapAlignment.center,
            children: [
              for (final quality in Sm2Quality.values)
                FilledButton(
                  onPressed: () {
                    widget.viewModel.gradeCard(card.id, quality);
                    setState(() => _revealed = false);
                  },
                  style: FilledButton.styleFrom(
                    backgroundColor: quality == Sm2Quality.again
                        ? TiloraTheme.danger
                        : TiloraTheme.deepIndigo,
                  ),
                  child: Text(
                    s(switch (quality) {
                      Sm2Quality.again => Tr.gradeAgain,
                      Sm2Quality.hard => Tr.gradeHard,
                      Sm2Quality.good => Tr.gradeGood,
                      Sm2Quality.easy => Tr.gradeEasy,
                    }),
                  ),
                ),
            ],
          ),
      ],
    );
  }
}

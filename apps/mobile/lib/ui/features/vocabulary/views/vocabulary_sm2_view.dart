import 'package:flutter/material.dart';
import '../../../../domain/models/sm2_card.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/tilora_theme.dart';
import '../../home/view_models/app_view_model.dart';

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
    final s = AppStrings.of(widget.viewModel.uiLang);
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
                    s.allDoneToday,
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
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'SM-2 Queue: ${due.length} / ${widget.viewModel.allCards.length}',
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
                  Chip(label: Text('Rule #${card.ruleId}')),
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
                      card.uzMeaning,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      '"${card.exampleSentence}"',
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontStyle: FontStyle.italic,
                        color: Color(0xFF5A6B82),
                      ),
                    ),
                  ] else
                    OutlinedButton(
                      onPressed: () => setState(() => _revealed = true),
                      child: Text(s.showAnswer),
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
                for (final q in Sm2Quality.values)
                  FilledButton(
                    onPressed: () {
                      widget.viewModel.gradeSm2Card(card.id, q);
                      setState(() => _revealed = false);
                    },
                    style: FilledButton.styleFrom(
                      backgroundColor: q == Sm2Quality.again
                          ? const Color(0xFFC5221F)
                          : TiloraTheme.deepIndigo,
                    ),
                    child: Text(q.name.toUpperCase()),
                  ),
              ],
            ),
        ],
      ),
    );
  }
}

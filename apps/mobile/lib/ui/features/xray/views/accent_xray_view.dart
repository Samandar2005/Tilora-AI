import 'package:flutter/material.dart';

import '../../../../l10n/app_strings.dart';
import '../../../core/tilora_theme.dart';
import '../../home/view_models/app_view_model.dart';

/// The 12 sounds and habits that make an Uzbek accent, and how to change them.
class AccentXRayView extends StatelessWidget {
  const AccentXRayView({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  Widget build(BuildContext context) {
    final uiLang = viewModel.uiLang;
    final s = AppStrings(uiLang);

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          s(Tr.rulesTitle),
          style: const TextStyle(
            fontSize: 18,
            fontWeight: FontWeight.w800,
            color: TiloraTheme.deepIndigo,
          ),
        ),
        Text(s(Tr.worksOffline), style: const TextStyle(color: TiloraTheme.mutedText)),
        const SizedBox(height: 12),
        for (final rule in viewModel.rules)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text(
                          '${rule.id}.',
                          style: const TextStyle(
                            color: TiloraTheme.emeraldTeal,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            rule.titles[uiLang] ?? '',
                            style: const TextStyle(
                              color: TiloraTheme.deepIndigo,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        Chip(
                          label: Text(rule.ipa),
                          visualDensity: VisualDensity.compact,
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(rule.tips[uiLang] ?? ''),
                    const SizedBox(height: 6),
                    Text(
                      rule.examples.join(', '),
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    Text(
                      s(Tr.commonMistake, {'mistake': rule.commonMistakes[uiLang] ?? ''}),
                      style: const TextStyle(fontSize: 13, color: TiloraTheme.mutedText),
                    ),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}

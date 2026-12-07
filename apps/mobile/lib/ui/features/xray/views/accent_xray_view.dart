import 'package:flutter/material.dart';
import '../../../../domain/models/phonetic_rule.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/tilora_theme.dart';
import '../../home/view_models/app_view_model.dart';

class AccentXRayView extends StatelessWidget {
  const AccentXRayView({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  Widget build(BuildContext context) {
    final s = AppStrings.of(viewModel.uiLang);
    final rules = viewModel.rules;
    final traffic10MinMb = viewModel.audioPipeline.estimateTrafficMb(600);

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                      decoration: BoxDecoration(
                        color: TiloraTheme.emeraldTeal,
                        borderRadius: BorderRadius.circular(99),
                      ),
                      child: Text(
                        s.offlineReadyBadge,
                        style: const TextStyle(
                          color: TiloraTheme.pureWhite,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    const Spacer(),
                    SegmentedButton<AccentTarget>(
                      segments: const [
                        ButtonSegment(value: AccentTarget.us, label: Text('US')),
                        ButtonSegment(value: AccentTarget.uk, label: Text('UK')),
                      ],
                      selected: {viewModel.targetAccent},
                      onSelectionChanged: (sel) => viewModel.setAccentTarget(sel.first),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Text(
                  s.slogan,
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                        color: TiloraTheme.deepIndigo,
                        fontWeight: FontWeight.w800,
                      ),
                ),
                const SizedBox(height: 6),
                Text(
                  '10 daqiqa suhbat trafiki: ~${traffic10MinMb.toStringAsFixed(2)} MB (< 3 MB)',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: const Color(0xFF5A6B82),
                      ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        for (final rule in rules)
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
                          '#${rule.id}',
                          style: const TextStyle(
                            color: TiloraTheme.emeraldTeal,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            rule.titles[viewModel.uiLang] ?? '',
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
                    Text(rule.tips[viewModel.uiLang] ?? ''),
                    const SizedBox(height: 6),
                    Text(
                      '${rule.examples.join(' • ')}  (${rule.commonMistakeUz})',
                      style: const TextStyle(
                        fontSize: 12,
                        color: Color(0xFF5A6B82),
                      ),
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

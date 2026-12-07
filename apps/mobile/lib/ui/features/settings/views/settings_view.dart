import 'package:flutter/material.dart';
import '../../../../domain/models/phonetic_rule.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/tilora_theme.dart';
import '../../home/view_models/app_view_model.dart';

class SettingsView extends StatelessWidget {
  const SettingsView({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  Widget build(BuildContext context) {
    final s = AppStrings.of(viewModel.uiLang);

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  '4 Alifbo & Til',
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    color: TiloraTheme.deepIndigo,
                  ),
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  children: [
                    for (final lang in UiLang.values)
                      ChoiceChip(
                        label: Text(lang.label),
                        selected: viewModel.uiLang == lang,
                        onSelected: (_) => viewModel.setUiLang(lang),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: SwitchListTile(
            title: const Text('RNNoise Shovqin Filtri'),
            subtitle: const Text('3G/4G va shovqinli muhit uchun lokal audio tozalash'),
            value: viewModel.audioPipeline.rnNoiseEnabled,
            onChanged: viewModel.toggleRnNoise,
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Tilora Pro & Store Sync',
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    color: TiloraTheme.deepIndigo,
                  ),
                ),
                const SizedBox(height: 6),
                Text(s.storeCompliantNote),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

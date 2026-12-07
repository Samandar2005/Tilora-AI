import 'package:flutter/material.dart';
import '../../../../domain/models/phonetic_rule.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/tilora_theme.dart';
import '../../home/view_models/app_view_model.dart';

class SettingsView extends StatefulWidget {
  const SettingsView({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  State<SettingsView> createState() => _SettingsViewState();
}

class _SettingsViewState extends State<SettingsView> {
  late final TextEditingController _urlController;

  @override
  void initState() {
    super.initState();
    _urlController = TextEditingController(text: widget.viewModel.apiService.baseUrl);
  }

  @override
  void dispose() {
    _urlController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final vm = widget.viewModel;
    final s = AppStrings.of(vm.uiLang);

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
                        selected: vm.uiLang == lang,
                        onSelected: (_) => vm.setUiLang(lang),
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
            value: vm.audioPipeline.rnNoiseEnabled,
            onChanged: vm.toggleRnNoise,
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
                  'Backend API Server (Sinov uchun)',
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    color: TiloraTheme.deepIndigo,
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _urlController,
                  decoration: const InputDecoration(
                    border: OutlineInputBorder(),
                    isDense: true,
                    labelText: 'API URL (Emulator: 10.0.2.2:3000 | Web: 127.0.0.1:3000)',
                  ),
                  onChanged: vm.updateApiBaseUrl,
                ),
                const SizedBox(height: 10),
                FilledButton(
                  onPressed: vm.checkingApi
                      ? null
                      : () {
                          vm.updateApiBaseUrl(_urlController.text);
                          vm.checkApiConnection();
                        },
                  style: FilledButton.styleFrom(backgroundColor: TiloraTheme.emeraldTeal),
                  child: Text(vm.checkingApi ? 'Tekshirilmoqda...' : 'Serverga Ulanishni Tekshirish'),
                ),
                if (vm.apiHealth != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    'Ulandi! Bot: ${vm.apiHealth!.bot} | AI: ${vm.apiHealth!.activeProviders.join(", ")}',
                    style: const TextStyle(color: Color(0xFF137333), fontWeight: FontWeight.w600),
                  ),
                ],
                if (vm.apiError != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    vm.apiError!,
                    style: const TextStyle(color: Color(0xFFC5221F), fontSize: 12),
                  ),
                ],
              ],
            ),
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

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import 'config/api_address.dart';
import 'data/local_store.dart';
import 'data/services/tilora_api_service.dart';
import 'data/services/token_store.dart';
import 'data/services/voice_player.dart';
import 'data/services/voice_recorder.dart';
import 'domain/models/phonetic_rule.dart';
import 'l10n/app_strings.dart';
import 'ui/core/tilora_theme.dart';
import 'ui/features/coach/views/live_coach_view.dart';
import 'ui/features/drills/views/drills_exam_view.dart';
import 'ui/features/home/view_models/app_view_model.dart';
import 'ui/features/settings/views/settings_view.dart';
import 'ui/features/vocabulary/views/vocabulary_sm2_view.dart';
import 'ui/features/xray/views/accent_xray_view.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final viewModel = AppViewModel(
    store: await LocalStore.open(),
    api: TiloraApiService(baseUrl: ApiAddress.current()),
    tokens: const TokenStore(),
    recorder: MicrophoneRecorder(),
    player: SpeakerPlayer(),
  );
  unawaited(viewModel.session.restore());
  runApp(TiloraMobileApp(viewModel: viewModel));
}

class TiloraMobileApp extends StatefulWidget {
  const TiloraMobileApp({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  State<TiloraMobileApp> createState() => _TiloraMobileAppState();
}

class _TiloraMobileAppState extends State<TiloraMobileApp> {
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(
      onHide: () => unawaited(widget.viewModel.coach.leave()),
    );
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final viewModel = widget.viewModel;
    return ListenableBuilder(
      listenable: viewModel,
      builder: (context, _) {
        final s = AppStrings(viewModel.uiLang);
        return MaterialApp(
          title: 'Tilora AI',
          debugShowCheckedModeBanner: false,
          theme: TiloraTheme.build(),
          // For the texts Flutter itself shows, such as "Copy" and "Paste"
          locale: switch (viewModel.uiLang) {
            UiLang.uzLatn || UiLang.uzCyrl => const Locale('uz'),
            UiLang.ru => const Locale('ru'),
            UiLang.en => const Locale('en'),
          },
          supportedLocales: const [Locale('uz'), Locale('ru'), Locale('en')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: Scaffold(
            appBar: AppBar(
              title: const Text(
                'Tilora AI',
                style: TextStyle(fontWeight: FontWeight.w800),
              ),
              actions: [
                PopupMenuButton<UiLang>(
                  tooltip: s(Tr.language),
                  initialValue: viewModel.uiLang,
                  onSelected: viewModel.setUiLang,
                  itemBuilder: (context) => [
                    for (final lang in UiLang.values)
                      PopupMenuItem(value: lang, child: Text(lang.label)),
                  ],
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                    child: Row(
                      children: [
                        Text(viewModel.uiLang.label),
                        const Icon(Icons.arrow_drop_down),
                      ],
                    ),
                  ),
                ),
              ],
            ),
            body: switch (viewModel.selectedTab) {
              AppViewModel.talkTab => LiveCoachView(viewModel: viewModel),
              1 => AccentXRayView(viewModel: viewModel),
              2 => DrillsExamView(viewModel: viewModel),
              3 => VocabularySm2View(viewModel: viewModel),
              _ => SettingsView(viewModel: viewModel),
            },
            bottomNavigationBar: NavigationBar(
              selectedIndex: viewModel.selectedTab,
              onDestinationSelected: viewModel.setTab,
              destinations: [
                NavigationDestination(icon: const Icon(Icons.mic), label: s(Tr.tabTalk)),
                NavigationDestination(icon: const Icon(Icons.graphic_eq), label: s(Tr.tabRules)),
                NavigationDestination(
                  icon: const Icon(Icons.timer_outlined),
                  label: s(Tr.tabDrills),
                ),
                NavigationDestination(
                  icon: const Icon(Icons.style_outlined),
                  label: s(Tr.tabWords),
                ),
                NavigationDestination(
                  icon: const Icon(Icons.settings_outlined),
                  label: s(Tr.tabSettings),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

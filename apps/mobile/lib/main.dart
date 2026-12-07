import 'package:flutter/material.dart';
import 'data/repositories/offline_cache_repository.dart';
import 'data/services/audio_pipeline_service.dart';
import 'l10n/app_strings.dart';
import 'ui/core/tilora_theme.dart';
import 'ui/features/coach/views/live_coach_view.dart';
import 'ui/features/drills/views/drills_exam_view.dart';
import 'ui/features/home/view_models/app_view_model.dart';
import 'ui/features/settings/views/settings_view.dart';
import 'ui/features/vocabulary/views/vocabulary_sm2_view.dart';
import 'ui/features/xray/views/accent_xray_view.dart';

void main() {
  final viewModel = AppViewModel(
    cacheRepo: OfflineCacheRepository(),
    audioPipeline: AudioPipelineService(),
  );
  runApp(TiloraMobileApp(viewModel: viewModel));
}

class TiloraMobileApp extends StatelessWidget {
  const TiloraMobileApp({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: viewModel,
      builder: (context, _) {
        final s = AppStrings.of(viewModel.uiLang);
        final pages = [
          LiveCoachView(viewModel: viewModel),
          AccentXRayView(viewModel: viewModel),
          DrillsExamView(viewModel: viewModel),
          VocabularySm2View(viewModel: viewModel),
          SettingsView(viewModel: viewModel),
        ];

        return MaterialApp(
          title: 'Tilora AI',
          debugShowCheckedModeBanner: false,
          theme: TiloraTheme.build(),
          home: Scaffold(
            appBar: AppBar(
              title: const Text(
                'Tilora AI',
                style: TextStyle(fontWeight: FontWeight.w800),
              ),
              actions: [
                Padding(
                  padding: const EdgeInsets.only(right: 12),
                  child: Chip(
                    label: Text(viewModel.uiLang.label),
                    visualDensity: VisualDensity.compact,
                  ),
                ),
              ],
            ),
            body: pages[viewModel.selectedTab],
            bottomNavigationBar: NavigationBar(
              selectedIndex: viewModel.selectedTab,
              onDestinationSelected: viewModel.setTab,
              destinations: [
                NavigationDestination(
                  icon: const Icon(Icons.mic),
                  label: s.tabLiveCoach,
                ),
                NavigationDestination(
                  icon: const Icon(Icons.graphic_eq),
                  label: s.tabPhonetics,
                ),
                NavigationDestination(
                  icon: const Icon(Icons.timer_outlined),
                  label: s.tabDrills,
                ),
                NavigationDestination(
                  icon: const Icon(Icons.style_outlined),
                  label: s.tabVocab,
                ),
                NavigationDestination(
                  icon: const Icon(Icons.settings_outlined),
                  label: s.tabSettings,
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

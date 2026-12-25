import 'package:flutter/material.dart';

import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/abr_icon.dart';
import '../../../core/pieces.dart';
import '../view_models/app_view_model.dart';

/// The five parts of the app, on a bar that floats over the page.
class AbrTabBar extends StatelessWidget {
  const AbrTabBar({super.key, required this.viewModel, required this.s});

  final AppViewModel viewModel;
  final AppStrings s;

  static const Map<AppTab, (Tr, AbrIcons)> _parts = {
    AppTab.today: (Tr.tabToday, AbrIcons.today),
    AppTab.talk: (Tr.tabTalk, AbrIcons.talk),
    AppTab.words: (Tr.tabWords, AbrIcons.words),
    AppTab.sounds: (Tr.tabSounds, AbrIcons.sound),
    AppTab.scenes: (Tr.tabScenes, AbrIcons.scenes),
  };

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final at = viewModel.tab.index;
    return DecoratedBox(
      // What scrolls below the bar fades out before it gets there
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [abr.bg.withValues(alpha: 0), abr.bg],
          stops: const [0, 0.6],
        ),
      ),
      child: SafeArea(
        top: false,
        minimum: const EdgeInsets.only(bottom: 8),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(10, 14, 10, 0),
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: abr.surface,
              borderRadius: BorderRadius.circular(22),
              border: Border.all(color: abr.line),
              boxShadow: const [
                BoxShadow(
                  color: Color(0x6B0A1046),
                  blurRadius: 34,
                  spreadRadius: -14,
                  offset: Offset(0, 16),
                ),
              ],
            ),
            child: Material(
              type: MaterialType.transparency,
              child: Stack(
                children: [
                  Positioned(
                    left: 0,
                    right: 0,
                    top: 6,
                    child: AnimatedAlign(
                      alignment: Alignment(at / 2 - 1, 0),
                      duration: motion(context, 420),
                      curve: Curves.easeOutBack,
                      child: FractionallySizedBox(
                        widthFactor: 0.2,
                        child: Center(
                          child: Container(
                            width: 56,
                            height: 31,
                            decoration: BoxDecoration(
                              color: abr.brandSoft,
                              borderRadius: BorderRadius.circular(16),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                  Row(
                    children: [
                      for (final MapEntry(key: tab, value: (label, icon)) in _parts.entries)
                        Expanded(
                          child: Semantics(
                            button: true,
                            selected: tab == viewModel.tab,
                            child: InkWell(
                              onTap: () => viewModel.setTab(tab),
                              borderRadius: BorderRadius.circular(18),
                              child: Padding(
                                padding: const EdgeInsets.fromLTRB(2, 9, 2, 8),
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    AbrIcon(
                                      icon,
                                      size: 24,
                                      color: tab == viewModel.tab ? abr.brandText : abr.muted,
                                    ),
                                    const SizedBox(height: 4),
                                    FittedBox(
                                      fit: BoxFit.scaleDown,
                                      child: Text(
                                        s(label),
                                        maxLines: 1,
                                        style: TextStyle(
                                          fontSize: 11.5,
                                          height: 1.25,
                                          fontWeight: FontWeight.w600,
                                          color: tab == viewModel.tab ? abr.brandText : abr.muted,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

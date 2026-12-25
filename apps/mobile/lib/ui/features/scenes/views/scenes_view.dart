import 'package:flutter/material.dart';

import '../../../../domain/models/practice_drills.dart';
import '../../../../domain/models/scene.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/abr_icon.dart';
import '../../../core/pieces.dart';
import '../../home/view_models/app_view_model.dart';
import 'drill_page.dart';
import 'scene_room.dart';

/// Role-plays before the real conversation, and exam tasks that work without internet.
class ScenesView extends StatelessWidget {
  const ScenesView({super.key, required this.viewModel, this.accountButton});

  final AppViewModel viewModel;
  final Widget? accountButton;

  @override
  Widget build(BuildContext context) {
    final s = AppStrings(viewModel.uiLang);
    final hub = viewModel.hub;
    return ListenableBuilder(
      listenable: hub,
      builder: (context, _) => AbrPage(
        title: s(Tr.tabScenes),
        subtitle: Text(
          s(Tr.scenesHint),
          style: AbrText.small.copyWith(color: Abr.of(context).muted),
        ),
        trailing: accountButton,
        onRefresh: viewModel.isSignedIn ? hub.refreshScenes : null,
        children: [
          for (final (title, scenes) in [
            (Tr.ownScenes, hub.ownScenes),
            for (final (group, title) in [
              (SceneGroup.dispatch, Tr.groupDispatch),
              (SceneGroup.visa, Tr.groupVisa),
              (SceneGroup.other, Tr.groupOther),
            ])
              (
                title,
                [
                  for (final scene in hub.scenes)
                    if (scene.group == group) scene,
                ],
              ),
          ])
            if (scenes.isNotEmpty) ...[
              SectionTitle(s(title)),
              _SceneStrip(scenes: scenes, viewModel: viewModel, s: s),
            ],
          SectionTitle(s(Tr.drillsTitle)),
          RowsCard(
            children: [
              for (final drill in viewModel.drills)
                LinkRow(
                  picture: Thing(drill.type.thing),
                  title: s(drill.type.text),
                  text: drill.title,
                  onTap: () =>
                      openPage<void>(context, DrillPage(viewModel: viewModel, drill: drill)),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

extension DrillLook on DrillType {
  Tr get text => switch (this) {
    DrillType.dtmPicture => Tr.drillPicture,
    DrillType.ieltsCueCard => Tr.drillCueCard,
    DrillType.shadowing => Tr.drillShadowing,
  };

  String get thing => switch (this) {
    DrillType.dtmPicture => 'frames',
    DrillType.ieltsCueCard => 'cue',
    DrillType.shadowing => 'headset',
  };
}

/// Cards to swipe through. They reach to the edges of the screen, so it shows that there are more.
class _SceneStrip extends StatelessWidget {
  const _SceneStrip({required this.scenes, required this.viewModel, required this.s});

  final List<Scene> scenes;
  final AppViewModel viewModel;
  final AppStrings s;

  static const double _cardWidth = 256;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      // Two lines of the title and three of the text, however large the letters are
      height: 190 + MediaQuery.textScalerOf(context).scale(112),
      child: OverflowBox(
        maxWidth: MediaQuery.sizeOf(context).width,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          clipBehavior: Clip.none,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          itemCount: scenes.length,
          separatorBuilder: (_, _) => const SizedBox(width: 12),
          itemBuilder: (context, index) => _card(context, scenes[index]),
        ),
      ),
    );
  }

  Widget _card(BuildContext context, Scene scene) {
    final lang = viewModel.uiLang;
    final isLocked = !viewModel.canPlay(scene);
    return SizedBox(
      width: _cardWidth,
      child: AbrCard(
        padding: EdgeInsets.zero,
        radius: 24,
        onTap: () => openScene(context, viewModel, scene),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Stack(
              children: [
                ThingWindow(
                  height: 150,
                  radius: 0,
                  hasBand: true,
                  child: Opacity(opacity: isLocked ? 0.55 : 1, child: Thing(scene.thing)),
                ),
                Positioned(left: 12, top: 12, child: _Badge(text: scene.level)),
                if (isLocked)
                  const Positioned(
                    right: 12,
                    top: 12,
                    child: _Badge(text: 'Pro', icon: AbrIcons.lock),
                  ),
              ],
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      scene.titles[lang] ?? '',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: AbrText.strong,
                    ),
                    const SizedBox(height: 4),
                    Flexible(
                      child: Text(
                        scene.descriptions[lang] ?? '',
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        style: AbrText.small.copyWith(color: Abr.of(context).muted),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Opens the room of a scene, or says that it is part of the Pro plan.
void openScene(BuildContext context, AppViewModel viewModel, Scene scene) {
  if (viewModel.canPlay(scene)) {
    openPage<void>(
      context,
      SceneRoom(viewModel: viewModel, scene: scene),
    ).then((_) => viewModel.refreshToday());
    return;
  }
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(AppStrings(viewModel.uiLang)(Tr.onlyPro))));
}

class _Badge extends StatelessWidget {
  const _Badge({required this.text, this.icon});

  final String text;
  final AbrIcons? icon;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
    decoration: BoxDecoration(
      color: const Color(0x52060C3C),
      borderRadius: BorderRadius.circular(9),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (icon case final icon?) ...[
          AbrIcon(icon, size: 14, color: Colors.white),
          const SizedBox(width: 4),
        ],
        Text(
          text,
          style: const TextStyle(
            fontSize: 13,
            height: 1.2,
            fontWeight: FontWeight.w600,
            color: Colors.white,
          ),
        ),
      ],
    ),
  );
}

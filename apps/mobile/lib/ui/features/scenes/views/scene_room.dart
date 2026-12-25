import 'package:flutter/material.dart';

import '../../../../domain/models/scene.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/abr_icon.dart';
import '../../../core/pieces.dart';
import '../../../core/speaking_parts.dart';
import '../../coach/views/talk_summary_page.dart';
import '../../home/view_models/app_view_model.dart';
import '../view_models/scene_view_model.dart';

/// One role-play: what it is about, its goals, and the talk itself.
class SceneRoom extends StatefulWidget {
  const SceneRoom({super.key, required this.viewModel, required this.scene});

  final AppViewModel viewModel;
  final Scene scene;

  @override
  State<SceneRoom> createState() => _SceneRoomState();
}

class _SceneRoomState extends State<SceneRoom> {
  late final SceneViewModel _talk = widget.viewModel.playScene(widget.scene);
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(onHide: _talk.leave);
    _talk.open();
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    _talk.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final vm = widget.viewModel;
    final lang = vm.uiLang;
    final s = AppStrings(lang);
    final scene = widget.scene;
    final abr = Abr.of(context);
    return SafeArea(
      bottom: false,
      child: ListenableBuilder(
        listenable: _talk,
        builder: (context, _) {
          final threadId = _talk.threadId;
          return Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(6, 6, 8, 4),
                child: Row(
                  children: [
                    const AbrBackButton(),
                    Expanded(
                      child: Semantics(
                        header: true,
                        child: Text(
                          scene.titles[lang] ?? '',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AbrText.title,
                        ),
                      ),
                    ),
                    if (_talk.isUnderWay && threadId != null)
                      TextButton(
                        onPressed: _talk.isReady
                            ? () => openPage<void>(
                                context,
                                TalkSummaryPage(viewModel: vm, threadId: threadId),
                              )
                            : null,
                        child: Text(s(Tr.talkFinish)),
                      ),
                    if (_talk.isUnderWay)
                      IconButton(
                        onPressed: _talk.isReady ? _talk.startAgain : null,
                        tooltip: s(Tr.sceneAgain),
                        color: abr.muted,
                        icon: const AbrIcon(AbrIcons.refresh),
                      ),
                  ],
                ),
              ),
              Expanded(
                child: ListView(
                  reverse: true,
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                  children: [
                    if (_talk.pendingText case final text?)
                      LearnerBubble(child: Text(text, style: AbrText.english(18.5))),
                    if (_talk.isOpening && _talk.lines.isEmpty)
                      const Center(child: CircularProgressIndicator()),
                    for (final (index, line) in _talk.lines.indexed.toList().reversed)
                      if (line.fromLearner)
                        LearnerBubble(child: Text(line.text, style: AbrText.english(18.5)))
                      else
                        PartnerLine(
                          key: ValueKey('$index ${line.text}'),
                          line.text,
                          isLatest: index == _talk.lines.length - 1,
                          listen: ListenButton(
                            line.text,
                            speaker: vm.speaker,
                            strings: s,
                            voice: scene.voice,
                          ),
                        ),
                    if (!_talk.isUnderWay) _Task(scene: scene, viewModel: vm, s: s),
                  ],
                ),
              ),
              if (_talk.isUnderWay && scene.goals.isNotEmpty)
                _NextGoal(talk: _talk, viewModel: vm, s: s),
              SpeakingDock(viewModel: _talk, strings: s),
            ],
          );
        },
      ),
    );
  }
}

/// What to know before the first word: the situation, the goals, and phrases that help.
class _Task extends StatelessWidget {
  const _Task({required this.scene, required this.viewModel, required this.s});

  final Scene scene;
  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final lang = viewModel.uiLang;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: AbrCard(
        padding: EdgeInsets.zero,
        radius: 24,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ThingWindow(height: 132, radius: 0, hasBand: true, child: Thing(scene.thing)),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 14, 18, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(scene.descriptions[lang] ?? ''),
                  if (scene.goals.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    Text(
                      s(Tr.sceneGoals),
                      style: AbrText.small.copyWith(fontWeight: FontWeight.w600, color: abr.muted),
                    ),
                    for (final goal in scene.goals)
                      Padding(
                        padding: const EdgeInsets.only(top: 9),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Container(
                              width: 22,
                              height: 22,
                              decoration: BoxDecoration(
                                border: Border.all(color: abr.line, width: 2),
                                borderRadius: BorderRadius.circular(7),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(child: Text(goal.text[lang] ?? '')),
                          ],
                        ),
                      ),
                  ],
                ],
              ),
            ),
            if (scene.phrases.isNotEmpty)
              Theme(
                // The tile draws lines of its own around what it opens
                data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
                child: ExpansionTile(
                  tilePadding: const EdgeInsets.symmetric(horizontal: 18),
                  childrenPadding: const EdgeInsets.fromLTRB(18, 0, 6, 10),
                  iconColor: abr.muted,
                  collapsedIconColor: abr.muted,
                  title: Text(s(Tr.scenePhrases), style: AbrText.strong),
                  children: [
                    for (final (:english, :meaning) in scene.phrases)
                      Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(english, style: AbrText.english(18)),
                                Text(
                                  meaning[lang] ?? '',
                                  style: AbrText.small.copyWith(color: abr.muted),
                                ),
                              ],
                            ),
                          ),
                          ListenButton(english, speaker: viewModel.speaker, strings: s),
                        ],
                      ),
                  ],
                ),
              )
            else
              const SizedBox(height: 8),
          ],
        ),
      ),
    );
  }
}

/// The goal to work on now, right above the microphone.
class _NextGoal extends StatelessWidget {
  const _NextGoal({required this.talk, required this.viewModel, required this.s});

  final SceneViewModel talk;
  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final goals = talk.scene.goals;
    final next = goals.where((goal) => !talk.isDone(goal.id)).firstOrNull;
    return Semantics(
      liveRegion: true,
      child: Container(
        margin: const EdgeInsets.fromLTRB(16, 0, 16, 8),
        padding: const EdgeInsets.fromLTRB(14, 9, 14, 10),
        decoration: BoxDecoration(
          color: next == null ? abr.strongSoft : abr.brandSoft,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    next == null
                        ? s(Tr.goalsReached, {'n': talk.goalsReached, 'of': goals.length})
                        : s(Tr.goalNext),
                    style: TextStyle(fontSize: 12.5, height: 1.3, color: abr.muted),
                  ),
                  Text(
                    next == null ? s(Tr.goalsAll) : (next.text[viewModel.uiLang] ?? ''),
                    style: const TextStyle(fontSize: 15, height: 1.35),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            for (final goal in goals)
              Container(
                width: 14,
                height: 5,
                margin: const EdgeInsets.only(left: 3),
                decoration: BoxDecoration(
                  color: talk.isDone(goal.id) ? abr.brand : abr.line,
                  borderRadius: BorderRadius.circular(3),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

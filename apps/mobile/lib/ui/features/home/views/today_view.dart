import 'package:flutter/material.dart';

import '../../../../domain/models/review_card.dart';
import '../../../../domain/models/today.dart';
import '../../../../domain/use_cases/tashkent_day.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/abr_icon.dart';
import '../../../core/pieces.dart';
import '../../../core/silk.dart';
import '../../auth/view_models/session_view_model.dart';
import '../../auth/views/sign_in_view.dart';
import '../../homework/homework_page.dart';
import '../../mate/mate_page.dart';
import '../../scenes/views/scenes_view.dart';
import '../../sounds/sounds_view.dart';
import '../../words/views/card_review_page.dart';
import '../view_models/app_view_model.dart';

/// The first page: what to do today. Before that, signing in.
class TodayView extends StatelessWidget {
  const TodayView({super.key, required this.viewModel, this.accountButton});

  final AppViewModel viewModel;
  final Widget? accountButton;

  @override
  Widget build(BuildContext context) => switch (viewModel.session.status) {
    SessionStatus.restoring => _Welcome(viewModel: viewModel),
    SessionStatus.signedOut => SignInView(viewModel: viewModel),
    SessionStatus.signedIn => _Today(viewModel: viewModel, accountButton: accountButton),
    SessionStatus.unreachable || SessionStatus.notConfigured => _WithoutServer(
      viewModel: viewModel,
      accountButton: accountButton,
    ),
  };
}

class _Welcome extends StatelessWidget {
  const _Welcome({required this.viewModel});

  final AppViewModel viewModel;

  @override
  Widget build(BuildContext context) => Center(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        const BrandMark(size: 64),
        const SizedBox(height: 16),
        Text(
          AppStrings(viewModel.uiLang)(Tr.slogan),
          textAlign: TextAlign.center,
          style: TextStyle(color: Abr.of(context).muted),
        ),
      ],
    ),
  );
}

/// The part of the partner's last line the learner has to answer.
String openQuestion(String line) {
  final sentences = [
    for (final match in RegExp(r'[^.!?]+[.!?]+').allMatches(line)) match.group(0)!.trim(),
  ];
  if (sentences.isEmpty) return line.trim();
  return sentences.lastWhere((sentence) => sentence.endsWith('?'), orElse: () => sentences.last);
}

class _Today extends StatelessWidget {
  const _Today({required this.viewModel, this.accountButton});

  final AppViewModel viewModel;
  final Widget? accountButton;

  @override
  Widget build(BuildContext context) {
    final vm = viewModel;
    final s = AppStrings(vm.uiLang);
    final abr = Abr.of(context);
    return ListenableBuilder(
      listenable: Listenable.merge([vm.hub, vm.words, vm.coach]),
      builder: (context, _) {
        final user = vm.session.user;
        if (user == null) return const SizedBox.shrink();
        final homework = vm.hub.homework;
        final plan = vm.hub.plan;
        final level = user.level;
        return AbrPage(
          title: s(Tr.hello, {'name': user.displayName.split(' ').first}),
          subtitle: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              AbrIcon(AbrIcons.flame, size: 17, color: abr.muted),
              const SizedBox(width: 5),
              Flexible(
                child: Text(
                  user.streak > 0 ? s(Tr.streak, {'n': user.streak}) : s(Tr.streakNone),
                  style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: abr.muted),
                ),
              ),
            ],
          ),
          trailing: accountButton,
          onRefresh: vm.refreshToday,
          children: [
            if (vm.newerApp case final link?) ...[
              RowsCard(
                children: [
                  LinkRow(
                    title: s(Tr.newerApp),
                    text: s(Tr.newerAppAbout),
                    onTap: () => vm.openLink(link),
                  ),
                ],
              ),
              const SizedBox(height: 14),
            ],
            _Hero(viewModel: vm, s: s),
            const SizedBox(height: 14),
            RowsCard(
              children: [
                LinkRow(
                  picture: const Thing('piyola'),
                  title: s(Tr.mateTitle),
                  text: s(Tr.mateSub),
                  onTap: () => openPage<void>(context, MatePage(viewModel: vm)),
                ),
              ],
            ),
            if (homework.isNotEmpty) ...[
              SectionTitle(s(Tr.homeworkTitle)),
              RowsCard(children: [for (final item in homework) _homeworkRow(context, item, s)]),
            ],
            SectionTitle(s(Tr.planTitle)),
            if (plan == null)
              Container(
                height: 230,
                decoration: BoxDecoration(color: abr.sunk, borderRadius: BorderRadius.circular(20)),
              )
            else
              RowsCard(children: [for (final step in plan) _planRow(context, step, s)]),
            const SizedBox(height: 16),
            AbrCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Wrap(
                    alignment: WrapAlignment.spaceBetween,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    spacing: 12,
                    children: [
                      Text(s(Tr.levelTitle), style: AbrText.title),
                      Text(
                        level.next.isEmpty
                            ? s(Tr.levelMax)
                            : s(Tr.levelNext, {'level': level.next, 'n': level.pointsToNext}),
                        style: AbrText.small.copyWith(color: abr.muted),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  LevelScale(level),
                ],
              ),
            ),
          ],
        );
      },
    );
  }

  Widget _homeworkRow(BuildContext context, Homework item, AppStrings s) {
    final vm = viewModel;
    final when = item.isLate
        ? s(Tr.homeworkLate)
        : s(Tr.homeworkDue, {'day': dayName(item.dueDate, vm.uiLang)});
    return LinkRow(
      picture: switch (item.kind) {
        HomeworkKind.speak => const Thing('mic'),
        HomeworkKind.scene => Thing(vm.hub.sceneOf(item.slug)?.thing ?? 'bubbles'),
        HomeworkKind.sound => SoundThing(item.ruleId ?? 1),
        HomeworkKind.words => const Thing('deck'),
        HomeworkKind.exam => Thing(item.isIelts ? 'headset' : 'diploma'),
      },
      title: item.title,
      text: '$when\n${item.teacherName}',
      trailing: item.score == null ? null : ScoreMark(item.score!),
      isDone: item.score != null && !item.isOpen,
      onTap: () => _openHomework(context, item),
    );
  }

  Future<void> _openHomework(BuildContext context, Homework item) async {
    final vm = viewModel;
    switch (item.kind) {
      case HomeworkKind.speak:
        await openPage<void>(context, HomeworkPage(viewModel: vm, homework: item));
      case HomeworkKind.scene:
        final scene = vm.hub.sceneOf(item.slug);
        if (scene == null) return vm.setTab(AppTab.scenes);
        return openScene(context, vm, scene);
      case HomeworkKind.sound:
        await _openSound(context, item.ruleId ?? 1);
      case HomeworkKind.words:
        final wanted = {for (final word in item.words) word.toLowerCase()};
        final cards = [
          for (final word in vm.words.words)
            if (wanted.contains(word.word.toLowerCase())) word,
        ];
        final due = [
          for (final word in vm.words.dueWords)
            if (cards.contains(word)) word,
        ];
        if (cards.isEmpty) return vm.setTab(AppTab.words);
        await _review(context, due.isEmpty ? cards : due);
      case HomeworkKind.exam:
        return _tellElsewhere(context);
    }
    await vm.refreshToday();
  }

  Widget _planRow(BuildContext context, PlanStep step, AppStrings s) {
    final vm = viewModel;
    final rule = vm.rules.where((rule) => rule.id == step.ruleId).firstOrNull;
    final (
      Widget picture,
      Tr title,
      String todo,
      Tr done,
      VoidCallback onTap,
    ) = switch (step.kind) {
      PlanKind.level => (
        const Thing('scales'),
        Tr.planLevel,
        s(Tr.onWeb),
        Tr.planLevelDone,
        () => _tellElsewhere(context),
      ),
      PlanKind.mistakes => (
        const Thing('notebook'),
        Tr.planMistakes,
        s(Tr.planMistakesTodo, {'n': step.count}),
        Tr.planMistakesDone,
        () => _review(context, vm.words.dueMistakes.take(15).toList()),
      ),
      PlanKind.words => (
        const Thing('deck'),
        Tr.planWords,
        s(Tr.planWordsTodo, {
          'n': vm.words.dueWords.isEmpty ? step.count : vm.words.dueWords.length,
        }),
        Tr.planWordsDone,
        () => _review(context, vm.words.dueWords),
      ),
      PlanKind.sound => (
        SoundThing(step.ruleId ?? 1),
        Tr.planSound,
        rule == null
            ? s(Tr.planSoundTodo)
            : s(Tr.planSoundWeak, {'sound': soundName(rule.titles[vm.uiLang] ?? '')}),
        Tr.planSoundDone,
        () => _openSound(context, step.ruleId ?? 1).then((_) => vm.refreshToday()),
      ),
      PlanKind.talk => (
        const Thing('bubbles'),
        Tr.planTalk,
        s(Tr.planTalkTodo),
        Tr.planTalkDone,
        () => vm.setTab(AppTab.talk),
      ),
      PlanKind.exam => (
        Thing(step.isIelts ? 'headset' : 'diploma'),
        Tr.planExam,
        s(Tr.onWeb),
        Tr.planExamDone,
        () => _tellElsewhere(context),
      ),
    };
    return LinkRow(
      picture: picture,
      title: s(title),
      text: step.done ? s(done) : todo,
      isDone: step.done,
      onTap: onTap,
    );
  }

  Future<void> _review(BuildContext context, List<ReviewCard> cards) async {
    if (cards.isEmpty) return viewModel.setTab(AppTab.words);
    await openPage<void>(context, CardReviewPage(viewModel: viewModel, cards: cards));
    await viewModel.refreshToday();
  }

  Future<void> _openSound(BuildContext context, int ruleId) async {
    final rule = viewModel.rules.where((rule) => rule.id == ruleId).firstOrNull;
    if (rule == null) return viewModel.setTab(AppTab.sounds);
    await openPage<void>(context, SoundPage(viewModel: viewModel, rule: rule));
  }

  void _tellElsewhere(BuildContext context) => ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(AppStrings(viewModel.uiLang)(Tr.onlyOnWeb))));
}

/// The way into the conversation. The ribbon passes in front of the card, as wide as the screen.
class _Hero extends StatelessWidget {
  const _Hero({required this.viewModel, required this.s});

  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    const shape = BorderRadius.all(Radius.circular(26));
    final line = viewModel.coach.turns.lastOrNull?.partnerReply ?? '';
    return Stack(
      clipBehavior: Clip.none,
      children: [
        const Positioned.fill(
          child: DecoratedBox(
            decoration: BoxDecoration(
              borderRadius: shape,
              gradient: RadialGradient(
                center: Alignment(0.56, -1),
                radius: 1.3,
                colors: [Color(0xFF3A52EA), Color(0xFF1E32B4), Color(0xFF131F7C)],
                stops: [0, 0.46, 1],
              ),
            ),
          ),
        ),
        const Positioned(
          left: -16,
          right: -16,
          top: -30,
          height: 246,
          child: Silk(SilkPose.ribbon),
        ),
        Material(
          type: MaterialType.transparency,
          child: InkWell(
            borderRadius: shape,
            onTap: () => viewModel.setTab(AppTab.talk),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(18, 172, 18, 18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (line.isNotEmpty) ...[
                    Text(
                      s(Tr.heroResume),
                      style: const TextStyle(fontSize: 15, color: Color(0xFFD5DBFF)),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      openQuestion(line),
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                      style: AbrText.english(21).copyWith(color: Colors.white),
                    ),
                  ] else
                    Text(
                      s(Tr.heroNew),
                      style: AbrText.title.copyWith(fontSize: 21, color: Colors.white),
                    ),
                  const SizedBox(height: 16),
                  Container(
                    padding: const EdgeInsets.fromLTRB(16, 12, 20, 12),
                    decoration: const BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.all(Radius.circular(999)),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const AbrIcon(AbrIcons.mic, color: Color(0xFF1E32B4)),
                        const SizedBox(width: 8),
                        Text(
                          s(Tr.heroCta),
                          style: const TextStyle(
                            height: 1.25,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF1E32B4),
                          ),
                        ),
                      ],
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

/// The server cannot be reached, or this build does not know where it is. Practice goes on.
class _WithoutServer extends StatelessWidget {
  const _WithoutServer({required this.viewModel, this.accountButton});

  final AppViewModel viewModel;
  final Widget? accountButton;

  @override
  Widget build(BuildContext context) {
    final vm = viewModel;
    final s = AppStrings(vm.uiLang);
    final isConfigured = vm.session.status != SessionStatus.notConfigured;
    return ListenableBuilder(
      listenable: vm.words,
      builder: (context, _) => AbrPage(
        title: s(Tr.tabToday),
        trailing: accountButton,
        children: [
          AbrCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(s(isConfigured ? Tr.offlineTitle : Tr.noServerTitle), style: AbrText.title),
                const SizedBox(height: 8),
                Text(
                  isConfigured ? s(Tr.errorConnection) : '${s(Tr.noServerBody)}\n\nAPI_BASE_URL', // the build setting that is missing
                ),
                if (isConfigured) ...[
                  const SizedBox(height: 14),
                  FilledButton(onPressed: vm.session.restore, child: Text(s(Tr.retry))),
                ],
              ],
            ),
          ),
          const SizedBox(height: 18),
          Text(s(Tr.offlineToday), style: TextStyle(color: Abr.of(context).muted)),
          const SizedBox(height: 12),
          RowsCard(
            children: [
              LinkRow(
                picture: const Thing('deck'),
                title: s(Tr.planWords),
                text: vm.words.dueWords.isEmpty
                    ? s(Tr.reviewNone)
                    : s(Tr.planWordsTodo, {'n': vm.words.dueWords.length}),
                onTap: () => vm.setTab(AppTab.words),
              ),
              LinkRow(
                picture: const SoundThing(1),
                title: s(Tr.tabSounds),
                text: s(Tr.planSoundTodo),
                onTap: () => vm.setTab(AppTab.sounds),
              ),
              LinkRow(
                picture: const Thing('cue'),
                title: s(Tr.drillsTitle),
                text: 'IELTS, DTM',
                onTap: () => vm.setTab(AppTab.scenes),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

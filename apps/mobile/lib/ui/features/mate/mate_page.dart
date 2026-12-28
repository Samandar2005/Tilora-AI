import 'dart:async';

import 'package:flutter/material.dart';

import '../../../data/services/tilora_api_service.dart';
import '../../../domain/models/mate.dart';
import '../../../l10n/app_strings.dart';
import '../../core/abr.dart';
import '../../core/abr_icon.dart';
import '../../core/pieces.dart';
import '../../core/speaking_parts.dart';
import '../../core/submit_form.dart';
import '../coach/views/feedback_parts.dart';
import '../home/view_models/app_view_model.dart';
import 'mate_sheets.dart';
import 'mate_view_model.dart';

/// The companion: first who, what kind of talk and about what, then the talk itself.
class MatePage extends StatefulWidget {
  const MatePage({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  State<MatePage> createState() => _MatePageState();
}

class _MatePageState extends State<MatePage> {
  late final MateViewModel _mate = widget.viewModel.talkInUzbek();
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(onHide: _mate.leave);
    unawaited(widget.viewModel.quiet());
    unawaited(_mate.load());
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    _mate.dispose();
    super.dispose();
  }

  /// Goes on about the same thing with an English partner.
  void _toEnglish() {
    final topic = _mate.setting.topic.trim();
    final said = _mate.lines?.where((line) => line.fromLearner).firstOrNull?.text ?? '';
    final about = topic.isNotEmpty ? topic : said;
    unawaited(
      widget.viewModel.coach.talkAbout(about.length > 160 ? about.substring(0, 160) : about),
    );
    widget.viewModel.setTab(AppTab.talk);
    Navigator.of(context).popUntil((route) => route.isFirst);
  }

  void _finish() {
    unawaited(_mate.leave());
    openPage<void>(
      context,
      MateRecapPage(
        viewModel: widget.viewModel,
        threadId: _mate.threadId,
        onEnglish: _toEnglish,
        onNew: _mate.close,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final vm = widget.viewModel;
    final s = AppStrings(vm.uiLang);
    return SafeArea(
      bottom: false,
      child: ListenableBuilder(
        listenable: _mate,
        builder: (context, _) {
          final isTalking = _mate.lines != null;
          return PopScope(
            canPop: !isTalking,
            onPopInvokedWithResult: (didPop, _) {
              if (!didPop) unawaited(_mate.close());
            },
            child: Column(
              children: [
                _head(context, s),
                if (isTalking) ...[
                  Expanded(
                    child: _Talk(mate: _mate, viewModel: vm, s: s),
                  ),
                  SpeakingDock(
                    viewModel: _mate,
                    strings: s,
                    invitation: Tr.mateIdle,
                    hint: Tr.mateType,
                    isEnglish: false,
                  ),
                ] else ...[
                  Expanded(
                    child: _Start(mate: _mate, s: s),
                  ),
                  Padding(
                    padding: EdgeInsets.fromLTRB(
                      16,
                      6,
                      16,
                      MediaQuery.paddingOf(context).bottom + 12,
                    ),
                    child: SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        onPressed: _mate.canBegin ? _mate.begin : null,
                        icon: const AbrIcon(AbrIcons.talk),
                        label: Text(s(Tr.mateBegin)),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _head(BuildContext context, AppStrings s) {
    final abr = Abr.of(context);
    final person = _mate.person;
    final isTalking = _mate.lines != null;
    final topic = _mate.setting.topic.trim();
    return Padding(
      padding: const EdgeInsets.fromLTRB(6, 6, 8, 4),
      child: Row(
        children: [
          const AbrBackButton(),
          Expanded(
            child: Semantics(
              header: true,
              child: isTalking && person != null
                  ? Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          person.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AbrText.title,
                        ),
                        Text(
                          _mate.setting.mode == MateMode.debate
                              ? '${s(Tr.mateDebate)}: $topic'
                              : topic.isEmpty
                              ? s(Tr.mateFree)
                              : topic,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AbrText.small.copyWith(color: abr.muted),
                        ),
                      ],
                    )
                  : Text(s(Tr.mateTitle), style: AbrText.title),
            ),
          ),
          if (_mate.canFinish)
            TextButton(onPressed: _mate.isReady ? _finish : null, child: Text(s(Tr.talkFinish))),
          if (!isTalking)
            IconButton(
              onPressed: () => openPage<void>(context, MateHistoryPage(mate: _mate, s: s)),
              tooltip: s(Tr.mateHistory),
              color: abr.muted,
              icon: const AbrIcon(AbrIcons.history),
            ),
          IconButton(
            onPressed: () => openPage<void>(context, MateFactsPage(mate: _mate, s: s)),
            tooltip: s(Tr.mateFacts),
            color: abr.muted,
            icon: const AbrIcon(AbrIcons.bookmark),
          ),
        ],
      ),
    );
  }
}

/// Before a talk: with whom, of what kind and about what.
class _Start extends StatefulWidget {
  const _Start({required this.mate, required this.s});

  final MateViewModel mate;
  final AppStrings s;

  @override
  State<_Start> createState() => _StartState();
}

class _StartState extends State<_Start> {
  static const int _shown = 5;

  final TextEditingController _own = TextEditingController();
  bool _showsAll = false;

  @override
  void dispose() {
    _own.dispose();
    super.dispose();
  }

  void _choose(MateSetting setting) {
    _own.clear();
    widget.mate.setting = setting;
  }

  @override
  Widget build(BuildContext context) {
    final (:mate, :s) = (mate: widget.mate, s: widget.s);
    final abr = Abr.of(context);
    final home = mate.home;
    if (home == null) {
      final problem = mate.loadProblem;
      return Center(
        child: problem == null
            ? const CircularProgressIndicator()
            : Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    ProblemNote(s(problem)),
                    const SizedBox(height: 12),
                    FilledButton.tonal(onPressed: mate.load, child: Text(s(Tr.retry))),
                  ],
                ),
              ),
      );
    }
    final setting = mate.setting;
    final isFree = setting.mode == MateMode.free;
    final all = switch (setting.mode) {
      MateMode.free => const <String>[],
      MateMode.opinion => [
        home.question,
        ...home.opinions.where((topic) => topic != home.question),
      ],
      MateMode.debate => home.debates,
    };
    final last = home.threads.firstOrNull;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
      children: [
        Text(s(Tr.partnerTitle), style: AbrText.title),
        const SizedBox(height: 12),
        IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final (index, person) in home.people.indexed) ...[
                if (index > 0) const SizedBox(width: 10),
                Expanded(
                  child: PersonCard(
                    name: person.name,
                    about: person.about,
                    thing: person.thing,
                    isChosen: person.id == setting.person,
                    onTap: () => mate.setting = setting.change(person: person.id),
                  ),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 18),
        Segmented<MateMode>(
          value: setting.mode,
          options: [
            (MateMode.free, s(Tr.mateFree)),
            (MateMode.opinion, s(Tr.mateOpinion)),
            (MateMode.debate, s(Tr.mateDebate)),
          ],
          onChanged: (mode) {
            _showsAll = false;
            _choose(
              setting.change(mode: mode, topic: mode == MateMode.opinion ? home.question : ''),
            );
          },
        ),
        const SizedBox(height: 14),
        if (!isFree) ...[
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final topic in _showsAll ? all : all.take(_shown))
                ChoiceBubble(
                  topic,
                  above: topic == home.question && setting.mode == MateMode.opinion
                      ? s(Tr.mateQuestion)
                      : '',
                  isChosen: topic == setting.topic,
                  onTap: () => _choose(setting.change(topic: topic)),
                ),
              if (!_showsAll)
                TextButton(
                  onPressed: () => setState(() => _showsAll = true),
                  child: Text(s(Tr.mateMore)),
                ),
            ],
          ),
          const SizedBox(height: 14),
        ],
        TextField(
          controller: _own,
          maxLength: 200,
          minLines: 1,
          maxLines: 3,
          onChanged: (topic) => mate.setting = setting.change(topic: topic),
          decoration: InputDecoration(
            counterText: '',
            hintText: s(isFree ? Tr.mateOwnFree : Tr.mateOwn),
            hintMaxLines: 2,
          ),
        ),
        if (setting.mode == MateMode.debate) ...[
          const SizedBox(height: 16),
          Text(s(Tr.mateSide), style: AbrText.strong),
          const SizedBox(height: 8),
          Segmented<MateSide>(
            value: setting.side,
            options: [(MateSide.pro, s(Tr.mateFor)), (MateSide.contra, s(Tr.mateAgainst))],
            onChanged: (side) => mate.setting = setting.change(side: side),
          ),
        ],
        const SizedBox(height: 8),
        CheckboxListTile(
          value: mate.isPrivate,
          onChanged: (value) => mate.isPrivate = value ?? false,
          controlAffinity: ListTileControlAffinity.leading,
          contentPadding: const EdgeInsets.only(right: 8),
          shape: const RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(14))),
          title: Text(s(Tr.matePrivate), style: AbrText.strong),
          subtitle: Text(s(Tr.matePrivateSub), style: AbrText.small.copyWith(color: abr.muted)),
        ),
        if (last != null) ...[
          const SizedBox(height: 14),
          RowsCard(
            children: [
              LinkRow(
                picture: Thing(
                  home.people.where((it) => it.id == last.person).firstOrNull?.thing ?? 'bubbles',
                ),
                title: s(Tr.talkGoOn),
                text: last.title,
                onTap: () async {
                  final messenger = ScaffoldMessenger.of(context);
                  final error = await mate.goOn(last.id);
                  if (error != null) tellProblem(messenger, s, error);
                },
              ),
            ],
          ),
        ],
      ],
    );
  }
}

class _Talk extends StatelessWidget {
  const _Talk({required this.mate, required this.viewModel, required this.s});

  final MateViewModel mate;
  final AppViewModel viewModel;
  final AppStrings s;

  static const TextStyle _said = TextStyle(fontSize: 16.5, height: 1.45);

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final lines = mate.lines ?? const <MateLine>[];
    // Built from the bottom up, so the last line stays next to the microphone
    return ListView(
      reverse: true,
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
      children: [
        if (mate.ideas.isNotEmpty && mate.isReady)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final idea in mate.ideas)
                  ChoiceBubble(idea, onTap: () => unawaited(mate.sendText(idea))),
              ],
            ),
          ),
        if (mate.pendingText case final text?) LearnerBubble(child: Text(text, style: _said)),
        if (lines.isEmpty) const Center(child: CircularProgressIndicator()),
        for (final (index, line) in lines.indexed.toList().reversed)
          if (line.fromLearner)
            _Said(line, mate: mate, viewModel: viewModel, s: s)
          else
            PartnerLine(
              key: ValueKey('$index ${line.text}'),
              line.text,
              isLatest: index == lines.length - 1,
              isEnglish: false,
              listen: _HearAgain(line.text, mate: mate, viewModel: viewModel, s: s),
            ),
        if (mate.isPrivate)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                AbrIcon(AbrIcons.lock, size: 16, color: abr.muted),
                const SizedBox(width: 6),
                Flexible(
                  child: Text(s(Tr.matePrivateOn), style: AbrText.small.copyWith(color: abr.muted)),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

/// Reads a line of the companion again; a second tap stops it.
class _HearAgain extends StatelessWidget {
  const _HearAgain(this.text, {required this.mate, required this.viewModel, required this.s});

  final String text;
  final MateViewModel mate;
  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final speaker = viewModel.speaker;
    return ListenableBuilder(
      listenable: speaker,
      builder: (context, _) {
        final isSaying = speaker.isSaying(text);
        return IconButton(
          onPressed: isSaying
              ? (mate.isPlaying ? mate.skipVoice : speaker.stop)
              : mate.isReady
              ? () => unawaited(mate.sayLine(text))
              : null,
          tooltip: s(Tr.listen),
          icon: AbrIcon(isSaying ? AbrIcons.playing : AbrIcons.play, size: 22),
        );
      },
    );
  }
}

/// A line of the learner: what was remembered from it, and how it is said in English.
class _Said extends StatelessWidget {
  const _Said(this.line, {required this.mate, required this.viewModel, required this.s});

  final MateLine line;
  final MateViewModel mate;
  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final english = line.english;
    Future<void> run(Future<ApiError?> work) async {
      final messenger = ScaffoldMessenger.of(context);
      final error = await work;
      if (error != null) tellProblem(messenger, s, error);
    }

    return LearnerBubble(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(line.text, style: _Talk._said),
          if (english != null) ...[
            Divider(height: 17, color: abr.line),
            for (final phrase in english.phrases)
              Row(
                children: [
                  Expanded(child: Text(phrase, style: AbrText.english(18))),
                  ListenButton(phrase, speaker: viewModel.speaker, strings: s),
                  KeepWordButton(
                    phrase,
                    meaning: line.text.length > 200 ? line.text.substring(0, 200) : line.text,
                    viewModel: viewModel,
                    s: s,
                  ),
                ],
              ),
            if (english.note.isNotEmpty)
              Text(english.note, style: AbrText.small.copyWith(color: abr.muted)),
            const SizedBox(height: 8),
          ] else if (line.isTranslating)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 15),
              child: SizedBox.square(
                dimension: 18,
                child: CircularProgressIndicator(strokeWidth: 2.5),
              ),
            )
          else
            Tooltip(
              message: s(Tr.mateEnglishAsk),
              child: TextButton(
                onPressed: () => run(mate.translate(line)),
                style: TextButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 4)),
                child: Text(s(Tr.mateEnglish)),
              ),
            ),
          for (final fact in line.learned)
            Semantics(
              liveRegion: true,
              child: Container(
                margin: const EdgeInsets.only(bottom: 6),
                padding: const EdgeInsets.fromLTRB(10, 0, 2, 0),
                decoration: BoxDecoration(
                  color: abr.brandSoft,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text.rich(
                        TextSpan(
                          children: [
                            TextSpan(
                              text: '${s(Tr.mateLearned)}: ',
                              style: const TextStyle(fontWeight: FontWeight.w700),
                            ),
                            TextSpan(text: fact.text),
                          ],
                        ),
                        style: AbrText.small,
                      ),
                    ),
                    TextButton(
                      onPressed: () => run(mate.forget(fact.id)),
                      child: Text(s(Tr.mateForget)),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

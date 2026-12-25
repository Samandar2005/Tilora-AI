import 'package:flutter/material.dart';

import '../../../domain/models/phonetic_rule.dart';
import '../../../l10n/app_strings.dart';
import '../../core/abr.dart';
import '../../core/pieces.dart';
import '../../core/speaking_parts.dart';
import '../../core/submit_form.dart';
import '../home/view_models/app_view_model.dart';
import 'sound_view_model.dart';

/// "/θ/ (voiceless th)" next to a large /θ/ would say the symbol twice, so only the name is kept.
String soundName(String title) {
  final name = RegExp(r'^/[^/]+/ \((.+)\)$').firstMatch(title)?.group(1) ?? title;
  return name.isEmpty ? name : name[0].toUpperCase() + name.substring(1);
}

/// The 12 sounds and habits that make an Uzbek accent. Works without internet, except the voices.
class SoundsView extends StatelessWidget {
  const SoundsView({super.key, required this.viewModel, this.accountButton});

  final AppViewModel viewModel;
  final Widget? accountButton;

  @override
  Widget build(BuildContext context) {
    final s = AppStrings(viewModel.uiLang);
    final rules = viewModel.rules;
    return AbrPage(
      title: s(Tr.tabSounds),
      subtitle: Text(s(Tr.soundsHint), style: AbrText.small.copyWith(color: Abr.of(context).muted)),
      trailing: accountButton,
      children: [
        ListenableBuilder(
          listenable: viewModel.hub,
          builder: (context, _) => Column(
            children: [
              for (var i = 0; i < rules.length; i += 2)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: IntrinsicHeight(
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Expanded(child: _tile(context, rules[i])),
                        const SizedBox(width: 12),
                        Expanded(child: _tile(context, rules[i + 1])),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _tile(BuildContext context, PhoneticRule rule) {
    final score = viewModel.hub.soundScores[rule.id];
    return AbrCard(
      padding: EdgeInsets.zero,
      onTap: () => openPage<void>(
        context,
        SoundPage(viewModel: viewModel, rule: rule),
      ).then((_) => viewModel.refreshToday()),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Stack(
            children: [
              ThingWindow(height: 104, radius: 0, child: SoundThing.sides(rule.id)),
              if (score != null) Positioned(top: 8, right: 8, child: ScoreMark(score, suffix: '%')),
            ],
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 10, 12, 13),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  rule.ipa,
                  style: AbrText.sounds.copyWith(
                    fontSize: 20,
                    height: 1.25,
                    color: Abr.of(context).brandText,
                  ),
                ),
                Text(
                  soundName(rule.titles[viewModel.uiLang] ?? ''),
                  style: AbrText.small.copyWith(fontWeight: FontWeight.w600),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// One sound: a word that has it, how it is said, what usually goes wrong, and examples to listen to.
class SoundPage extends StatelessWidget {
  const SoundPage({super.key, required this.viewModel, required this.rule});

  final AppViewModel viewModel;
  final PhoneticRule rule;

  @override
  Widget build(BuildContext context) {
    final lang = viewModel.uiLang;
    final s = AppStrings(lang);
    final abr = Abr.of(context);
    final things = SoundThing.of(rule.id);
    final isPair = things.length > 1;
    final score = viewModel.hub.soundScores[rule.id];
    return AbrPage(
      title: soundName(rule.titles[lang] ?? ''),
      trailing: score == null ? null : ScoreMark(score, suffix: '%'),
      children: [
        Row(
          children: [
            for (final (side, (:sound, thing: _, :word)) in things.indexed) ...[
              if (side > 0) const SizedBox(width: 10),
              Expanded(
                child: Column(
                  children: [
                    ThingWindow(
                      height: isPair ? 190 : 240,
                      radius: 26,
                      hasBand: true,
                      padding: const EdgeInsets.all(8),
                      child: SoundThing(rule.id, side: side),
                    ),
                    const SizedBox(height: 6),
                    if (isPair) Text(sound, style: AbrText.sounds.copyWith(fontSize: 22)),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Flexible(child: Text(word, style: AbrText.english(20))),
                        ListenButton(word, speaker: viewModel.speaker, strings: s),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
        if (!isPair)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              rule.ipa,
              textAlign: TextAlign.center,
              style: AbrText.sounds.copyWith(fontSize: 26),
            ),
          ),
        SectionTitle(s(Tr.howToSay)),
        Text(rule.tips[lang] ?? '', style: const TextStyle(fontSize: 17, height: 1.5)),
        const SizedBox(height: 14),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: abr.weakSoft, borderRadius: BorderRadius.circular(14)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                s(Tr.mistakeLabel),
                style: AbrText.small.copyWith(fontWeight: FontWeight.w600, color: abr.weak),
              ),
              Text(rule.commonMistakes[lang] ?? ''),
            ],
          ),
        ),
        SectionTitle(s(Tr.examples)),
        RowsCard(
          children: [
            // Pairs are written "ship/sheep"; heard one after the other they are easy to compare
            for (final example in rule.examples.expand((example) => example.split('/')))
              Padding(
                padding: const EdgeInsets.fromLTRB(18, 6, 6, 6),
                child: Row(
                  children: [
                    Expanded(child: Text(example, style: AbrText.english(22))),
                    ListenButton(example, speaker: viewModel.speaker, strings: s, slow: true),
                    ListenButton(example, speaker: viewModel.speaker, strings: s),
                  ],
                ),
              ),
          ],
        ),
        if (viewModel.isSignedIn) _Practice(viewModel: viewModel, rule: rule),
      ],
    );
  }
}

/// Words to say aloud. What comes back is how clear this one sound was in each of them.
class _Practice extends StatefulWidget {
  const _Practice({required this.viewModel, required this.rule});

  final AppViewModel viewModel;
  final PhoneticRule rule;

  @override
  State<_Practice> createState() => _PracticeState();
}

class _PracticeState extends State<_Practice> {
  late final SoundViewModel _sound = widget.viewModel.practiseSound(widget.rule.id);
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(onHide: _sound.leave);
    _sound.open();
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    _sound.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings(widget.viewModel.uiLang);
    final abr = Abr.of(context);
    return ListenableBuilder(
      listenable: _sound,
      builder: (context, _) {
        final result = _sound.result;
        if (_sound.words.isEmpty) return const SizedBox.shrink();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SectionTitle(s(Tr.sayYourself)),
            Text(
              result == null
                  ? s(Tr.askWords)
                  : result.isPassed
                  ? (result.weakest == null
                        ? s(Tr.soundGood)
                        : s(Tr.soundAlmost, {'word': result.weakest!}))
                  : s(Tr.soundMore),
            ),
            const SizedBox(height: 12),
            RowsCard(
              children: [
                for (final (index, word) in _sound.words.indexed)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(18, 6, 12, 6),
                    child: Row(
                      children: [
                        Expanded(child: _MarkedWord(word)),
                        ListenButton(
                          word.replaceAll(RegExp('[{}]'), ''),
                          speaker: widget.viewModel.speaker,
                          strings: s,
                        ),
                        if (result?.words.elementAtOrNull(index) case final said?) ...[
                          if (said.heard.isNotEmpty && (said.score ?? 100) < 80)
                            Padding(
                              padding: const EdgeInsets.only(right: 8),
                              child: Text(
                                s(Tr.heardInstead, {'sound': said.heard}),
                                style: AbrText.sounds.copyWith(fontSize: 13, color: abr.weak),
                              ),
                            ),
                          if (said.score case final score?) ScoreMark(score),
                        ],
                      ],
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 14),
            MicStage(viewModel: _sound, strings: s),
            const SizedBox(height: 8),
            SpeakingStatus(viewModel: _sound, strings: s),
            if (_sound.problem case final problem?)
              Padding(padding: const EdgeInsets.only(top: 12), child: ProblemNote(s(problem))),
            const SizedBox(height: 6),
            TextButton(
              onPressed: _sound.isReady ? _sound.another : null,
              child: Text(s(Tr.otherWords)),
            ),
          ],
        );
      },
    );
  }
}

/// "{th}ink" with the letters in braces in lapis.
class _MarkedWord extends StatelessWidget {
  const _MarkedWord(this.marked);

  final String marked;

  @override
  Widget build(BuildContext context) => Text.rich(
    TextSpan(
      children: [
        for (final (index, part) in marked.split(RegExp('[{}]')).indexed)
          TextSpan(
            text: part,
            style: index.isOdd
                ? TextStyle(color: Abr.of(context).brandText, fontWeight: FontWeight.w700)
                : null,
          ),
      ],
    ),
    style: AbrText.english(22),
  );
}

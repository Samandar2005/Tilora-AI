import 'package:flutter/material.dart';

import '../../../../data/services/tilora_api_service.dart';
import '../../../../domain/models/review_card.dart';
import '../../../../domain/use_cases/tashkent_day.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/abr_icon.dart';
import '../../../core/pieces.dart';
import '../../../core/submit_form.dart';
import '../../coach/views/feedback_parts.dart';
import '../../home/view_models/app_view_model.dart';
import '../view_models/words_view_model.dart';
import 'card_review_page.dart';

enum _Shown { today, all }

/// The learner's words and mistakes, the same as in the web app.
class WordsView extends StatefulWidget {
  const WordsView({super.key, required this.viewModel, this.accountButton});

  final AppViewModel viewModel;
  final Widget? accountButton;

  @override
  State<WordsView> createState() => _WordsViewState();
}

class _WordsViewState extends State<WordsView> {
  final TextEditingController _own = TextEditingController();
  bool _showsMistakes = false;
  _Shown _shown = _Shown.today;
  String? _openId;
  bool _isAdding = false;

  WordsViewModel get _words => widget.viewModel.words;

  @override
  void dispose() {
    _own.dispose();
    super.dispose();
  }

  void _review(List<ReviewCard> cards) =>
      openPage<void>(context, CardReviewPage(viewModel: widget.viewModel, cards: cards));

  Future<void> _add(AppStrings s) async {
    final text = _own.text.trim();
    if (text.isEmpty || _isAdding) return;
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _isAdding = true);
    try {
      final (:word, :isNew) = await _words.add(text);
      _own.clear();
      _openId = word.id;
      messenger.showSnackBar(
        SnackBar(content: Text(isNew ? s(Tr.wordAdded, {'word': word.word}) : s(Tr.ownWordKnown))),
      );
    } on ApiException catch (e) {
      tellProblem(messenger, s, e.error);
    }
    if (mounted) setState(() => _isAdding = false);
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings(widget.viewModel.uiLang);
    return ListenableBuilder(
      listenable: _words,
      builder: (context, _) => AbrPage(
        title: s(Tr.tabWords),
        trailing: widget.accountButton,
        onRefresh: _words.isAccount ? _words.refresh : null,
        children: [
          if (_words.isAccount) ...[
            Segmented<bool>(
              value: _showsMistakes,
              onChanged: (value) => setState(() => _showsMistakes = value),
              options: [(false, s(Tr.myWords)), (true, s(Tr.myMistakes))],
            ),
            const SizedBox(height: 14),
          ],
          ..._notes(s),
          ...(_showsMistakes && _words.isAccount ? _mistakes(s) : _list(s)),
        ],
      ),
    );
  }

  /// What the learner should know about where these words come from and go to.
  List<Widget> _notes(AppStrings s) {
    final abr = Abr.of(context);
    final text = !_words.isAccount
        ? s(Tr.starterHint)
        : (_words.waiting > 0 && !_words.isLoading
              ? s(Tr.reviewsWaiting, {'n': _words.waiting})
              : null);
    return [
      if (text != null)
        Padding(
          padding: const EdgeInsets.only(bottom: 14),
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
            decoration: BoxDecoration(
              color: abr.brandSoft,
              borderRadius: BorderRadius.circular(10),
            ),
            child: Text(text, style: AbrText.small),
          ),
        ),
    ];
  }

  List<Widget> _list(AppStrings s) {
    final abr = Abr.of(context);
    final due = _words.dueWords;
    final all = _words.words;
    final today = tashkentDay(DateTime.now());
    final shown = _shown == _Shown.today && _words.isAccount
        ? [
            for (final word in all)
              if (word.assignedDate == today) word,
          ]
        : all;
    return [
      if (due.isNotEmpty)
        _ReviewCall(
          thing: 'deck',
          title: s(Tr.reviewWords, {'n': due.length}),
          hint: s(Tr.reviewHint),
          button: s(Tr.reviewStart),
          onStart: () => _review(due),
        )
      else if (all.isNotEmpty)
        AbrCard(
          child: Row(
            children: [
              AbrIcon(AbrIcons.check, size: 24, color: abr.strong),
              const SizedBox(width: 12),
              Expanded(child: Text(s(Tr.reviewNone), style: AbrText.strong)),
            ],
          ),
        ),
      if (_words.problem case final problem? when all.isEmpty) ProblemNote(s(problem)),
      if (_words.isAccount) ...[
        const SizedBox(height: 18),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _own,
                maxLength: 80,
                autocorrect: false,
                textInputAction: TextInputAction.done,
                onSubmitted: (_) => _add(s),
                decoration: InputDecoration(
                  counterText: '',
                  hintText: s(Tr.ownWordHint),
                  semanticCounterText: '',
                ),
              ),
            ),
            const SizedBox(width: 8),
            FilledButton.tonal(
              onPressed: _isAdding ? null : () => _add(s),
              child: _isAdding
                  ? const SizedBox.square(
                      dimension: 18,
                      child: CircularProgressIndicator(strokeWidth: 2.5),
                    )
                  : Text(s(Tr.ownWordAdd)),
            ),
          ],
        ),
        const SizedBox(height: 14),
        Segmented<_Shown>(
          value: _shown,
          onChanged: (value) => setState(() => _shown = value),
          options: [(_Shown.today, s(Tr.filterToday)), (_Shown.all, s(Tr.filterAll))],
        ),
      ],
      const SizedBox(height: 14),
      if (shown.isEmpty)
        _words.isLoading
            ? const Padding(
                padding: EdgeInsets.all(30),
                child: Center(child: CircularProgressIndicator()),
              )
            : Padding(
                padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 4),
                child: Text(s(Tr.wordsEmpty), style: TextStyle(color: abr.muted)),
              )
      else
        RowsCard(
          children: [
            for (final word in shown)
              _WordRow(
                key: ValueKey(word.id),
                word: word,
                isOpen: _openId == word.id,
                viewModel: widget.viewModel,
                s: s,
                onTap: () => setState(() => _openId = _openId == word.id ? null : word.id),
              ),
          ],
        ),
    ];
  }

  List<Widget> _mistakes(AppStrings s) {
    final abr = Abr.of(context);
    final all = _words.mistakes;
    final due = _words.dueMistakes;
    return [
      if (due.isNotEmpty) ...[
        _ReviewCall(
          thing: 'notebook',
          title: s(Tr.reviewMistakes, {'n': due.length}),
          hint: s(Tr.mistakesHint),
          button: s(Tr.reviewStart),
          onStart: () => _review(due.take(15).toList()),
        ),
        const SizedBox(height: 14),
      ],
      if (all.isEmpty)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 4),
          child: Text(s(Tr.mistakesEmpty), style: TextStyle(color: abr.muted)),
        )
      else
        RowsCard(
          children: [
            for (final mistake in all)
              Padding(
                padding: const EdgeInsets.fromLTRB(18, 12, 6, 12),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            mistake.said,
                            style: AbrText.english(17).copyWith(
                              color: abr.muted,
                              decoration: TextDecoration.lineThrough,
                              decorationColor: abr.weak,
                            ),
                          ),
                          Text(mistake.correct, style: AbrText.english(18, bold: true)),
                          if (mistake.why.isNotEmpty)
                            Text(mistake.why, style: AbrText.small.copyWith(color: abr.muted)),
                        ],
                      ),
                    ),
                    ListenButton(mistake.correct, speaker: widget.viewModel.speaker, strings: s),
                    IconButton(
                      onPressed: () => _words.removeMistake(mistake),
                      tooltip: s(Tr.mistakeRemove),
                      color: abr.muted,
                      icon: const AbrIcon(AbrIcons.trash),
                    ),
                  ],
                ),
              ),
          ],
        ),
    ];
  }
}

/// An invitation to go through the cards of today.
class _ReviewCall extends StatelessWidget {
  const _ReviewCall({
    required this.thing,
    required this.title,
    required this.hint,
    required this.button,
    required this.onStart,
  });

  final String thing;
  final String title;
  final String hint;
  final String button;
  final VoidCallback onStart;

  @override
  Widget build(BuildContext context) {
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        gradient: Abr.of(context).window,
        borderRadius: BorderRadius.circular(26),
      ),
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 14, 12, 14),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title, style: AbrText.title.copyWith(color: Colors.white)),
                      const SizedBox(height: 4),
                      Text(hint, style: AbrText.small.copyWith(color: const Color(0xFFDFE4FF))),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: onStart,
                        style: FilledButton.styleFrom(
                          backgroundColor: Colors.white,
                          foregroundColor: const Color(0xFF1E32B4),
                        ),
                        child: Text(button),
                      ),
                    ],
                  ),
                ),
                SizedBox(width: 112, height: 104, child: Thing(thing)),
              ],
            ),
          ),
          const WovenBand(),
        ],
      ),
    );
  }
}

class _WordRow extends StatelessWidget {
  const _WordRow({
    super.key,
    required this.word,
    required this.isOpen,
    required this.viewModel,
    required this.s,
    required this.onTap,
  });

  final LearnerWord word;
  final bool isOpen;
  final AppViewModel viewModel;
  final AppStrings s;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 10, 6, 10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 8,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(word.word, style: AbrText.english(20, bold: true)),
                          if (word.ipa.isNotEmpty)
                            Text(
                              word.ipa,
                              style: AbrText.sounds.copyWith(fontSize: 14, color: abr.muted),
                            ),
                        ],
                      ),
                      Text(word.meaning, style: AbrText.small.copyWith(color: abr.muted)),
                    ],
                  ),
                ),
                if (word.memory.status == MemoryStatus.mastered)
                  AbrIcon(AbrIcons.check, color: abr.strong),
                ListenButton(word.word, speaker: viewModel.speaker, strings: s),
              ],
            ),
            if (isOpen) ...[
              for (final (:english, :meaning) in [
                if (word.ownSentence.isNotEmpty) (english: word.ownSentence, meaning: ''),
                ...word.examples.take(3),
              ])
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Row(
                    children: [
                      Expanded(child: EnglishWithMeaning(english, meaning)),
                      ListenButton(english, speaker: viewModel.speaker, strings: s),
                    ],
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

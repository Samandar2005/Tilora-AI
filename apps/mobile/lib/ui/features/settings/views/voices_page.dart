import 'dart:async';

import 'package:flutter/material.dart';

import '../../../../data/services/tilora_api_service.dart';
import '../../../../domain/models/partner.dart';
import '../../../../domain/models/voice_choice.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/abr_icon.dart';
import '../../../core/error_text.dart';
import '../../../core/pieces.dart';
import '../../home/view_models/app_view_model.dart';

/// The voices [partner] can have or, without one, those for words and sentences. A tap lets one
/// speak and chooses it, as with the ringtones of a phone.
class VoicesPage extends StatefulWidget {
  const VoicesPage({super.key, required this.viewModel, this.partner});

  final AppViewModel viewModel;
  final Partner? partner;

  /// All say the same, so that they can be compared.
  static const String sample = 'Hi! It’s so nice to meet you. Tell me, how was your day?';

  @override
  State<VoicesPage> createState() => _VoicesPageState();
}

class _VoicesPageState extends State<VoicesPage> {
  /// `null` until they are known.
  List<VoiceChoice>? _voices;
  ApiError? _problem;
  late String _chosen =
      widget.partner?.voice ??
      widget.viewModel.session.user?.voices[VoiceChoice.reader] ??
      VoiceChoice.usual;

  /// The one that is speaking or about to, or empty.
  String _saying = '';

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    try {
      final voices = await widget.viewModel.api.fetchVoices(widget.viewModel.targetAccent);
      if (mounted) setState(() => _voices = voices);
    } on ApiException catch (e) {
      if (mounted) setState(() => _problem = e.error);
    }
  }

  void _retry() {
    setState(() => _problem = null);
    unawaited(_load());
  }

  Future<void> _hear(VoiceChoice voice) async {
    final speaker = widget.viewModel.speaker;
    final name = voice.speakers.first;
    if (_saying == name) return speaker.stop();
    final messenger = ScaffoldMessenger.of(context);
    final before = _chosen;
    final isNew = !voice.speakers.contains(_chosen);
    setState(() {
      _saying = name;
      if (isNew) _chosen = name;
    });
    final (unsaved, unheard) = await (
      isNew ? widget.viewModel.chooseVoice(widget.partner, name) : Future<ApiError?>.value(),
      speaker.say(VoicesPage.sample, voice: name),
    ).wait;
    if (!mounted) return;
    setState(() {
      if (_saying == name) _saying = '';
      if (unsaved != null && _chosen == name) _chosen = before;
    });
    final error = unsaved ?? unheard;
    if (error != null) tellProblem(messenger, AppStrings(widget.viewModel.uiLang), error);
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings(widget.viewModel.uiLang);
    final partner = widget.partner;
    final voices = _voices ?? const [];
    List<VoiceChoice> of({required bool women}) => [
      for (final voice in voices)
        if (VoiceChoice.isWoman(voice.speakers.first) == women) voice,
    ];
    return PopScope(
      onPopInvokedWithResult: (_, _) => unawaited(widget.viewModel.speaker.stop()),
      child: AbrPage(
        title: partner == null ? s(Tr.voiceReader) : s(Tr.voiceOf, {'name': partner.name}),
        children: [
          if (_problem case final problem?) ...[
            Text(s(problem.text)),
            const SizedBox(height: 12),
            FilledButton(onPressed: _retry, child: Text(s(Tr.retry))),
          ] else if (_voices == null)
            const LinearProgressIndicator()
          else ...[
            Text(s(Tr.voicePickHint), style: TextStyle(color: Abr.of(context).muted)),
            const SizedBox(height: 14),
            if (partner != null)
              _rows(of(women: VoiceChoice.isWoman(partner.voice)), s)
            else ...[
              Text(s(Tr.voicesWomen), style: AbrText.strong),
              const SizedBox(height: 8),
              _rows(of(women: true), s),
              const SizedBox(height: 18),
              Text(s(Tr.voicesMen), style: AbrText.strong),
              const SizedBox(height: 8),
              _rows(of(women: false), s),
            ],
          ],
        ],
      ),
    );
  }

  Widget _rows(List<VoiceChoice> voices, AppStrings s) => RowsCard(
    children: [
      for (final voice in voices)
        _VoiceRow(
          about: voice.about[s.lang] ?? '',
          isChosen: voice.speakers.contains(_chosen),
          isSaying: voice.speakers.first == _saying,
          onTap: () => unawaited(_hear(voice)),
        ),
    ],
  );
}

class _VoiceRow extends StatelessWidget {
  const _VoiceRow({
    required this.about,
    required this.isChosen,
    required this.isSaying,
    required this.onTap,
  });

  final String about;
  final bool isChosen;
  final bool isSaying;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    return Semantics(
      button: true,
      selected: isChosen,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
          child: Row(
            children: [
              Container(
                width: 42,
                height: 42,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: isSaying ? abr.brand : abr.brandSoft,
                ),
                child: AbrIcon(
                  isSaying ? AbrIcons.playing : AbrIcons.play,
                  size: 20,
                  color: isSaying ? Colors.white : abr.brandText,
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Text(
                  about,
                  style: AbrText.strong.copyWith(color: isChosen ? abr.brandText : null),
                ),
              ),
              if (isChosen) ...[
                const SizedBox(width: 10),
                AbrIcon(AbrIcons.check, color: abr.brandText),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

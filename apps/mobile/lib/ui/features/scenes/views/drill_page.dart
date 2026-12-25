import 'dart:async';

import 'package:flutter/material.dart';

import '../../../../domain/models/practice_drills.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/pieces.dart';
import '../../home/view_models/app_view_model.dart';
import 'scenes_view.dart';

/// An exam task against the clock. It works without internet, and nobody listens.
class DrillPage extends StatefulWidget {
  const DrillPage({super.key, required this.viewModel, required this.drill});

  final AppViewModel viewModel;
  final OfflineDrill drill;

  @override
  State<DrillPage> createState() => _DrillPageState();
}

class _DrillPageState extends State<DrillPage> {
  Timer? _timer;
  int? _left;

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  void _toggle() {
    _timer?.cancel();
    final drill = widget.drill;
    setState(() => _left = _left == null ? drill.prepSeconds + drill.speakSeconds : null);
    if (_left == null) return;
    _timer = Timer.periodic(const Duration(seconds: 1), (timer) {
      final left = (_left ?? 1) - 1;
      setState(() => _left = left > 0 ? left : null);
      if (left <= 0) timer.cancel();
    });
  }

  @override
  Widget build(BuildContext context) {
    final drill = widget.drill;
    final lang = widget.viewModel.uiLang;
    final s = AppStrings(lang);
    final abr = Abr.of(context);
    final left = _left;
    final preparing = left == null ? 0 : left - drill.speakSeconds;
    return AbrPage(
      title: s(drill.type.text),
      subtitle: Text(drill.title, style: AbrText.small.copyWith(color: abr.muted)),
      children: [
        AbrCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(drill.promptText, style: AbrText.english(22)),
              for (final point in drill.taskPoints)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        width: 3,
                        height: 16,
                        margin: const EdgeInsets.only(top: 6, right: 10),
                        color: abr.brandText,
                      ),
                      Expanded(child: Text(point, style: AbrText.english(18))),
                    ],
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        for (final tip in drill.tips[lang] ?? const <String>[])
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(tip, style: TextStyle(color: abr.muted)),
          ),
        const SizedBox(height: 8),
        Text(
          s(Tr.drillTimes, {'prep': drill.prepSeconds, 'speak': drill.speakSeconds}),
          style: AbrText.small.copyWith(color: abr.muted),
        ),
        const SizedBox(height: 8),
        FilledButton(
          onPressed: _toggle,
          child: Text(
            left == null
                ? s(Tr.timerStart)
                : preparing > 0
                ? s(Tr.timerPrepare, {'sec': preparing})
                : s(Tr.timerSpeak, {'sec': left}),
            style: const TextStyle(fontFeatures: AbrText.tabular),
          ),
        ),
      ],
    );
  }
}

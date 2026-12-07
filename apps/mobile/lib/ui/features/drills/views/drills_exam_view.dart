import 'dart:async';
import 'package:flutter/material.dart';
import '../../../../domain/models/practice_drills.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/tilora_theme.dart';
import '../../home/view_models/app_view_model.dart';

class DrillsExamView extends StatefulWidget {
  const DrillsExamView({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  State<DrillsExamView> createState() => _DrillsExamViewState();
}

class _DrillsExamViewState extends State<DrillsExamView> {
  String? _activeDrillId;
  int _remainingSec = 0;
  Timer? _timer;

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  void _startCountdown(OfflineDrill drill) {
    _timer?.cancel();
    setState(() {
      _activeDrillId = drill.id;
      _remainingSec = drill.prepSeconds + drill.speakSeconds;
    });
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      setState(() {
        if (_remainingSec > 0) {
          _remainingSec -= 1;
        } else {
          t.cancel();
          _activeDrillId = null;
        }
      });
    });
  }

  void _stopCountdown() {
    _timer?.cancel();
    setState(() {
      _activeDrillId = null;
      _remainingSec = 0;
    });
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings.of(widget.viewModel.uiLang);
    final drills = widget.viewModel.drills;

    return ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: drills.length,
      separatorBuilder: (_, _) => const SizedBox(height: 12),
      itemBuilder: (context, index) {
        final drill = drills[index];
        final isRunning = _activeDrillId == drill.id;

        return Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Chip(
                      label: Text(drill.type.name.toUpperCase()),
                      backgroundColor: const Color(0xFFE9F2F5),
                      visualDensity: VisualDensity.compact,
                    ),
                    const Spacer(),
                    Text(
                      'Prep ${drill.prepSeconds}s • Speak ${drill.speakSeconds}s',
                      style: const TextStyle(fontSize: 12, color: Color(0xFF5A6B82)),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  drill.title,
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: TiloraTheme.deepIndigo,
                  ),
                ),
                const SizedBox(height: 6),
                Text(drill.promptText),
                const SizedBox(height: 8),
                for (final point in drill.bulletPoints)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: Text('• $point', style: const TextStyle(fontSize: 13)),
                  ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    FilledButton(
                      onPressed: () =>
                          isRunning ? _stopCountdown() : _startCountdown(drill),
                      style: FilledButton.styleFrom(
                        backgroundColor:
                            isRunning ? const Color(0xFFC5221F) : TiloraTheme.emeraldTeal,
                      ),
                      child: Text(isRunning ? '${s.stopTimer} (${_remainingSec}s)' : s.startTimer),
                    ),
                  ],
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

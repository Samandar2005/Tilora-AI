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
  final TextEditingController _chatCtrl = TextEditingController(
    text: 'Can you do \$2,400 for this Dallas to Atlanta load?',
  );

  @override
  void dispose() {
    _timer?.cancel();
    _chatCtrl.dispose();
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
    final vm = widget.viewModel;
    final s = AppStrings.of(vm.uiLang);
    final drills = vm.drills;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Live AI Suhbat (US Dispatch Demo)',
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w800,
                    color: TiloraTheme.deepIndigo,
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _chatCtrl,
                  decoration: const InputDecoration(
                    border: OutlineInputBorder(),
                    isDense: true,
                    hintText: 'Inglizcha javobingizni yozing...',
                  ),
                ),
                const SizedBox(height: 8),
                FilledButton(
                  onPressed: vm.sendingChat ? null : () => vm.askLiveCoach(_chatCtrl.text),
                  style: FilledButton.styleFrom(backgroundColor: TiloraTheme.deepIndigo),
                  child: Text(vm.sendingChat ? 'AI javob yozmoqda...' : 'AI Murabbiyga Yuborish'),
                ),
                if (vm.lastAiReply != null) ...[
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF4F8FC),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(vm.lastAiReply!),
                  ),
                ],
                if (vm.apiError != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    vm.apiError!,
                    style: const TextStyle(color: Color(0xFFC5221F), fontSize: 12),
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        for (final drill in drills)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Card(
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
                    FilledButton(
                      onPressed: () =>
                          _activeDrillId == drill.id ? _stopCountdown() : _startCountdown(drill),
                      style: FilledButton.styleFrom(
                        backgroundColor: _activeDrillId == drill.id
                            ? const Color(0xFFC5221F)
                            : TiloraTheme.emeraldTeal,
                      ),
                      child: Text(
                        _activeDrillId == drill.id
                            ? '${s.stopTimer} (${_remainingSec}s)'
                            : s.startTimer,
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

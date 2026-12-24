import 'dart:async';

import 'package:flutter/material.dart';

import '../../../../domain/models/practice_drills.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/submit_form.dart';
import '../../../core/tilora_theme.dart';
import '../../auth/view_models/session_view_model.dart';
import '../../home/view_models/app_view_model.dart';
import '../view_models/broker_chat_view_model.dart';

/// Exam tasks with a timer, and a written role-play with a freight broker.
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
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (_remainingSec > 1) {
        setState(() => _remainingSec -= 1);
      } else {
        _stopCountdown();
      }
    });
  }

  void _stopCountdown() {
    _timer?.cancel();
    setState(() => _activeDrillId = null);
  }

  String _timerLabel(AppStrings s, OfflineDrill drill) {
    if (_activeDrillId != drill.id) return s(Tr.timerStart);
    final preparing = _remainingSec - drill.speakSeconds;
    return preparing > 0
        ? s(Tr.timerPrepare, {'sec': preparing})
        : s(Tr.timerSpeak, {'sec': _remainingSec});
  }

  @override
  Widget build(BuildContext context) {
    final vm = widget.viewModel;
    final s = AppStrings(vm.uiLang);

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        for (final drill in vm.drills)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      s(switch (drill.type) {
                        DrillType.dtmPicture => Tr.drillPicture,
                        DrillType.ieltsCueCard => Tr.drillCueCard,
                        DrillType.shadowing => Tr.drillShadowing,
                      }),
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: TiloraTheme.deepIndigo,
                      ),
                    ),
                    Text(
                      '${drill.title}. ${s(Tr.drillTimes, {
                            'prep': drill.prepSeconds,
                            'speak': drill.speakSeconds,
                          })}',
                      style: const TextStyle(fontSize: 13, color: TiloraTheme.mutedText),
                    ),
                    const SizedBox(height: 10),
                    Text(drill.promptText),
                    for (final point in drill.taskPoints)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text('• $point'),
                      ),
                    const SizedBox(height: 10),
                    for (final tip in drill.tips[vm.uiLang] ?? const <String>[])
                      Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: Text(tip, style: const TextStyle(color: TiloraTheme.emeraldTeal)),
                      ),
                    const SizedBox(height: 8),
                    FilledButton(
                      onPressed: () =>
                          _activeDrillId == drill.id ? _stopCountdown() : _startCountdown(drill),
                      style: FilledButton.styleFrom(
                        backgroundColor: _activeDrillId == drill.id
                            ? TiloraTheme.danger
                            : TiloraTheme.emeraldTeal,
                      ),
                      child: Text(_timerLabel(s, drill)),
                    ),
                  ],
                ),
              ),
            ),
          ),
        if (vm.session.status == SessionStatus.signedIn) _BrokerChat(chat: vm.brokerChat, s: s),
      ],
    );
  }
}

class _BrokerChat extends StatefulWidget {
  const _BrokerChat({required this.chat, required this.s});

  final BrokerChatViewModel chat;
  final AppStrings s;

  @override
  State<_BrokerChat> createState() => _BrokerChatState();
}

class _BrokerChatState extends State<_BrokerChat> {
  final TextEditingController _message = TextEditingController();

  @override
  void dispose() {
    _message.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _message.text;
    if (text.trim().isEmpty || widget.chat.sending) return;
    _message.clear();
    final answered = await widget.chat.send(text);
    if (!answered && mounted && _message.text.isEmpty) _message.text = text;
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.s;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: ListenableBuilder(
          listenable: widget.chat,
          builder: (context, _) => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                s(Tr.brokerTitle),
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w800,
                  color: TiloraTheme.deepIndigo,
                ),
              ),
              const SizedBox(height: 4),
              Text(s(Tr.brokerHint), style: const TextStyle(color: TiloraTheme.mutedText)),
              const SizedBox(height: 10),
              for (final line in widget.chat.lines)
                Align(
                  alignment: line.fromLearner ? Alignment.centerRight : Alignment.centerLeft,
                  child: Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: line.fromLearner ? const Color(0xFFE1EFF0) : TiloraTheme.iceBg,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(line.text),
                  ),
                ),
              if (widget.chat.problem case final problem?)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: ProblemText(s(problem)),
                ),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _message,
                      maxLength: 1000,
                      textInputAction: TextInputAction.send,
                      onSubmitted: (_) => _send(),
                      decoration: InputDecoration(
                        border: const OutlineInputBorder(),
                        isDense: true,
                        counterText: '',
                        hintText: s(Tr.typeHint),
                      ),
                    ),
                  ),
                  IconButton(
                    onPressed: widget.chat.sending ? null : _send,
                    tooltip: s(Tr.send),
                    icon: widget.chat.sending
                        ? const SizedBox.square(
                            dimension: 22,
                            child: CircularProgressIndicator(strokeWidth: 2.5),
                          )
                        : const Icon(Icons.send),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

import 'package:flutter/material.dart';
import '../../../../domain/models/phonetic_rule.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/tilora_theme.dart';
import '../../home/view_models/app_view_model.dart';

class LiveCoachView extends StatelessWidget {
  const LiveCoachView({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  Widget build(BuildContext context) {
    final s = AppStrings.of(viewModel.uiLang);
    final traffic10Min = viewModel.audioPipeline.estimateTrafficMb(600);
    final res = viewModel.liveCoachResult;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        s.liveCoachTitle,
                        style: const TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w800,
                          color: TiloraTheme.deepIndigo,
                        ),
                      ),
                    ),
                    SegmentedButton<AccentTarget>(
                      segments: const [
                        ButtonSegment(value: AccentTarget.us, label: Text('US')),
                        ButtonSegment(value: AccentTarget.uk, label: Text('UK')),
                      ],
                      selected: {viewModel.targetAccent},
                      onSelectionChanged: (sel) => viewModel.setAccentTarget(sel.first),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  s.liveCoachSubtitle,
                  style: const TextStyle(fontSize: 13, color: Color(0xFF5A6B82)),
                ),
                const SizedBox(height: 20),
                Center(
                  child: InkWell(
                    onTap: () => viewModel.simulate3gReconnect(),
                    borderRadius: BorderRadius.circular(60),
                    child: Container(
                      width: 112,
                      height: 112,
                      decoration: const BoxDecoration(
                        shape: BoxShape.circle,
                        gradient: LinearGradient(
                          colors: [TiloraTheme.deepIndigo, TiloraTheme.emeraldTeal],
                        ),
                      ),
                      child: const Icon(Icons.mic, size: 46, color: TiloraTheme.pureWhite),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  'Opus 16 kbps + VAD + Dual-Voice TTS • ~${traffic10Min.toStringAsFixed(2)} MB / 10 daq',
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 12, color: TiloraTheme.emeraldTeal, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 12),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(s.optInDatasetLabel, style: const TextStyle(fontSize: 13)),
                  value: viewModel.optInDataset,
                  onChanged: viewModel.setOptInDataset,
                ),
              ],
            ),
          ),
        ),
        if (res != null) ...[
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${res.intelligibilityPct}% • ${res.estimatedCefr}',
                    style: const TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.w900,
                      color: TiloraTheme.deepIndigo,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text('Heard: "${res.heardTranscript}"'),
                  const SizedBox(height: 6),
                  Text(res.spokenFeedbackUz),
                  if (res.betterNativeVariant.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text(
                      '✨ Better: ${res.betterNativeVariant}',
                      style: const TextStyle(
                        fontWeight: FontWeight.w700,
                        color: TiloraTheme.emeraldTeal,
                      ),
                    ),
                  ],
                  if (res.retryTarget.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text(
                      '🎯 Repeat: ${res.retryTarget}',
                      style: const TextStyle(fontWeight: FontWeight.w700, color: Color(0xFF9E6200)),
                    ),
                  ],
                  if (res.aiPartnerReply.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text(
                      '💬 Partner: ${res.aiPartnerReply}',
                      style: const TextStyle(fontWeight: FontWeight.w600, color: TiloraTheme.deepIndigo),
                    ),
                  ],
                  const SizedBox(height: 6),
                  Text(
                    'Native (${viewModel.targetAccent.code}): ${res.nativeDemoPhrase}',
                    style: const TextStyle(
                      fontWeight: FontWeight.w700,
                      color: TiloraTheme.emeraldTeal,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }
}

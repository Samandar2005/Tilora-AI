import 'package:flutter/material.dart';

import '../../../../domain/models/phonetic_rule.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/submit_form.dart';
import '../../../core/tilora_theme.dart';
import '../../auth/view_models/session_view_model.dart';
import '../../auth/views/sign_in_view.dart';
import '../../home/view_models/app_view_model.dart';
import 'conversation_view.dart';

/// The conversation, or what has to happen before it can start.
class LiveCoachView extends StatelessWidget {
  const LiveCoachView({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  Widget build(BuildContext context) {
    final s = AppStrings(viewModel.uiLang);
    return switch (viewModel.session.status) {
      SessionStatus.restoring => const Center(child: CircularProgressIndicator()),
      SessionStatus.signedOut => SignInView(viewModel: viewModel),
      SessionStatus.signedIn => ConversationView(viewModel: viewModel),
      SessionStatus.notConfigured => _Notice(
          title: s(Tr.noServerTitle),
          body: '${s(Tr.noServerBody)}\n\nAPI_BASE_URL', // the build setting that is missing
          hint: s(Tr.offlineHint),
        ),
      SessionStatus.unreachable => _Notice(
          title: s(Tr.offlineTitle),
          body: s(Tr.errorConnection),
          hint: s(Tr.offlineHint),
          action: FilledButton(
            onPressed: viewModel.session.restore,
            child: Text(s(Tr.retry)),
          ),
        ),
    };
  }
}

class _Notice extends StatelessWidget {
  const _Notice({required this.title, required this.body, required this.hint, this.action});

  final String title;
  final String body;
  final String hint;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  title,
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                    color: TiloraTheme.deepIndigo,
                  ),
                ),
                const SizedBox(height: 10),
                ProblemText(body),
                const SizedBox(height: 10),
                Text(hint, style: const TextStyle(color: TiloraTheme.mutedText)),
                if (action case final action?) ...[const SizedBox(height: 16), action],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// American or British English.
class AccentPicker extends StatelessWidget {
  const AccentPicker({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  Widget build(BuildContext context) {
    final s = AppStrings(viewModel.uiLang);
    return SegmentedButton<AccentTarget>(
      showSelectedIcon: false,
      segments: [
        ButtonSegment(value: AccentTarget.us, label: const Text('US'), tooltip: s(Tr.accentUs)),
        ButtonSegment(value: AccentTarget.uk, label: const Text('UK'), tooltip: s(Tr.accentUk)),
      ],
      selected: {viewModel.targetAccent},
      onSelectionChanged: (selected) => viewModel.setAccentTarget(selected.first),
    );
  }
}

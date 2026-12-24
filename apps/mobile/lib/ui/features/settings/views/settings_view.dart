import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../../../../domain/models/account.dart';
import '../../../../domain/models/phonetic_rule.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/tilora_theme.dart';
import '../../auth/view_models/session_view_model.dart';
import '../../home/view_models/app_view_model.dart';
import 'account_dialogs.dart';

class SettingsView extends StatelessWidget {
  const SettingsView({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  Widget build(BuildContext context) {
    final vm = viewModel;
    final s = AppStrings(vm.uiLang);

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        _Section(
          title: s(Tr.language),
          children: [
            Wrap(
              spacing: 8,
              children: [
                for (final lang in UiLang.values)
                  ChoiceChip(
                    label: Text(lang.label),
                    selected: vm.uiLang == lang,
                    onSelected: (_) => vm.setUiLang(lang),
                  ),
              ],
            ),
          ],
        ),
        _Section(
          title: s(Tr.accent),
          children: [
            Wrap(
              spacing: 8,
              children: [
                for (final (accent, name) in [
                  (AccentTarget.us, Tr.accentUs),
                  (AccentTarget.uk, Tr.accentUk),
                ])
                  ChoiceChip(
                    label: Text(s(name)),
                    selected: vm.targetAccent == accent,
                    onSelected: (_) => vm.setAccentTarget(accent),
                  ),
              ],
            ),
          ],
        ),
        if (vm.session.user case final user?) ...[
          _voiceConsent(s),
          _account(context, s, user),
        ] else
          _signedOut(s),
        if (kDebugMode) _ServerAddress(viewModel: vm),
      ],
    );
  }

  Widget _voiceConsent(AppStrings s) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Card(
          child: ListenableBuilder(
            listenable: viewModel.coach,
            builder: (context, _) => SwitchListTile(
              contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              title: Text(s(Tr.voiceConsentTitle)),
              subtitle: Text(s(Tr.voiceConsentBody)),
              value: viewModel.coach.optInDataset,
              onChanged: (value) => viewModel.coach.optInDataset = value,
            ),
          ),
        ),
      );

  Widget _account(BuildContext context, AppStrings s, UserProfile user) {
    final session = viewModel.session;
    return _Section(
      title: s(Tr.account),
      children: [
        Text(
          user.displayName,
          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
        ),
        if (user.username.isNotEmpty)
          Text('@${user.username}', style: const TextStyle(color: TiloraTheme.mutedText)),
        if (user.hasPassword)
          Text(
            user.email.isEmpty ? s(Tr.emailMissing) : user.email,
            style: const TextStyle(color: TiloraTheme.mutedText),
          ),
        const SizedBox(height: 14),
        if (user.hasPassword) ...[
          OutlinedButton(
            onPressed: () => showChangeEmailDialog(context, session: session, s: s),
            child: Text(s(user.email.isEmpty ? Tr.addEmail : Tr.changeEmail)),
          ),
          OutlinedButton(
            onPressed: () => showChangePasswordDialog(context, session: session, s: s),
            child: Text(s(Tr.changePassword)),
          ),
        ],
        OutlinedButton(onPressed: session.signOut, child: Text(s(Tr.signOut))),
        TextButton(
          onPressed: () => showDeleteAccountDialog(context, session: session, s: s),
          style: TextButton.styleFrom(foregroundColor: TiloraTheme.danger),
          child: Text(s(Tr.deleteAccount)),
        ),
      ],
    );
  }

  Widget _signedOut(AppStrings s) => _Section(
        title: s(Tr.account),
        children: switch (viewModel.session.status) {
          SessionStatus.unreachable => [
              Text(s(Tr.errorConnection)),
              const SizedBox(height: 10),
              FilledButton(
                onPressed: viewModel.session.restore,
                child: Text(s(Tr.retry)),
              ),
              OutlinedButton(
                onPressed: viewModel.session.signOut,
                child: Text(s(Tr.signOut)),
              ),
            ],
          SessionStatus.notConfigured => [Text(s(Tr.noServerBody))],
          SessionStatus.restoring => [const LinearProgressIndicator()],
          _ => [
              Text(s(Tr.accountNone)),
              const SizedBox(height: 10),
              FilledButton(
                onPressed: () => viewModel.setTab(AppViewModel.talkTab),
                child: Text(s(Tr.signIn)),
              ),
            ],
        },
      );
}

class _Section extends StatelessWidget {
  const _Section({required this.title, required this.children});

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                title,
                style: const TextStyle(
                  fontWeight: FontWeight.w800,
                  color: TiloraTheme.deepIndigo,
                ),
              ),
              const SizedBox(height: 10),
              ...children,
            ],
          ),
        ),
      ),
    );
  }
}

/// Lets a developer point a debug build at another API. Not part of the app learners get,
/// so its texts are not translated.
class _ServerAddress extends StatefulWidget {
  const _ServerAddress({required this.viewModel});

  final AppViewModel viewModel;

  @override
  State<_ServerAddress> createState() => _ServerAddressState();
}

class _ServerAddressState extends State<_ServerAddress> {
  late final TextEditingController _address =
      TextEditingController(text: widget.viewModel.serverAddress);

  @override
  void dispose() {
    _address.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return _Section(
      title: 'API address (debug build)',
      children: [
        TextField(
          controller: _address,
          autocorrect: false,
          keyboardType: TextInputType.url,
          onSubmitted: widget.viewModel.changeServer,
          decoration: const InputDecoration(border: OutlineInputBorder(), isDense: true),
        ),
        const SizedBox(height: 10),
        OutlinedButton(
          onPressed: () => widget.viewModel.changeServer(_address.text),
          child: const Text('Use this address'),
        ),
      ],
    );
  }
}

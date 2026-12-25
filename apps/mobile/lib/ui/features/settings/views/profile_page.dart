import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../../../../domain/models/account.dart';
import '../../../../domain/models/phonetic_rule.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/pieces.dart';
import '../../auth/view_models/session_view_model.dart';
import '../../auth/views/telegram_door.dart';
import '../../home/view_models/app_view_model.dart';
import 'account_dialogs.dart';
import 'groups_card.dart';
import 'voices_page.dart';

/// Who the learner is, how the app speaks to them, and what happens to their account.
class ProfilePage extends StatelessWidget {
  const ProfilePage({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: viewModel,
    builder: (context, _) {
      final vm = viewModel;
      final s = AppStrings(vm.uiLang);
      final user = vm.session.user;
      return AbrPage(
        title: s(Tr.profile),
        children: [
          if (user != null) ...[
            _Person(user: user, s: s),
            const SizedBox(height: 14),
            GroupsCard(viewModel: vm, s: s),
          ],
          _Section(
            title: s(Tr.language),
            children: [
              Segmented<UiLang>(
                value: vm.uiLang,
                columns: 2,
                onChanged: vm.setUiLang,
                options: [for (final lang in UiLang.values) (lang, lang.label)],
              ),
            ],
          ),
          _Section(
            title: s(Tr.accent),
            children: [
              Segmented<AccentTarget>(
                value: vm.targetAccent,
                onChanged: vm.setAccentTarget,
                options: [(AccentTarget.us, s(Tr.accentUs)), (AccentTarget.uk, s(Tr.accentUk))],
              ),
            ],
          ),
          if (user != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 14),
              child: RowsCard(
                children: [
                  LinkRow(
                    title: s(Tr.voiceReader),
                    text: '',
                    onTap: () => openPage<void>(context, VoicesPage(viewModel: vm)),
                  ),
                ],
              ),
            ),
          _Section(
            title: s(Tr.theme),
            children: [
              Segmented<ThemeMode>(
                value: vm.themeMode,
                onChanged: (mode) => vm.settings.themeMode = mode,
                options: [
                  (ThemeMode.system, s(Tr.themeSystem)),
                  (ThemeMode.light, s(Tr.themeLight)),
                  (ThemeMode.dark, s(Tr.themeDark)),
                ],
              ),
            ],
          ),
          if (user != null) ...[
            _Section(
              title: 'Telegram',
              children: [
                Text(
                  s(user.hasTelegram ? Tr.tgLinked : Tr.tgLinkAbout),
                  style: AbrText.small.copyWith(color: Abr.of(context).muted),
                ),
                if (!user.hasTelegram) ...[
                  const SizedBox(height: 12),
                  TelegramDoorPanel(viewModel: vm),
                ],
              ],
            ),
            _voiceConsent(s),
            _account(context, s, user),
          ] else
            _signedOut(context, s),
          if (kDebugMode) _ServerAddress(viewModel: vm),
        ],
      );
    },
  );

  Widget _voiceConsent(AppStrings s) => Padding(
    padding: const EdgeInsets.only(bottom: 14),
    child: AbrCard(
      padding: EdgeInsets.zero,
      child: ListenableBuilder(
        listenable: viewModel.coach,
        builder: (context, _) => SwitchListTile(
          contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 8),
          title: Text(s(Tr.voiceConsentTitle), style: AbrText.strong),
          subtitle: Text(
            s(Tr.voiceConsentBody),
            style: AbrText.small.copyWith(color: Abr.of(context).muted),
          ),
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
        if (user.hasPassword) ...[
          Text(
            user.email.isEmpty ? s(Tr.emailMissing) : user.email,
            style: AbrText.small.copyWith(color: Abr.of(context).muted),
          ),
          const SizedBox(height: 12),
          FilledButton.tonal(
            onPressed: () => showChangeEmailDialog(context, session: session, s: s),
            child: Text(s(user.email.isEmpty ? Tr.addEmail : Tr.changeEmail)),
          ),
          const SizedBox(height: 8),
          FilledButton.tonal(
            onPressed: () => showChangePasswordDialog(context, session: session, s: s),
            child: Text(s(Tr.changePassword)),
          ),
          const SizedBox(height: 8),
        ],
        TextButton(onPressed: session.signOut, child: Text(s(Tr.signOut))),
        TextButton(
          onPressed: () => showDeleteAccountDialog(context, session: session, s: s),
          style: TextButton.styleFrom(foregroundColor: Abr.of(context).weak),
          child: Text(s(Tr.deleteAccount)),
        ),
      ],
    );
  }

  Widget _signedOut(BuildContext context, AppStrings s) => _Section(
    title: s(Tr.account),
    children: switch (viewModel.session.status) {
      SessionStatus.unreachable => [
        Text(s(Tr.errorConnection)),
        const SizedBox(height: 12),
        FilledButton(onPressed: viewModel.session.restore, child: Text(s(Tr.retry))),
        TextButton(onPressed: viewModel.session.signOut, child: Text(s(Tr.signOut))),
      ],
      SessionStatus.notConfigured => [Text(s(Tr.noServerBody))],
      SessionStatus.restoring => [const LinearProgressIndicator()],
      _ => [
        Text(s(Tr.accountNone)),
        const SizedBox(height: 12),
        FilledButton(
          onPressed: () {
            viewModel.setTab(AppTab.today);
            Navigator.of(context).popUntil((route) => route.isFirst);
          },
          child: Text(s(Tr.signIn)),
        ),
      ],
    },
  );
}

class _Person extends StatelessWidget {
  const _Person({required this.user, required this.s});

  final UserProfile user;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    Widget stat(String value, Tr label) => Expanded(
      child: Column(
        children: [
          Text(
            value,
            style: const TextStyle(
              fontSize: 22,
              fontWeight: FontWeight.w700,
              fontFeatures: AbrText.tabular,
            ),
          ),
          Text(
            s(label),
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 13, height: 1.3, color: abr.muted),
          ),
        ],
      ),
    );
    return AbrCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Avatar(user.displayName, size: 64),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(user.displayName, style: AbrText.title),
                    Text(
                      [
                        if (user.username.isNotEmpty) '@${user.username}',
                        s(user.isPro ? Tr.planPro : Tr.planFree),
                      ].join(' · '),
                      style: AbrText.small.copyWith(color: abr.muted),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 18),
          LevelScale(user.level),
          const SizedBox(height: 18),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              stat(user.clearPercent == null ? '–' : '${user.clearPercent}%', Tr.statClear),
              const SizedBox(width: 12),
              stat('${user.turns}', Tr.statTurns),
            ],
          ),
        ],
      ),
    );
  }
}

class _Section extends StatelessWidget {
  const _Section({required this.title, required this.children});

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 14),
    child: AbrCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(title, style: AbrText.strong),
          const SizedBox(height: 10),
          ...children,
        ],
      ),
    ),
  );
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
  late final TextEditingController _address = TextEditingController(
    text: widget.viewModel.serverAddress,
  );

  @override
  void dispose() {
    _address.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => _Section(
    title: 'API address (debug build)',
    children: [
      TextField(
        controller: _address,
        autocorrect: false,
        keyboardType: TextInputType.url,
        onSubmitted: widget.viewModel.changeServer,
      ),
      const SizedBox(height: 10),
      FilledButton.tonal(
        onPressed: () => widget.viewModel.changeServer(_address.text),
        child: const Text('Use this address'),
      ),
    ],
  );
}

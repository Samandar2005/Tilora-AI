import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../../../../domain/models/phonetic_rule.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/pieces.dart';
import '../../../core/silk.dart';
import '../../../core/submit_form.dart';
import '../../home/view_models/app_view_model.dart';
import 'telegram_door.dart';

enum _Mode { signIn, register, forgotPassword }

/// Signing in, creating an account and asking for a password reset, under a curtain of silk.
class SignInView extends StatefulWidget {
  const SignInView({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  State<SignInView> createState() => _SignInViewState();
}

class _SignInViewState extends State<SignInView> {
  final TextEditingController _identifier = TextEditingController();
  final TextEditingController _password = TextEditingController();
  final TextEditingController _displayName = TextEditingController();
  final TextEditingController _username = TextEditingController();
  final TextEditingController _email = TextEditingController();

  _Mode _mode = _Mode.signIn;
  bool _resetSent = false;

  /// A number is on the screen and waits to be picked in Telegram.
  bool _atDoor = false;

  @override
  void dispose() {
    for (final controller in [_identifier, _password, _displayName, _username, _email]) {
      controller.dispose();
    }
    super.dispose();
  }

  void _show(_Mode mode) => setState(() {
    _mode = mode;
    _resetSent = false;
  });

  @override
  Widget build(BuildContext context) {
    final vm = widget.viewModel;
    final s = AppStrings(vm.uiLang);
    final abr = Abr.of(context);
    return ListView(
      padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 24),
      children: [
        SizedBox(
          height: (MediaQuery.sizeOf(context).height * 0.25).clamp(130, 260),
          // The clock and the battery stand on the silk until it is scrolled away
          child: AnnotatedRegion(
            value: systemBarsOn(Brightness.dark),
            child: const Silk(SilkPose.curtain, unroll: true),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 22, 20, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  const BrandMark(),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Tilora', style: AbrText.page.copyWith(fontSize: 26)),
                        Text(s(Tr.slogan), style: AbrText.small.copyWith(color: abr.muted)),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 26),
              if (_mode != _Mode.forgotPassword)
                TelegramDoorPanel(
                  viewModel: vm,
                  onWaiting: (isWaiting) => setState(() => _atDoor = isWaiting),
                ),
              if (!_atDoor) ...[
                if (_mode != _Mode.forgotPassword) _Or(s(Tr.or)),
                Semantics(
                  header: true,
                  child: Text(
                    s(switch (_mode) {
                      _Mode.signIn => Tr.signInTitle,
                      _Mode.register => Tr.createAccount,
                      _Mode.forgotPassword => Tr.forgotPassword,
                    }),
                    style: AbrText.title.copyWith(fontSize: 21),
                  ),
                ),
                const SizedBox(height: 14),
                if (vm.session.endedByServer && _mode == _Mode.signIn) ...[
                  ProblemNote(s(Tr.errorSessionEnded)),
                  const SizedBox(height: 14),
                ],
                ...switch (_mode) {
                  _Mode.signIn => _signIn(s),
                  _Mode.register => _register(s),
                  _Mode.forgotPassword => _forgotPassword(s),
                },
              ],
              const SizedBox(height: 22),
              Text(
                s(Tr.offlineHint),
                textAlign: TextAlign.center,
                style: AbrText.small.copyWith(color: abr.muted),
              ),
              const SizedBox(height: 18),
              Segmented<UiLang>(
                value: vm.uiLang,
                columns: 2,
                onChanged: vm.setUiLang,
                options: [for (final lang in UiLang.values) (lang, lang.label)],
              ),
              if (kDebugMode)
                TextButton(
                  // Developers only: this branch does not exist in profile and release builds
                  onPressed: () => vm.session
                      .signInDemo(vm.uiLang)
                      .catchError((Object e) => debugPrint('Demo sign-in failed: $e')),
                  child: const Text('Demo account (debug build)'),
                ),
            ],
          ),
        ),
      ],
    );
  }

  List<Widget> _signIn(AppStrings s) => [
    SubmitForm(
      key: const ValueKey(_Mode.signIn),
      strings: s,
      submitLabel: s(Tr.signIn),
      onSubmit: () => widget.viewModel.session.signIn(_identifier.text, _password.text),
      children: [
        TextFormField(
          controller: _identifier,
          autocorrect: false,
          keyboardType: TextInputType.emailAddress,
          textInputAction: TextInputAction.next,
          autofillHints: const [AutofillHints.username, AutofillHints.email],
          validator: _required(s),
          decoration: _decoration(s(Tr.usernameOrEmail)),
        ),
        PasswordField(strings: s, controller: _password, label: s(Tr.password)),
      ],
    ),
    const SizedBox(height: 10),
    FilledButton.tonal(onPressed: () => _show(_Mode.register), child: Text(s(Tr.createAccount))),
    TextButton(onPressed: () => _show(_Mode.forgotPassword), child: Text(s(Tr.forgotPassword))),
  ];

  List<Widget> _register(AppStrings s) => [
    SubmitForm(
      key: const ValueKey(_Mode.register),
      strings: s,
      submitLabel: s(Tr.createAccount),
      onSubmit: () => widget.viewModel.session.register(
        username: _username.text,
        displayName: _displayName.text,
        password: _password.text,
        email: _email.text,
        uiLang: widget.viewModel.uiLang,
        accent: widget.viewModel.targetAccent,
      ),
      children: [
        TextFormField(
          controller: _displayName,
          maxLength: 60,
          textCapitalization: TextCapitalization.words,
          textInputAction: TextInputAction.next,
          autofillHints: const [AutofillHints.name],
          validator: _required(s),
          decoration: _decoration(s(Tr.displayName)),
        ),
        TextFormField(
          controller: _username,
          maxLength: 32,
          autocorrect: false,
          textInputAction: TextInputAction.next,
          autofillHints: const [AutofillHints.newUsername],
          validator: (value) => (value ?? '').trim().length < 3 ? s(Tr.needUsername) : null,
          decoration: _decoration(s(Tr.username)),
        ),
        EmailField(strings: s, controller: _email, isRequired: false),
        PasswordField(strings: s, controller: _password, label: s(Tr.password), isNew: true),
      ],
    ),
    TextButton(onPressed: () => _show(_Mode.signIn), child: Text(s(Tr.signIn))),
  ];

  List<Widget> _forgotPassword(AppStrings s) => [
    if (_resetSent)
      Text(s(Tr.forgotSent))
    else
      SubmitForm(
        key: const ValueKey(_Mode.forgotPassword),
        strings: s,
        submitLabel: s(Tr.forgotSend),
        onSubmit: () async {
          await widget.viewModel.session.requestPasswordReset(_email.text);
          if (mounted) setState(() => _resetSent = true);
        },
        children: [
          Text(s(Tr.forgotHint)),
          EmailField(strings: s, controller: _email),
        ],
      ),
    TextButton(onPressed: () => _show(_Mode.signIn), child: Text(s(Tr.signIn))),
  ];

  FormFieldValidator<String> _required(AppStrings s) =>
      (value) => (value ?? '').trim().isEmpty ? s(Tr.needValue) : null;

  InputDecoration _decoration(String label) => InputDecoration(labelText: label, counterText: '');
}

/// Between two ways to sign in.
class _Or extends StatelessWidget {
  const _Or(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final line = Expanded(child: Divider(color: abr.line, height: 1));
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 18),
      child: Row(
        children: [
          line,
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Text(text, style: AbrText.small.copyWith(color: abr.muted)),
          ),
          line,
        ],
      ),
    );
  }
}

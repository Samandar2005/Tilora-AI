import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../../../../l10n/app_strings.dart';
import '../../../core/submit_form.dart';
import '../../../core/tilora_theme.dart';
import '../../home/view_models/app_view_model.dart';

enum _Mode { signIn, register, forgotPassword }

/// Signing in, creating an account and asking for a password reset.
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

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  s(switch (_mode) {
                    _Mode.signIn => Tr.signInTitle,
                    _Mode.register => Tr.createAccount,
                    _Mode.forgotPassword => Tr.forgotPassword,
                  }),
                  style: const TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w800,
                    color: TiloraTheme.deepIndigo,
                  ),
                ),
                const SizedBox(height: 16),
                if (vm.session.endedByServer && _mode == _Mode.signIn) ...[
                  ProblemText(s(Tr.errorSessionEnded)),
                  const SizedBox(height: 16),
                ],
                ...switch (_mode) {
                  _Mode.signIn => _signIn(s),
                  _Mode.register => _register(s),
                  _Mode.forgotPassword => _forgotPassword(s),
                },
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Text(
          s(Tr.offlineHint),
          textAlign: TextAlign.center,
          style: const TextStyle(color: TiloraTheme.mutedText),
        ),
        if (kDebugMode)
          TextButton(
            // Developers only: this branch does not exist in profile and release builds
            onPressed: () => vm.session.signInDemo(vm.uiLang).catchError(
                  (Object e) => debugPrint('Demo sign-in failed: $e'),
                ),
            child: const Text('Demo account (debug build)'),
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
        const SizedBox(height: 8),
        TextButton(
          onPressed: () => _show(_Mode.forgotPassword),
          child: Text(s(Tr.forgotPassword)),
        ),
        OutlinedButton(
          onPressed: () => _show(_Mode.register),
          child: Text(s(Tr.createAccount)),
        ),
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
              validator: (value) =>
                  (value ?? '').trim().length < 3 ? s(Tr.needUsername) : null,
              decoration: _decoration(s(Tr.username)),
            ),
            EmailField(strings: s, controller: _email, isRequired: false),
            PasswordField(
              strings: s,
              controller: _password,
              label: s(Tr.password),
              isNew: true,
            ),
          ],
        ),
        const SizedBox(height: 8),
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
        const SizedBox(height: 8),
        TextButton(onPressed: () => _show(_Mode.signIn), child: Text(s(Tr.signIn))),
      ];

  FormFieldValidator<String> _required(AppStrings s) =>
      (value) => (value ?? '').trim().isEmpty ? s(Tr.needValue) : null;

  InputDecoration _decoration(String label) => InputDecoration(
        border: const OutlineInputBorder(),
        labelText: label,
        counterText: '',
      );
}

import 'package:flutter/material.dart';

import '../../../../l10n/app_strings.dart';
import '../../../core/submit_form.dart';
import '../../auth/view_models/session_view_model.dart';

Future<void> showChangePasswordDialog(
  BuildContext context, {
  required SessionViewModel session,
  required AppStrings s,
}) =>
    _showAccountDialog(
      context,
      doneMessage: s(Tr.passwordChanged),
      builder: (close) => _ChangePasswordDialog(session: session, s: s, onDone: close),
    );

Future<void> showChangeEmailDialog(
  BuildContext context, {
  required SessionViewModel session,
  required AppStrings s,
}) =>
    _showAccountDialog(
      context,
      doneMessage: s(Tr.emailSaved),
      builder: (close) => _ChangeEmailDialog(session: session, s: s, onDone: close),
    );

Future<void> showDeleteAccountDialog(
  BuildContext context, {
  required SessionViewModel session,
  required AppStrings s,
}) =>
    _showAccountDialog(
      context,
      doneMessage: s(Tr.accountDeleted),
      builder: (close) => _DeleteAccountDialog(session: session, s: s, onDone: close),
    );

/// Shows a dialog and, once it has done its work, a short confirmation under it.
Future<void> _showAccountDialog(
  BuildContext context, {
  required String doneMessage,
  required Widget Function(VoidCallback close) builder,
}) async {
  final messenger = ScaffoldMessenger.of(context);
  final done = await showDialog<bool>(
    context: context,
    builder: (context) => builder(() => Navigator.of(context).pop(true)),
  );
  if (done ?? false) messenger.showSnackBar(SnackBar(content: Text(doneMessage)));
}

class _ChangePasswordDialog extends StatefulWidget {
  const _ChangePasswordDialog({required this.session, required this.s, required this.onDone});

  final SessionViewModel session;
  final AppStrings s;
  final VoidCallback onDone;

  @override
  State<_ChangePasswordDialog> createState() => _ChangePasswordDialogState();
}

class _ChangePasswordDialogState extends State<_ChangePasswordDialog> {
  final TextEditingController _current = TextEditingController();
  final TextEditingController _next = TextEditingController();

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.s;
    return AlertDialog(
      scrollable: true,
      title: Text(s(Tr.changePassword)),
      content: SubmitForm(
        strings: s,
        submitLabel: s(Tr.save),
        onSubmit: () async {
          await widget.session.changePassword(
            currentPassword: _current.text,
            newPassword: _next.text,
          );
          if (mounted) widget.onDone();
        },
        children: [
          PasswordField(strings: s, controller: _current, label: s(Tr.currentPassword)),
          PasswordField(strings: s, controller: _next, label: s(Tr.newPassword), isNew: true),
        ],
      ),
      actions: [_CancelButton(s: s)],
    );
  }
}

class _ChangeEmailDialog extends StatefulWidget {
  const _ChangeEmailDialog({required this.session, required this.s, required this.onDone});

  final SessionViewModel session;
  final AppStrings s;
  final VoidCallback onDone;

  @override
  State<_ChangeEmailDialog> createState() => _ChangeEmailDialogState();
}

class _ChangeEmailDialogState extends State<_ChangeEmailDialog> {
  final TextEditingController _email = TextEditingController();
  final TextEditingController _password = TextEditingController();
  late final bool _isNew = widget.session.user?.email.isEmpty ?? true;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.s;
    return AlertDialog(
      scrollable: true,
      title: Text(s(_isNew ? Tr.addEmail : Tr.changeEmail)),
      content: SubmitForm(
        strings: s,
        submitLabel: s(Tr.save),
        onSubmit: () async {
          await widget.session.changeEmail(email: _email.text, password: _password.text);
          if (mounted) widget.onDone();
        },
        children: [
          EmailField(strings: s, controller: _email),
          PasswordField(strings: s, controller: _password, label: s(Tr.currentPassword)),
        ],
      ),
      actions: [_CancelButton(s: s)],
    );
  }
}

class _DeleteAccountDialog extends StatefulWidget {
  const _DeleteAccountDialog({required this.session, required this.s, required this.onDone});

  final SessionViewModel session;
  final AppStrings s;
  final VoidCallback onDone;

  @override
  State<_DeleteAccountDialog> createState() => _DeleteAccountDialogState();
}

class _DeleteAccountDialogState extends State<_DeleteAccountDialog> {
  final TextEditingController _password = TextEditingController();
  late final bool _hasPassword = widget.session.user?.hasPassword ?? true;

  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.s;
    return AlertDialog(
      scrollable: true,
      title: Text(s(Tr.deleteTitle)),
      content: SubmitForm(
        strings: s,
        submitLabel: s(Tr.deleteConfirm),
        destructive: true,
        onSubmit: () async {
          await widget.session.deleteAccount(password: _hasPassword ? _password.text : null);
          if (mounted) widget.onDone();
        },
        children: [
          Text(s(Tr.deleteWarning)),
          if (_hasPassword)
            PasswordField(strings: s, controller: _password, label: s(Tr.password)),
        ],
      ),
      actions: [_CancelButton(s: s)],
    );
  }
}

class _CancelButton extends StatelessWidget {
  const _CancelButton({required this.s});

  final AppStrings s;

  @override
  Widget build(BuildContext context) => TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: Text(s(Tr.cancel)),
      );
}

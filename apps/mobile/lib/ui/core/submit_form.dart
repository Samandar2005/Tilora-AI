import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../data/services/tilora_api_service.dart';
import '../../l10n/app_strings.dart';
import 'abr.dart';
import 'error_text.dart';

/// Fields with one button under them. Sends once at a time and shows why it failed,
/// next to the button and in the learner's language.
class SubmitForm extends StatefulWidget {
  const SubmitForm({
    super.key,
    required this.strings,
    required this.children,
    required this.submitLabel,
    required this.onSubmit,
    this.destructive = false,
  });

  final AppStrings strings;
  final List<Widget> children;
  final String submitLabel;

  /// Runs once the fields are valid. An [ApiException] is shown in the form.
  final Future<void> Function() onSubmit;
  final bool destructive;

  /// Sends the form around a field, for the key that ends typing in its last field.
  static void submit(BuildContext context) =>
      context.findAncestorStateOfType<_SubmitFormState>()?._submit();

  @override
  State<SubmitForm> createState() => _SubmitFormState();
}

class _SubmitFormState extends State<SubmitForm> {
  final GlobalKey<FormState> _form = GlobalKey<FormState>();
  bool _sending = false;
  Tr? _problem;

  Future<void> _submit() async {
    if (_sending || !_form.currentState!.validate()) return;
    setState(() {
      _sending = true;
      _problem = null;
    });
    Tr? problem;
    try {
      await widget.onSubmit();
      TextInput.finishAutofillContext();
    } on ApiException catch (e) {
      problem = e.error.text;
    }
    if (!mounted) return;
    setState(() {
      _sending = false;
      _problem = problem;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Form(
      key: _form,
      child: AutofillGroup(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final child in widget.children)
              Padding(padding: const EdgeInsets.only(bottom: 14), child: child),
            if (_problem case final problem?)
              Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: ProblemNote(widget.strings(problem)),
              ),
            FilledButton(
              onPressed: _sending ? null : _submit,
              style: widget.destructive
                  ? FilledButton.styleFrom(
                      backgroundColor: Abr.of(context).weak,
                      foregroundColor: Abr.of(context).surface,
                    )
                  : null,
              child: _sending
                  ? const SizedBox.square(
                      dimension: 20,
                      child: CircularProgressIndicator(strokeWidth: 2.5),
                    )
                  : Text(widget.submitLabel, textAlign: TextAlign.center),
            ),
          ],
        ),
      ),
    );
  }
}

/// A message about something that went wrong; screen readers announce it.
class ProblemNote extends StatelessWidget {
  const ProblemNote(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
      decoration: BoxDecoration(
        color: Abr.of(context).weakSoft,
        borderRadius: BorderRadius.circular(10),
      ),
      child: Text(text, style: const TextStyle(fontSize: 15, height: 1.4)),
    ),
  );
}

class EmailField extends StatelessWidget {
  const EmailField({
    super.key,
    required this.strings,
    required this.controller,
    this.isRequired = true,
  });

  final AppStrings strings;
  final TextEditingController controller;
  final bool isRequired;

  @override
  Widget build(BuildContext context) => TextFormField(
    controller: controller,
    autocorrect: false,
    keyboardType: TextInputType.emailAddress,
    textInputAction: TextInputAction.next,
    autofillHints: const [AutofillHints.email],
    validator: (value) {
      final email = (value ?? '').trim();
      if (email.isEmpty) return isRequired ? strings(Tr.needValue) : null;
      return RegExp(r'^\S+@\S+\.\S+$').hasMatch(email) ? null : strings(Tr.needEmail);
    },
    decoration: InputDecoration(labelText: strings(isRequired ? Tr.email : Tr.emailOptional)),
  );
}

class PasswordField extends StatefulWidget {
  const PasswordField({
    super.key,
    required this.strings,
    required this.controller,
    required this.label,
    this.isNew = false,
    this.isLast = true,
  });

  final AppStrings strings;
  final TextEditingController controller;
  final String label;

  /// Whether a password is being chosen, and not only typed in again.
  final bool isNew;

  /// Whether the form is complete with it, so that the keyboard can send it.
  final bool isLast;

  @override
  State<PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<PasswordField> {
  static const int _minLength = 6; // the server's rule
  bool _hidden = true;

  @override
  Widget build(BuildContext context) {
    final s = widget.strings;
    return TextFormField(
      controller: widget.controller,
      obscureText: _hidden,
      autocorrect: false,
      enableSuggestions: false,
      textInputAction: widget.isLast ? TextInputAction.done : TextInputAction.next,
      onFieldSubmitted: widget.isLast ? (_) => SubmitForm.submit(context) : null,
      autofillHints: [widget.isNew ? AutofillHints.newPassword : AutofillHints.password],
      validator: (value) {
        final password = value ?? '';
        if (password.isEmpty) return s(Tr.needValue);
        return widget.isNew && password.length < _minLength ? s(Tr.needPassword) : null;
      },
      decoration: InputDecoration(
        labelText: widget.label,
        suffixIcon: IconButton(
          onPressed: () => setState(() => _hidden = !_hidden),
          tooltip: s(_hidden ? Tr.passwordShow : Tr.passwordHide),
          color: Abr.of(context).muted,
          icon: Icon(_hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined),
        ),
      ),
    );
  }
}

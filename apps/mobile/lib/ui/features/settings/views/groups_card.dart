import 'package:flutter/material.dart';

import '../../../../data/services/tilora_api_service.dart';
import '../../../../domain/models/account.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/error_text.dart';
import '../../../core/pieces.dart';
import '../../../core/submit_form.dart';
import '../../home/view_models/app_view_model.dart';

/// Joining a teacher's group with a code. Whoever joins is told first what the teacher will see.
class GroupsCard extends StatefulWidget {
  const GroupsCard({super.key, required this.viewModel, required this.s});

  final AppViewModel viewModel;
  final AppStrings s;

  @override
  State<GroupsCard> createState() => _GroupsCardState();
}

class _GroupsCardState extends State<GroupsCard> {
  final TextEditingController _code = TextEditingController();
  StudyGroup? _found;
  String? _leaving;
  bool _isBusy = false;
  Tr? _problem;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() work) async {
    if (_isBusy) return;
    setState(() {
      _isBusy = true;
      _problem = null;
    });
    Tr? problem;
    try {
      await work();
    } on ApiException catch (e) {
      problem = e.error.text;
    }
    if (!mounted) return;
    setState(() {
      _isBusy = false;
      _problem = problem;
    });
  }

  Future<void> _find() => _run(() async {
    if (_code.text.trim().length < 4) return;
    _found = await widget.viewModel.api.findGroup(_code.text);
  });

  Future<void> _join() => _run(() async {
    await widget.viewModel.api.joinGroup(_code.text);
    _found = null;
    _code.clear();
    await widget.viewModel.hub.open(); // homework may open scenes, too
  });

  Future<void> _leave(StudyGroup group) => _run(() async {
    await widget.viewModel.api.leaveGroup(group.id);
    _leaving = null;
    await widget.viewModel.hub.open();
  });

  @override
  Widget build(BuildContext context) {
    final s = widget.s;
    final abr = Abr.of(context);
    final found = _found;
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: AbrCard(
        child: ListenableBuilder(
          listenable: widget.viewModel.hub,
          builder: (context, _) => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(s(Tr.groupsTitle), style: AbrText.strong),
              for (final group in widget.viewModel.hub.groups)
                Row(
                  children: [
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(group.name, style: AbrText.strong),
                            Text(
                              s(Tr.groupTeacher, {'name': group.teacherName}),
                              style: AbrText.small.copyWith(color: abr.muted),
                            ),
                          ],
                        ),
                      ),
                    ),
                    TextButton(
                      onPressed: _isBusy
                          ? null
                          : () => _leaving == group.id
                                ? _leave(group)
                                : setState(() => _leaving = group.id),
                      style: _leaving == group.id
                          ? TextButton.styleFrom(foregroundColor: abr.weak)
                          : null,
                      child: Text(s(_leaving == group.id ? Tr.groupLeaveSure : Tr.groupLeave)),
                    ),
                  ],
                ),
              const SizedBox(height: 10),
              if (found != null)
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: abr.brandSoft,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(found.name, style: AbrText.strong),
                      Text(s(Tr.groupTeacher, {'name': found.teacherName})),
                      const SizedBox(height: 8),
                      Text(s(Tr.groupConsent), style: AbrText.small),
                      const SizedBox(height: 12),
                      Wrap(
                        spacing: 8,
                        children: [
                          FilledButton(
                            onPressed: _isBusy ? null : _join,
                            child: Text(s(Tr.groupJoin)),
                          ),
                          TextButton(
                            onPressed: () => setState(() => _found = null),
                            child: Text(s(Tr.close)),
                          ),
                        ],
                      ),
                    ],
                  ),
                )
              else
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _code,
                        autocorrect: false,
                        maxLength: 12,
                        textCapitalization: TextCapitalization.characters,
                        onSubmitted: (_) => _find(),
                        decoration: InputDecoration(
                          counterText: '',
                          labelText: s(Tr.groupCode),
                          hintText: 'K7M 2PX',
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    FilledButton.tonal(
                      onPressed: _isBusy ? null : _find,
                      child: Text(s(Tr.groupFind)),
                    ),
                  ],
                ),
              if (_problem case final problem?)
                Padding(padding: const EdgeInsets.only(top: 10), child: ProblemNote(s(problem))),
            ],
          ),
        ),
      ),
    );
  }
}

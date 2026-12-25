import 'dart:async';

import 'package:flutter/material.dart';

import '../../../../data/services/tilora_api_service.dart';
import '../../../../domain/models/account.dart';
import '../../../../l10n/app_strings.dart';
import '../../../core/abr.dart';
import '../../../core/abr_icon.dart';
import '../../../core/error_text.dart';
import '../../../core/submit_form.dart';
import '../../home/view_models/app_view_model.dart';

/// Signing in with Telegram, or giving the signed-in account its Telegram. A number stands here and is
/// picked in the bot, so nobody can be led into opening somebody else's app by a link alone.
class TelegramDoorPanel extends StatefulWidget {
  const TelegramDoorPanel({super.key, required this.viewModel, this.onWaiting});

  final AppViewModel viewModel;

  /// While a number stands here, nothing else should be asked.
  final ValueChanged<bool>? onWaiting;

  static const Duration lookEvery = Duration(seconds: 2);

  @override
  State<TelegramDoorPanel> createState() => _TelegramDoorPanelState();
}

class _TelegramDoorPanelState extends State<TelegramDoorPanel> {
  /// Timers sleep while Telegram is in front, so the answer is asked for on the way back.
  late final AppLifecycleListener _lifecycle = AppLifecycleListener(onResume: _look);

  TelegramDoor? _door;
  Timer? _timer;
  bool _busy = false;
  bool _asking = false;
  Tr? _problem;

  @override
  void initState() {
    super.initState();
    _lifecycle;
  }

  @override
  void dispose() {
    _timer?.cancel();
    _lifecycle.dispose();
    super.dispose();
  }

  void _show(TelegramDoor? door, [Tr? problem]) {
    _timer?.cancel();
    if (!mounted) return;
    setState(() {
      _door = door;
      _problem = problem;
    });
    widget.onWaiting?.call(door != null);
    if (door != null) _timer = Timer(TelegramDoorPanel.lookEvery, _look);
  }

  Future<void> _begin() async {
    setState(() {
      _busy = true;
      _problem = null;
    });
    try {
      _show(await widget.viewModel.session.openTelegramDoor());
    } on ApiException catch (e) {
      _show(null, e.error.text);
    }
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _look() async {
    final door = _door;
    if (door == null || _asking) return;
    _asking = true;
    _timer?.cancel();
    try {
      final opened = await widget.viewModel.passTelegramDoor(door.secret);
      if (_door != door) return;
      if (opened) return _show(null);
    } on ApiException catch (e) {
      if (_door != door) return;
      if (e.error == ApiError.doorGone) return _show(null, e.error.text);
      // A lost connection comes back: go on asking
    } finally {
      _asking = false;
    }
    if (mounted) _timer = Timer(TelegramDoorPanel.lookEvery, _look);
  }

  @override
  Widget build(BuildContext context) {
    final vm = widget.viewModel;
    final s = AppStrings(vm.uiLang);
    final abr = Abr.of(context);
    final door = _door;
    if (door == null) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          FilledButton.tonalIcon(
            onPressed: _busy ? null : _begin,
            icon: const AbrIcon(AbrIcons.telegram),
            label: Text(s(vm.isSignedIn ? Tr.tgLink : Tr.tgSignIn)),
          ),
          if (_problem case final problem?) ...[
            const SizedBox(height: 12),
            ProblemNote(s(problem)),
          ],
        ],
      );
    }
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.fromLTRB(18, 20, 18, 8),
        decoration: BoxDecoration(
          color: abr.brandSoft,
          borderRadius: const BorderRadius.all(Radius.circular(18)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(s(Tr.tgPick), textAlign: TextAlign.center),
            const SizedBox(height: 6),
            Text(
              '${door.number}',
              textAlign: TextAlign.center,
              style: AbrText.page.copyWith(
                fontSize: 60,
                height: 1.1,
                color: abr.brandText,
                fontFeatures: AbrText.tabular,
              ),
            ),
            const SizedBox(height: 14),
            FilledButton.icon(
              onPressed: () => vm.openLink(door.url),
              icon: const AbrIcon(AbrIcons.telegram),
              label: Text(s(Tr.tgOpen)),
            ),
            TextButton(onPressed: () => _show(null), child: Text(s(Tr.cancel))),
          ],
        ),
      ),
    );
  }
}

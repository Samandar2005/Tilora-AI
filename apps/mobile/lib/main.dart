import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import 'config/api_address.dart';
import 'data/local_store.dart';
import 'data/services/tilora_api_service.dart';
import 'data/services/token_store.dart';
import 'data/services/voice_player.dart';
import 'data/services/voice_recorder.dart';
import 'domain/models/phonetic_rule.dart';
import 'l10n/app_strings.dart';
import 'ui/core/abr.dart';
import 'ui/core/pieces.dart';
import 'ui/features/auth/view_models/session_view_model.dart';
import 'ui/features/coach/views/conversation_view.dart';
import 'ui/features/home/view_models/app_view_model.dart';
import 'ui/features/home/views/abr_tab_bar.dart';
import 'ui/features/home/views/today_view.dart';
import 'ui/features/scenes/views/scenes_view.dart';
import 'ui/features/settings/views/profile_page.dart';
import 'ui/features/sounds/sounds_view.dart';
import 'ui/features/words/views/words_view.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  LicenseRegistry.addLicense(() async* {
    for (final (font, file) in [('Onest', 'OFL-Onest'), ('Gentium Book Plus', 'OFL-Gentium')]) {
      yield LicenseEntryWithLineBreaks([
        font,
      ], await rootBundle.loadString('assets/fonts/$file.txt'));
    }
  });
  final viewModel = AppViewModel(
    store: await LocalStore.open(),
    api: TiloraApiService(baseUrl: ApiAddress.current()),
    tokens: const TokenStore(),
    recorder: MicrophoneRecorder(),
    player: SpeakerPlayer(),
  );
  // The page goes on behind the bar at the bottom, as it does on new phones anyway
  unawaited(SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge));
  unawaited(viewModel.session.restore());
  unawaited(viewModel.lookForNewerApp());
  runApp(TiloraMobileApp(viewModel: viewModel));
}

class TiloraMobileApp extends StatefulWidget {
  const TiloraMobileApp({super.key, required this.viewModel});

  final AppViewModel viewModel;

  @override
  State<TiloraMobileApp> createState() => _TiloraMobileAppState();
}

class _TiloraMobileAppState extends State<TiloraMobileApp> {
  final GlobalKey<NavigatorState> _navigator = GlobalKey<NavigatorState>();
  late final AppLifecycleListener _lifecycle;
  late bool _wasSignedIn;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(onHide: () => unawaited(widget.viewModel.quiet()));
    _wasSignedIn = widget.viewModel.isSignedIn;
    widget.viewModel.session.addListener(_onSession);
  }

  /// Pages of an account that has just been left are closed.
  void _onSession() {
    final session = widget.viewModel.session;
    if (_wasSignedIn && session.status == SessionStatus.signedOut && session.endedByServer) {
      _navigator.currentState?.popUntil((route) => route.isFirst);
    }
    _wasSignedIn = session.status == SessionStatus.signedIn;
  }

  @override
  void dispose() {
    widget.viewModel.session.removeListener(_onSession);
    _lifecycle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final viewModel = widget.viewModel;
    return ListenableBuilder(
      listenable: viewModel,
      builder: (context, _) => MaterialApp(
        title: 'Tilora',
        debugShowCheckedModeBanner: false,
        navigatorKey: _navigator,
        theme: abrTheme(Brightness.light),
        darkTheme: abrTheme(Brightness.dark),
        themeMode: viewModel.themeMode,
        // For the texts Flutter itself shows, such as "Copy" and "Paste"
        locale: switch (viewModel.uiLang) {
          UiLang.uzLatn || UiLang.uzCyrl => const Locale('uz'),
          UiLang.ru => const Locale('ru'),
          UiLang.en => const Locale('en'),
        },
        supportedLocales: const [Locale('uz'), Locale('ru'), Locale('en')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        builder: (context, page) =>
            AnnotatedRegion(value: systemBarsOn(Theme.of(context).brightness), child: page!),
        home: _Home(viewModel: viewModel),
      ),
    );
  }
}

class _Home extends StatelessWidget {
  const _Home({required this.viewModel});

  final AppViewModel viewModel;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: viewModel,
    builder: (context, _) {
      final s = AppStrings(viewModel.uiLang);
      final account = _AccountButton(viewModel: viewModel, s: s);
      return Scaffold(
        extendBody: true,
        body: AnimatedSwitcher(
          duration: motion(context, 260),
          switchInCurve: Curves.easeOutCubic,
          // The last page goes at once, and the next one comes out from under a veil. To fade a page
          // itself the phone would paint all of it twice, with the silk that moves on it.
          layoutBuilder: (page, _) => page ?? const SizedBox.shrink(),
          transitionBuilder: (page, animation) => Stack(
            fit: StackFit.expand,
            children: [
              SlideTransition(
                position: Tween(begin: const Offset(0, 0.02), end: Offset.zero).animate(animation),
                child: page,
              ),
              _Veil(animation),
            ],
          ),
          child: KeyedSubtree(
            key: ValueKey(viewModel.tab),
            child: switch (viewModel.tab) {
              AppTab.today => TodayView(viewModel: viewModel, accountButton: account),
              AppTab.talk =>
                viewModel.isSignedIn
                    ? ConversationView(viewModel: viewModel)
                    : _NeedsAccount(viewModel: viewModel, s: s),
              AppTab.words => WordsView(viewModel: viewModel, accountButton: account),
              AppTab.sounds => SoundsView(viewModel: viewModel, accountButton: account),
              AppTab.scenes => ScenesView(viewModel: viewModel, accountButton: account),
            },
          ),
        ),
        bottomNavigationBar: AbrTabBar(viewModel: viewModel, s: s),
      );
    },
  );
}

/// The colour of the page over all of it, thinner and thinner.
class _Veil extends AnimatedWidget {
  const _Veil(Animation<double> animation) : super(listenable: animation);

  @override
  Widget build(BuildContext context) {
    final left = 1 - (listenable as Animation<double>).value;
    if (left <= 0) return const SizedBox.shrink();
    return IgnorePointer(
      child: ColoredBox(color: Abr.of(context).bg.withValues(alpha: left)),
    );
  }
}

class _AccountButton extends StatelessWidget {
  const _AccountButton({required this.viewModel, required this.s});

  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) => IconButton(
    onPressed: () => openPage<void>(context, ProfilePage(viewModel: viewModel)),
    tooltip: s(Tr.profile),
    padding: const EdgeInsets.all(4),
    icon: Avatar(viewModel.session.user?.displayName ?? ''),
  );
}

/// What a part that needs an account shows without one.
class _NeedsAccount extends StatelessWidget {
  const _NeedsAccount({required this.viewModel, required this.s});

  final AppViewModel viewModel;
  final AppStrings s;

  @override
  Widget build(BuildContext context) {
    final status = viewModel.session.status;
    if (status == SessionStatus.restoring) return const Center(child: CircularProgressIndicator());
    final isOffline = status == SessionStatus.unreachable;
    return AbrPage(
      title: s(Tr.tabTalk),
      children: [
        AbrCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 110, child: Thing('bubbles')),
              const SizedBox(height: 8),
              Text(s(isOffline ? Tr.errorConnection : Tr.accountNone), textAlign: TextAlign.center),
              const SizedBox(height: 14),
              FilledButton(
                onPressed: isOffline
                    ? viewModel.session.restore
                    : () => viewModel.setTab(AppTab.today),
                child: Text(s(isOffline ? Tr.retry : Tr.signIn)),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

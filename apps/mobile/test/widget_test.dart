import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/domain/models/phonetic_rule.dart';
import 'package:tilora_mobile/l10n/app_strings.dart';
import 'package:tilora_mobile/main.dart';
import 'package:tilora_mobile/ui/features/home/view_models/app_view_model.dart';

import 'support/fakes.dart';

void main() {
  late TestApp app;

  Future<void> open(
    WidgetTester tester, {
    String? token,
    FakeServer? server,
    String? baseUrl = testServer,
    Map<String, Object> preferences = const {},
  }) async {
    tester.view
      ..physicalSize = const Size(390, 844) * 3
      ..devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    app = await TestApp.start(
      token: token,
      server: server,
      baseUrl: baseUrl,
      preferences: preferences,
    );
    await tester.pumpWidget(TiloraMobileApp(viewModel: app.viewModel));
    await tester.pumpAndSettle();
  }

  /// Lets network answers and streams arrive. Not `pumpAndSettle`: a spinner never settles.
  Future<void> pumps(WidgetTester tester) async {
    for (var i = 0; i < 20; i += 1) {
      await tester.pump(const Duration(milliseconds: 20));
    }
  }

  Finder text(Tr value, [Map<String, Object> values = const {}]) =>
      find.text(AppStrings(app.viewModel.uiLang)(value, values));
  Finder button(Tr tooltip) => find.byTooltip(AppStrings(app.viewModel.uiLang)(tooltip));
  Finder field(Tr label) => find.widgetWithText(TextFormField, label.uzLatn);

  Future<void> tapSubmit(WidgetTester tester, Tr label) async {
    final submit = find.widgetWithText(FilledButton, label.uzLatn);
    await tester.ensureVisible(submit);
    await tester.tap(submit);
    await pumps(tester);
  }

  group('Conversation screen', () {
    testWidgets('the microphone records, sends the voice and shows the answer', (tester) async {
      await open(tester, token: 'saved');
      expect(text(Tr.topicTitle), findsOneWidget);

      await tester.tap(button(Tr.micStart));
      await pumps(tester);
      expect(app.recorder.isRecording, isTrue);
      expect(text(Tr.micListening), findsOneWidget);

      app.recorder.hear(pcm(1500));
      await pumps(tester);
      expect(text(Tr.micHearing), findsOneWidget);
      app.recorder.hear(silence(1000));
      await pumps(tester);

      expect(app.server.coachTurns.single.file.bytes, hasLength(greaterThan(44 + 1500 * 32)));
      expect(find.text('I sink it is good'), findsOneWidget);
      expect(text(Tr.clearPercent, {'pct': 82}), findsOneWidget);
      expect(find.textContaining('Til uchini tishlar orasiga'), findsOneWidget);
      expect(find.text('I reckon it’s pretty good'), findsOneWidget);
      expect(find.text('Why do you like it?'), findsOneWidget);
      expect(text(Tr.playingFeedback), findsOneWidget);
      expect(app.player.isPlaying, isTrue);
    });

    testWidgets('a voice that was not rated is explained, a typed answer is not', (tester) async {
      await open(tester, token: 'saved');
      app.server.answers['POST /api/v1/coach/live-voice-turn'] =
          (_) => jsonAnswer(coachAnswer(clear: null));
      await tester.tap(button(Tr.micStart));
      await pumps(tester);
      app.recorder.hear(pcm(1500));
      app.recorder.hear(silence(1000));
      await pumps(tester);
      expect(text(Tr.notRated), findsOneWidget);
      expect(find.textContaining('%'), findsNothing);
      expect(find.text('Why do you like it?'), findsOneWidget);

      app.player.finish();
      await pumps(tester);
      app.player.finish();
      await pumps(tester);
      await app.viewModel.coach.sendText('Typed answer');
      await pumps(tester);
      expect(find.text('Typed answer'), findsOneWidget);
      expect(text(Tr.notRated), findsNothing); // the older feedback is folded away
    });

    testWidgets('earlier turns stay visible, with the partner’s last line next to the microphone',
        (tester) async {
      await open(tester, token: 'saved');
      await app.viewModel.coach.sendText('First answer');
      app.server.answers['POST /api/v1/coach/live-voice-turn'] =
          (_) => jsonAnswer(coachAnswer(reply: 'Really?'));
      await tester.tap(button(Tr.typeInstead));
      await pumps(tester);
      await tester.enterText(find.byType(TextField), 'Second answer');
      await tester.tap(button(Tr.send));
      await pumps(tester);

      expect(find.text('First answer'), findsOneWidget);
      expect(find.text('Second answer'), findsOneWidget);
      expect(app.server.coachTurns.last.json['threadId'], 'thread-1');
      expect(
        tester.getTopLeft(find.text('Really?')).dy,
        greaterThan(tester.getTopLeft(find.text('Second answer')).dy),
      );
      expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, isEmpty);
    });

    testWidgets('a typed answer that was not delivered goes back to the field', (tester) async {
      await open(tester, token: 'saved');
      app.server.answers['POST /api/v1/coach/live-voice-turn'] = (_) => offline();
      await tester.tap(button(Tr.typeInstead));
      await pumps(tester);
      await tester.enterText(find.byType(TextField), 'Hello');
      await tester.tap(button(Tr.send));
      await pumps(tester);
      expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, 'Hello');
      expect(text(Tr.errorConnection), findsOneWidget);
    });

    testWidgets('explains that the microphone is not allowed', (tester) async {
      await open(tester, token: 'saved');
      app.recorder.allowed = false;
      await tester.tap(button(Tr.micStart));
      await pumps(tester);
      expect(text(Tr.errorMicDenied), findsOneWidget);
      expect(app.server.coachTurns, isEmpty);
    });

    testWidgets('asks to repeat a phrase right above the microphone', (tester) async {
      await open(tester, token: 'saved');
      app.server.answers['POST /api/v1/coach/live-voice-turn'] =
          (_) => jsonAnswer(coachAnswer(repeat: 'I think so', feedbackVoice: null, englishVoice: null));
      await app.viewModel.coach.sendText('I sink so');
      await pumps(tester);
      expect(text(Tr.repeatTitle), findsOneWidget);
      expect(find.text('I think so'), findsOneWidget);
      await tester.tap(button(Tr.skip));
      await pumps(tester);
      expect(text(Tr.repeatTitle), findsNothing);
    });

    testWidgets('putting the app away switches the microphone off', (tester) async {
      await open(tester, token: 'saved');
      await tester.tap(button(Tr.micStart));
      await pumps(tester);
      for (final state in [AppLifecycleState.inactive, AppLifecycleState.hidden]) {
        tester.binding.handleAppLifecycleStateChanged(state);
      }
      await pumps(tester);
      expect(app.recorder.isRecording, isFalse);
      for (final state in [AppLifecycleState.inactive, AppLifecycleState.resumed]) {
        tester.binding.handleAppLifecycleStateChanged(state);
      }
      await pumps(tester);
    });
  });

  group('Signing in', () {
    testWidgets('leads to the conversation', (tester) async {
      await open(tester);
      expect(text(Tr.signInTitle), findsOneWidget);

      await tapSubmit(tester, Tr.signIn);
      expect(text(Tr.needValue), findsNWidgets(2));
      expect(app.server.requests, isEmpty);

      await tester.enterText(field(Tr.usernameOrEmail), 'dilnoza');
      await tester.enterText(field(Tr.password), 'secret1');
      await tapSubmit(tester, Tr.signIn);
      expect(app.server.to('POST /api/v1/auth/login'), hasLength(1));
      expect(text(Tr.topicTitle), findsOneWidget);
    });

    testWidgets('shows a wrong password in words, without the server’s message', (tester) async {
      await open(tester);
      app.server.answers['POST /api/v1/auth/login'] =
          (_) => jsonAnswer({'error': 'INVALID_CREDENTIALS', 'message': 'raw message'}, 401);
      await tester.enterText(field(Tr.usernameOrEmail), 'dilnoza');
      await tester.enterText(field(Tr.password), 'wrong');
      await tapSubmit(tester, Tr.signIn);
      expect(text(Tr.errorWrongLogin), findsOneWidget);
      expect(find.textContaining('raw message'), findsNothing);
    });

    testWidgets('an account can be created', (tester) async {
      await open(tester);
      await tester.tap(find.widgetWithText(OutlinedButton, Tr.createAccount.uzLatn));
      await pumps(tester);
      await tester.enterText(field(Tr.displayName), 'Dilnoza');
      await tester.enterText(field(Tr.username), 'di');
      await tester.enterText(field(Tr.emailOptional), 'dilnoza@');
      await tester.enterText(field(Tr.password), '12345');
      await tapSubmit(tester, Tr.createAccount);
      expect(text(Tr.needUsername), findsOneWidget);
      expect(text(Tr.needEmail), findsOneWidget);
      expect(text(Tr.needPassword), findsOneWidget);
      expect(app.server.requests, isEmpty);

      await tester.enterText(field(Tr.username), 'dilnoza');
      await tester.enterText(field(Tr.emailOptional), '');
      await tester.enterText(field(Tr.password), '123456');
      await tapSubmit(tester, Tr.createAccount);
      expect(app.server.to('POST /api/v1/auth/register'), hasLength(1));
      expect(text(Tr.topicTitle), findsOneWidget);
    });

    testWidgets('a password reset can be asked for', (tester) async {
      await open(tester);
      app.server.answers['POST /api/v1/auth/password/forgot'] = (_) => jsonAnswer({'ok': true});
      await tester.tap(text(Tr.forgotPassword));
      await pumps(tester);
      await tester.enterText(field(Tr.email), 'dilnoza@example.com');
      await tapSubmit(tester, Tr.forgotSend);
      expect(text(Tr.forgotSent), findsOneWidget);
    });

    testWidgets('is asked for again when the server ends the session', (tester) async {
      await open(tester, token: 'saved');
      app.server.answers['POST /api/v1/coach/live-voice-turn'] =
          (_) => jsonAnswer({'error': 'REQUEST_ERROR', 'message': 'jwt expired'}, 401);
      await app.viewModel.coach.sendText('Hello');
      await pumps(tester);
      expect(text(Tr.errorSessionEnded), findsOneWidget);
      expect(field(Tr.usernameOrEmail), findsOneWidget);
      expect(find.textContaining('jwt'), findsNothing);
    });
  });

  group('Without a connection', () {
    testWidgets('the saved session is kept, can be retried, and practice still works',
        (tester) async {
      final server = FakeServer()..answers['GET /api/v1/account/me'] = (_) => offline();
      await open(tester, token: 'saved', server: server);
      expect(text(Tr.offlineTitle), findsOneWidget);

      await tester.tap(text(Tr.tabWords));
      await tester.pumpAndSettle();
      expect(find.text('think'), findsOneWidget);
      await tester.tap(text(Tr.showAnswer));
      await tester.pump();
      await tester.tap(text(Tr.gradeGood));
      await tester.pumpAndSettle();
      expect(find.text('weather'), findsOneWidget);
      await tester.tap(text(Tr.tabRules));
      await tester.pumpAndSettle();
      expect(text(Tr.rulesTitle), findsOneWidget);
      await tester.tap(text(Tr.tabDrills));
      await tester.pumpAndSettle();
      expect(text(Tr.drillPicture), findsOneWidget);

      server.answers['GET /api/v1/account/me'] = (_) => jsonAnswer({'user': server.user});
      await tester.tap(text(Tr.tabTalk));
      await tester.pumpAndSettle();
      await tester.tap(text(Tr.retry));
      await tester.pumpAndSettle();
      expect(text(Tr.topicTitle), findsOneWidget);
    });

    testWidgets('a build without a server address says so', (tester) async {
      await open(tester, baseUrl: null);
      expect(text(Tr.noServerTitle), findsOneWidget);
      expect(find.textContaining('API_BASE_URL'), findsOneWidget);
      expect(app.server.requests, isEmpty);
    });
  });

  group('Settings', () {
    Future<void> openSettings(WidgetTester tester) async {
      await open(tester, token: 'saved');
      await tester.tap(text(Tr.tabSettings));
      await tester.pumpAndSettle();
    }

    /// Scrolls the settings to something below the edge of the screen; the list builds it only then.
    Future<void> reach(WidgetTester tester, Finder finder) async {
      if (finder.evaluate().isEmpty) {
        final list = find.byType(ListView);
        await tester.drag(list, const Offset(0, 3000));
        await tester.dragUntilVisible(finder, list, const Offset(0, -150));
      }
      await tester.ensureVisible(finder);
      await tester.pumpAndSettle();
    }

    Future<void> tapIn(WidgetTester tester, Finder finder) async {
      await reach(tester, finder);
      await tester.tap(finder);
      await tester.pumpAndSettle();
    }

    testWidgets('switching the language changes the whole app', (tester) async {
      await openSettings(tester);
      for (final lang in UiLang.values) {
        await tapIn(tester, find.widgetWithText(ChoiceChip, lang.label));
        expect(find.text(Tr.tabTalk.of(lang)), findsOneWidget);
        expect(find.text(Tr.accent.of(lang)), findsOneWidget);
      }
    });

    testWidgets('signing out leads back to the sign-in form', (tester) async {
      await openSettings(tester);
      await reach(tester, find.text('Dilnoza'));
      await tapIn(tester, text(Tr.signOut));
      expect(find.text('Dilnoza'), findsNothing);
      expect(text(Tr.accountNone), findsOneWidget);
      await tapIn(tester, find.widgetWithText(FilledButton, Tr.signIn.uzLatn));
      expect(text(Tr.signInTitle), findsOneWidget);
    });

    testWidgets('deleting the account warns first and needs the password', (tester) async {
      await openSettings(tester);
      app.server.answers['DELETE /api/v1/account'] =
          (_) => jsonAnswer({'error': 'INVALID_PASSWORD'}, 403);
      await tapIn(tester, text(Tr.deleteAccount));
      expect(text(Tr.deleteWarning), findsOneWidget);
      await tapIn(tester, text(Tr.cancel));
      expect(app.server.to('DELETE /api/v1/account'), isEmpty);

      await tapIn(tester, text(Tr.deleteAccount));
      await tapIn(tester, text(Tr.deleteConfirm));
      expect(text(Tr.needValue), findsOneWidget);
      expect(app.server.to('DELETE /api/v1/account'), isEmpty);

      await tester.enterText(field(Tr.password), 'wrong');
      await tapIn(tester, text(Tr.deleteConfirm));
      expect(text(Tr.errorWrongPassword), findsOneWidget);

      app.server.answers['DELETE /api/v1/account'] = (_) => jsonAnswer({'deleted': true});
      await tester.enterText(field(Tr.password), 'secret1');
      await tapIn(tester, text(Tr.deleteConfirm));
      expect(app.server.to('DELETE /api/v1/account').last.json, {'password': 'secret1'});
      expect(text(Tr.accountDeleted), findsOneWidget);
      expect(text(Tr.accountNone), findsOneWidget);
    });

    testWidgets('an account without a password is not asked for one', (tester) async {
      final server = FakeServer();
      server.user = {...server.user, 'hasPassword': false};
      server.answers['DELETE /api/v1/account'] = (_) => jsonAnswer({'deleted': true});
      await open(tester, token: 'saved', server: server);
      await tester.tap(text(Tr.tabSettings));
      await tester.pumpAndSettle();
      await tapIn(tester, text(Tr.deleteAccount));
      expect(text(Tr.changePassword), findsNothing);
      expect(text(Tr.addEmail), findsNothing);
      expect(find.byType(TextFormField), findsNothing);
      await tapIn(tester, text(Tr.deleteConfirm));
      expect(server.to('DELETE /api/v1/account').single.json, isEmpty);
    });

    testWidgets('an email for password recovery can be added', (tester) async {
      await openSettings(tester);
      await reach(tester, text(Tr.addEmail));
      expect(text(Tr.emailMissing), findsOneWidget);
      await tapIn(tester, text(Tr.addEmail));
      await tester.enterText(field(Tr.email), 'not an email');
      await tester.enterText(field(Tr.currentPassword), 'secret1');
      await tapIn(tester, text(Tr.save));
      expect(text(Tr.needEmail), findsOneWidget);
      expect(app.server.to('POST /api/v1/account/email'), isEmpty);

      app.server.answers['POST /api/v1/account/email'] = (_) => jsonAnswer({'error': 'x'}, 409);
      await tester.enterText(field(Tr.email), ' dilnoza@mail.example ');
      await tapIn(tester, text(Tr.save));
      expect(text(Tr.errorNameTaken), findsOneWidget);

      app.server.answers['POST /api/v1/account/email'] = (_) => jsonAnswer({
            'user': {...app.server.user, 'email': 'dilnoza@mail.example'},
          });
      await tapIn(tester, text(Tr.save));
      expect(
        app.server.to('POST /api/v1/account/email').last.json,
        {'email': 'dilnoza@mail.example', 'password': 'secret1'},
      );
      expect(text(Tr.emailSaved), findsOneWidget);
      expect(find.text('dilnoza@mail.example'), findsOneWidget);
      expect(text(Tr.changeEmail), findsOneWidget);
    });

    testWidgets('the password can be changed', (tester) async {
      await openSettings(tester);
      app.server.answers['POST /api/v1/account/password'] =
          (_) => jsonAnswer(app.server.session('fresh'));
      await tapIn(tester, text(Tr.changePassword));
      await tester.enterText(field(Tr.currentPassword), 'secret1');
      await tester.enterText(field(Tr.newPassword), 'secret2');
      await tapIn(tester, text(Tr.save));
      expect(text(Tr.passwordChanged), findsOneWidget);
      expect(app.api.token, 'fresh');
    });
  });

  testWidgets('every screen fits a small phone with large text, in every language', (tester) async {
    await open(tester, token: 'saved');
    tester.view
      ..physicalSize = const Size(320, 568) * 2
      ..devicePixelRatio = 2;
    tester.platformDispatcher.textScaleFactorTestValue = 1.3;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    app.server.answers['POST /api/v1/coach/live-voice-turn'] =
        (_) => jsonAnswer(coachAnswer(repeat: 'I think it is a good idea to go there tomorrow'));
    await app.viewModel.coach.sendText('Hello');
    app.player.finish();
    for (final lang in UiLang.values) {
      app.viewModel.setUiLang(lang);
      for (var tab = 0; tab < 5; tab += 1) {
        app.viewModel.setTab(tab);
        await pumps(tester);
        expect(tester.takeException(), isNull, reason: 'tab $tab in ${lang.name}');
      }
    }
    await app.viewModel.session.signOut();
    app.viewModel.setTab(AppViewModel.talkTab);
    await pumps(tester);
    expect(tester.takeException(), isNull);
  });
}

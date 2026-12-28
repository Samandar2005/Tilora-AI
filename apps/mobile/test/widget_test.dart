import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/domain/models/phonetic_rule.dart';
import 'package:tilora_mobile/domain/models/review_card.dart';
import 'package:tilora_mobile/l10n/app_strings.dart';
import 'package:tilora_mobile/main.dart';
import 'package:tilora_mobile/ui/core/abr_icon.dart';
import 'package:tilora_mobile/ui/core/pieces.dart';
import 'package:tilora_mobile/ui/core/silk.dart';
import 'package:tilora_mobile/ui/features/auth/views/telegram_door.dart';
import 'package:tilora_mobile/ui/features/coach/views/talk_summary_page.dart';
import 'package:tilora_mobile/ui/features/home/view_models/app_view_model.dart';
import 'package:tilora_mobile/ui/features/home/views/abr_tab_bar.dart';
import 'package:tilora_mobile/ui/features/homework/homework_page.dart';
import 'package:tilora_mobile/ui/features/mate/mate_page.dart';
import 'package:tilora_mobile/ui/features/mate/mate_sheets.dart';
import 'package:tilora_mobile/ui/features/scenes/views/drill_page.dart';
import 'package:tilora_mobile/ui/features/scenes/views/scene_room.dart';
import 'package:tilora_mobile/ui/features/settings/views/profile_page.dart';
import 'package:tilora_mobile/ui/features/settings/views/voices_page.dart';
import 'package:tilora_mobile/ui/features/sounds/sounds_view.dart';
import 'package:tilora_mobile/ui/features/words/views/card_review_page.dart';

import 'support/fakes.dart';

void main() {
  late TestApp app;

  Future<void> open(
    WidgetTester tester, {
    String? token,
    FakeServer? server,
    String? baseUrl = testServer,
    int build = 0,
  }) async {
    tester.view
      ..physicalSize = const Size(390, 844) * 3
      ..devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    // Movements end at once and the silk lies still; otherwise the app would never settle
    tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(
      disableAnimations: true,
    );
    addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
    app = await TestApp.start(token: token, server: server, baseUrl: baseUrl, build: build);
    await tester.pumpWidget(TiloraMobileApp(viewModel: app.viewModel));
    await tester.pumpAndSettle();
  }

  /// Lets network answers and streams arrive. Not `pumpAndSettle`: a spinner never settles.
  Future<void> pumps(WidgetTester tester) async {
    for (var i = 0; i < 25; i += 1) {
      await tester.pump(const Duration(milliseconds: 20));
    }
  }

  Finder text(Tr value, [Map<String, Object> values = const {}]) =>
      find.text(AppStrings(app.viewModel.uiLang)(value, values));
  Finder button(Tr tooltip) => find.byTooltip(AppStrings(app.viewModel.uiLang)(tooltip));
  Finder field(Tr label) => find.widgetWithText(TextFormField, label.uzLatn);
  Finder input(Tr hint) => find.widgetWithText(TextField, hint.uzLatn);
  final back = find.byTooltip('Orqaga');

  Future<void> tap(WidgetTester tester, Finder finder) async {
    if (finder.hitTestable().evaluate().isEmpty) {
      await tester.ensureVisible(finder);
      await pumps(tester);
    }
    await tester.tap(finder);
    await pumps(tester);
  }

  Future<void> tapSubmit(WidgetTester tester, Tr label, [Map<String, Object> values = const {}]) =>
      tap(
        tester,
        find.widgetWithText(FilledButton, const AppStrings(UiLang.uzLatn)(label, values)),
      );

  Future<void> goTo(WidgetTester tester, AppTab tab) async {
    final label = switch (tab) {
      AppTab.today => Tr.tabToday,
      AppTab.talk => Tr.tabTalk,
      AppTab.words => Tr.tabWords,
      AppTab.sounds => Tr.tabSounds,
      AppTab.scenes => Tr.tabScenes,
    };
    await tester.tap(find.descendant(of: find.byType(AbrTabBar), matching: text(label)));
    await pumps(tester);
  }

  /// Scrolls the page until something below the edge of the screen has been built.
  Future<void> reach(WidgetTester tester, Finder finder) async {
    final list = find
        .byWidgetPredicate((it) => it is ListView && it.scrollDirection == Axis.vertical)
        .last;
    if (finder.evaluate().isEmpty) {
      await tester.drag(list, const Offset(0, 4000));
      await tester.dragUntilVisible(finder, list, const Offset(0, -150));
    }
    await tester.ensureVisible(finder);
    await pumps(tester);
  }

  /// Types an answer in the conversation and hears the partner out.
  Future<void> answer(WidgetTester tester, String line) async {
    await app.viewModel.coach.sendText(line);
    await pumps(tester);
    app.player.finish();
    await pumps(tester);
  }

  Future<void> say(WidgetTester tester) async {
    await tap(tester, button(Tr.micStart));
    app.recorder
      ..hear(pcm(1500))
      ..hear(silence(1600));
    await pumps(tester);
  }

  group('Conversation', () {
    Future<void> enter(WidgetTester tester, [FakeServer? server]) async {
      await open(tester, token: 'saved', server: server);
      await goTo(tester, AppTab.talk);
    }

    testWidgets('the partner can be chosen and begins the talk', (tester) async {
      await enter(tester);
      expect(text(Tr.partnerTitle), findsOneWidget);
      expect(text(Tr.partnerOrSelf), findsOneWidget);
      await tap(tester, find.text('Leo'));
      await tapSubmit(tester, Tr.partnerBegin, {'name': 'Leo'});
      expect(find.text('Leo'), findsOneWidget); // in the head of the page
      expect(find.text('Hi! How was your day?'), findsOneWidget);
      expect(find.text('It was good, thank you.'), findsOneWidget);
      expect(text(Tr.talkFinish), findsNothing);
      app.player.finish();
      await pumps(tester);
      expect(text(Tr.micIdle), findsOneWidget);
    });

    testWidgets('the partner gets another voice, heard and chosen with one tap', (tester) async {
      await enter(tester);
      List<Object?> spoken() => [
        for (final request in app.server.to('POST /api/v1/tts/speak')) request.json['speaker'],
      ];
      expect(text(Tr.voiceWord), findsOneWidget); // on the chosen card only
      await tap(tester, text(Tr.voiceWord));
      expect(text(Tr.voiceOf, {'name': 'Emma'}), findsOneWidget);
      expect(find.text('Iliq'), findsNothing); // Emma is not a man
      await tap(tester, find.text('Vazmin'));
      expect(spoken(), everyElement('woman2'));
      expect(app.server.to('PATCH /api/v1/account/profile').single.json, {
        'voices': {'emma': 'woman2'},
      });
      expect(app.player.isPlaying, isTrue);
      await tap(tester, find.text('Vazmin')); // a second tap is for silence
      expect(app.player.isPlaying, isFalse);
      expect(app.server.to('PATCH /api/v1/account/profile'), hasLength(1));

      await tap(tester, find.text('Jonli'));
      await tester.binding.handlePopRoute(); // nobody goes on speaking behind a closed page
      await pumps(tester);
      expect(app.player.isPlaying, isFalse);
      expect(app.viewModel.coach.partner!.voice, 'woman');
      expect(app.viewModel.session.user!.voices, {'emma': 'woman'});
    });

    testWidgets('a voice that cannot be saved is not shown as chosen', (tester) async {
      await enter(tester);
      await tap(tester, text(Tr.voiceWord));
      final check = find.byWidgetPredicate((it) => it is AbrIcon && it.icon == AbrIcons.check);
      double chosenAt() => tester.getCenter(check).dy;
      final before = chosenAt();
      app.server.isOffline = true;
      await tap(tester, find.text('Vazmin'));
      expect(chosenAt(), before);
      expect(text(Tr.errorConnection), findsOneWidget);
      expect(app.viewModel.coach.partner!.voice, 'woman');
    });

    testWidgets('a mistake is found by the learner before the answer is shown', (tester) async {
      await enter(tester);
      app.server.answers['POST /api/v1/coach/turn'] = (_) =>
          lines(talkEvents(heard: 'I think it is good', hint: 'Qisqaroq ayting'));
      await answer(tester, 'I think it is good');
      expect(find.text('Qisqaroq ayting'), findsOneWidget);
      expect(find.textContaining('it’s good', findRichText: true), findsNothing);
      // Nor does the feedback tell it
      await tap(tester, text(Tr.feedback));
      expect(find.textContaining('it’s good', findRichText: true), findsNothing);
      expect(find.text('I reckon it’s pretty good'), findsNothing);
      await tap(tester, text(Tr.feedback));

      app.viewModel.coach.isTyping = true;
      await pumps(tester);
      await tap(tester, text(Tr.fixMine));
      expect(text(Tr.fixType), findsOneWidget);
      await tester.enterText(find.byType(TextField), 'it’s good');
      await tap(tester, button(Tr.send));
      expect(text(Tr.fixSelf), findsOneWidget);
      expect(find.textContaining('it’s good', findRichText: true), findsOneWidget);
      expect(text(Tr.fixType), findsNothing);
    });

    testWidgets('help is under the partner’s line and beside the ideas', (tester) async {
      await enter(tester);
      await answer(tester, 'Hello');
      await tap(tester, text(Tr.simplerAsk));
      expect(find.text('Do you like it? Tell me why.'), findsOneWidget);
      expect(find.text('Bu sizga nega yoqadi?'), findsNothing);
      app.player.finish();
      await pumps(tester);
      await tap(tester, text(Tr.simplerMeaning));
      expect(find.text('Bu sizga nega yoqadi?'), findsOneWidget);

      await tap(tester, text(Tr.howAsk));
      expect(text(Tr.howSpeak), findsOneWidget);
      expect(app.recorder.isRecording, isTrue);
      app.recorder
        ..hear(pcm(1500))
        ..hear(silence(1600));
      await pumps(tester);
      expect(text(Tr.howNow), findsOneWidget);
      await tap(tester, find.text('I can’t come tomorrow.'));
      expect(app.server.coachTurns.last.fields['textInput'], 'I can’t come tomorrow.');
      expect(text(Tr.howNow), findsNothing);
    });

    testWidgets('the microphone records, sends the voice and shows the answer', (tester) async {
      await enter(tester);
      expect(text(Tr.topicTitle), findsOneWidget);

      await tap(tester, button(Tr.micStart));
      expect(app.recorder.isRecording, isTrue);
      expect(text(Tr.micListening), findsOneWidget);
      app.recorder.hear(pcm(1500));
      await pumps(tester);
      expect(text(Tr.micHearing), findsOneWidget);
      app.recorder.hear(silence(1600));
      await pumps(tester);

      expect(app.server.coachTurns.single.file.bytes, hasLength(greaterThan(44 + 1500 * 32)));
      expect(find.text('I sink it is good'), findsOneWidget);
      expect(find.text('Why do you like it?'), findsOneWidget);
      expect(text(Tr.playingPartner), findsOneWidget);
      expect(app.player.played.single.text, 'Why do you like it?');
      expect(text(Tr.clearPercent, {'pct': 82}), findsOneWidget);
      expect(find.textContaining('it’s good', findRichText: true), findsOneWidget);

      // The rest is there for those who want it
      expect(find.text('I reckon it’s pretty good'), findsNothing);
      await tap(tester, text(Tr.feedback));
      expect(find.text('I reckon it’s pretty good'), findsOneWidget);
      expect(find.textContaining('Til uchini tishlar orasiga', findRichText: true), findsOneWidget);
    });

    testWidgets('a voice that was not rated is explained, a typed answer is not', (tester) async {
      await enter(tester);
      app.server.answers['POST /api/v1/coach/turn'] = (_) => lines(talkEvents(clear: null));
      await say(tester);
      expect(find.textContaining('%'), findsNothing);
      await tap(tester, text(Tr.feedback));
      expect(text(Tr.notRated), findsOneWidget);

      app.player.finish();
      await pumps(tester);
      await tap(tester, button(Tr.newConversation));
      await answer(tester, 'Typed answer');
      await tap(tester, text(Tr.feedback));
      expect(find.text('I reckon it’s pretty good'), findsOneWidget);
      expect(text(Tr.notRated), findsNothing);
    });

    testWidgets('earlier turns stay visible, with the partner’s last line next to the microphone', (
      tester,
    ) async {
      await enter(tester);
      app.server.answers['POST /api/v1/coach/turn'] = (request) => lines(
        talkEvents(
          heard: request.fields['textInput']!,
          reply: request.fields['textInput']! == 'First answer' ? 'Tell me more.' : 'Really?',
          turnId: request.fields['textInput']!,
        ),
      );
      await answer(tester, 'First answer');
      await tap(tester, button(Tr.typeInstead));
      await tester.enterText(find.byType(TextField), 'Second answer');
      await tap(tester, button(Tr.send));

      expect(find.text('First answer'), findsOneWidget);
      expect(find.text('Tell me more.'), findsOneWidget);
      expect(app.server.coachTurns.last.fields['threadId'], 'thread-1');
      expect(
        tester.getTopLeft(find.text('Really?')).dy,
        greaterThan(tester.getTopLeft(find.text('Second answer')).dy),
      );
      expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, isEmpty);
    });

    testWidgets('a typed answer that was not delivered goes back to the field', (tester) async {
      await enter(tester);
      app.server.isOffline = true;
      await tap(tester, button(Tr.typeInstead));
      await tester.enterText(find.byType(TextField), 'Hello');
      await tap(tester, button(Tr.send));
      expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, 'Hello');
      expect(text(Tr.errorConnection), findsOneWidget);
    });

    testWidgets('an idea is sent with one tap', (tester) async {
      await enter(tester);
      await answer(tester, 'Hi');
      await tap(tester, find.text('Because it is fast.'));
      expect(app.server.coachTurns.last.fields['textInput'], 'Because it is fast.');
    });

    testWidgets('explains that the microphone is not allowed', (tester) async {
      await enter(tester);
      app.recorder.allowed = false;
      await tap(tester, button(Tr.micStart));
      expect(text(Tr.errorMicDenied), findsOneWidget);
      expect(app.server.coachTurns, isEmpty);
    });

    testWidgets('asks to repeat a phrase right above the microphone', (tester) async {
      await enter(tester);
      app.server.answers['POST /api/v1/coach/turn'] = (_) =>
          lines(talkEvents(repeat: 'I think so'));
      await answer(tester, 'I sink so');
      expect(text(Tr.repeatTitle), findsOneWidget);
      expect(find.text('I think so'), findsOneWidget);
      expect(text(Tr.ideasTitle), findsNothing);
      await tap(tester, button(Tr.skip));
      expect(text(Tr.repeatTitle), findsNothing);
      expect(text(Tr.ideasTitle), findsOneWidget);
    });

    testWidgets('ends with a summary; its phrases can be kept', (tester) async {
      await enter(tester);
      for (final turn in ['turn-1', 'turn-2']) {
        app.server.answers['POST /api/v1/coach/turn'] = (_) => lines(talkEvents(turnId: turn));
        await answer(tester, 'Hello');
      }
      app.server.answers['POST /api/v1/coach/conversations/thread-1/summary'] = (_) => jsonAnswer({
        'summary': {
          'summary': 'Ishga borish haqida gaplashdingiz.',
          'mistakes': [
            {'said': 'I go to', 'correct': 'I went to', 'why': 'O‘tgan zamon'},
          ],
          'phrases': [
            {'english': 'be stuck in traffic', 'meaning': 'tirbandlikda qolmoq'},
          ],
          'nextStep': 'O‘tgan zamonni mashq qiling.',
        },
      });
      app.server.answers['POST /api/v1/coach/explain'] = (_) => jsonAnswer({
        'answer': 'Kecha bo‘lgan ish uchun o‘tgan zamon kerak.',
        'examples': [
          {'english': 'I went home.', 'meaning': 'Uyga bordim.'},
        ],
      });
      app.server.answers['POST /api/v1/vocab/words'] = (request) => jsonAnswer({
        'word': word('w3', request.json['text']! as String, request.json['meaning']! as String),
        'added': true,
      });
      await tap(tester, text(Tr.talkFinish));
      expect(text(Tr.summaryTitle), findsOneWidget);
      expect(find.text('Ishga borish haqida gaplashdingiz.'), findsOneWidget);
      expect(find.text('O‘tgan zamonni mashq qiling.'), findsOneWidget);

      await tap(tester, text(Tr.why));
      expect(find.text('Kecha bo‘lgan ish uchun o‘tgan zamon kerak.'), findsOneWidget);
      expect(find.text('Uyga bordim.'), findsOneWidget);

      await tap(tester, button(Tr.keepWord));
      expect(button(Tr.keptWord), findsOneWidget);
      expect(app.viewModel.words.words.first.word, 'be stuck in traffic');
      await tap(tester, back);
      expect(text(Tr.summaryTitle), findsNothing);
    });

    testWidgets('putting the app away switches the microphone off', (tester) async {
      await enter(tester);
      await tap(tester, button(Tr.micStart));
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
    testWidgets('leads to the day', (tester) async {
      await open(tester);
      expect(text(Tr.signInTitle), findsOneWidget);

      await tapSubmit(tester, Tr.signIn);
      expect(text(Tr.needValue), findsNWidgets(2));
      expect(app.server.requests, isEmpty);

      await tester.enterText(field(Tr.usernameOrEmail), 'dilnoza');
      await tester.enterText(field(Tr.password), 'secret1');
      await tester.testTextInput.receiveAction(TextInputAction.done); // the key on the keyboard
      await pumps(tester);
      expect(app.server.to('POST /api/v1/auth/login'), hasLength(1));
      expect(text(Tr.hello, {'name': 'Dilnoza'}), findsOneWidget);
    });

    testWidgets('shows a wrong password in words, without the server’s message', (tester) async {
      await open(tester);
      app.server.answers['POST /api/v1/auth/login'] = (_) =>
          jsonAnswer({'error': 'INVALID_CREDENTIALS', 'message': 'raw message'}, 401);
      await tester.enterText(field(Tr.usernameOrEmail), 'dilnoza');
      await tester.enterText(field(Tr.password), 'wrong');
      await tapSubmit(tester, Tr.signIn);
      expect(text(Tr.errorWrongLogin), findsOneWidget);
      expect(find.textContaining('raw message'), findsNothing);
    });

    testWidgets('needs no password with Telegram: a number is picked there', (tester) async {
      await open(tester);
      await tap(tester, text(Tr.tgSignIn));
      expect(find.text('47'), findsOneWidget);
      expect(field(Tr.password), findsNothing); // one thing at a time
      await tap(tester, text(Tr.tgOpen));
      expect(app.openedLinks.single.toString(), telegramDoor['url']);

      List<SentRequest> looks() => app.server.to('POST /api/v1/auth/telegram/door/wait');
      await tester.pump(TelegramDoorPanel.lookEvery);
      await pumps(tester);
      expect(looks().last.json, {'secret': telegramDoor['secret']});
      expect(find.text('47'), findsOneWidget); // nobody has answered yet

      // The way back from Telegram does not wait for the timer
      app.server.answers['POST /api/v1/auth/telegram/door/wait'] = (_) =>
          jsonAnswer({'status': 'open', ...app.server.session('telegram-token')});
      final before = looks().length;
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await pumps(tester);
      expect(looks(), hasLength(before + 1));
      expect(text(Tr.hello, {'name': 'Dilnoza'}), findsOneWidget);
      expect(await savedToken(), 'telegram-token');
    });

    testWidgets('with Telegram can be refused there, given up here, or be out of order', (
      tester,
    ) async {
      await open(tester);
      await tap(tester, text(Tr.tgSignIn));
      app.server.answers['POST /api/v1/auth/telegram/door/wait'] = (_) => offline();
      await tester.pump(TelegramDoorPanel.lookEvery);
      await pumps(tester);
      expect(find.text('47'), findsOneWidget); // a lost connection comes back
      app.server.answers['POST /api/v1/auth/telegram/door/wait'] = (_) =>
          jsonAnswer({'error': 'DOOR_GONE', 'message': 'x'}, 410);
      await tester.pump(TelegramDoorPanel.lookEvery);
      await pumps(tester);
      expect(text(Tr.errorDoorGone), findsOneWidget);
      expect(field(Tr.password), findsOneWidget);

      await tap(tester, text(Tr.tgSignIn));
      await tap(tester, text(Tr.cancel));
      expect(find.text('47'), findsNothing);
      app.server.answers['POST /api/v1/auth/telegram/door'] = (_) =>
          jsonAnswer({'error': 'TELEGRAM_OFF', 'message': 'x'}, 503);
      await tap(tester, text(Tr.tgSignIn));
      expect(text(Tr.errorTelegramOff), findsOneWidget);
    });

    testWidgets('an account can be created', (tester) async {
      await open(tester);
      await tapSubmit(tester, Tr.createAccount);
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
      expect(text(Tr.planTitle), findsOneWidget);
    });

    testWidgets('a password reset can be asked for', (tester) async {
      await open(tester);
      app.server.answers['POST /api/v1/auth/password/forgot'] = (_) => jsonAnswer({'ok': true});
      await tap(tester, text(Tr.forgotPassword));
      await tester.enterText(field(Tr.email), 'dilnoza@example.com');
      await tapSubmit(tester, Tr.forgotSend);
      expect(text(Tr.forgotSent), findsOneWidget);
    });

    testWidgets('is asked for again when the server ends the session, on any page', (tester) async {
      await open(tester, token: 'saved');
      await goTo(tester, AppTab.scenes);
      await tap(tester, find.text('Title of dispatch-rate-negotiation'));
      app.server.answers['POST /api/v1/chat/turn'] = (_) =>
          jsonAnswer({'error': 'REQUEST_ERROR', 'message': 'jwt expired'}, 401);
      await tap(tester, button(Tr.typeInstead));
      await tester.enterText(find.byType(TextField), 'Hello');
      await tap(tester, button(Tr.send));
      expect(text(Tr.errorSessionEnded), findsOneWidget);
      expect(field(Tr.usernameOrEmail), findsOneWidget);
      expect(find.textContaining('jwt'), findsNothing);
    });
  });

  group('The day', () {
    testWidgets('leads to everything that is planned', (tester) async {
      final server = FakeServer()
        ..homework = [
          homeworkItem('h1', {'kind': 'speak'}),
          homeworkItem('h2', {'kind': 'sound', 'ruleId': 3}, score: 85),
        ];
      await open(tester, token: 'saved', server: server);
      expect(text(Tr.hello, {'name': 'Dilnoza'}), findsOneWidget);
      expect(find.textContaining('28-dekabr'), findsNWidgets(2));
      expect(find.text('85'), findsOneWidget);

      // What this app does not have yet says where it is
      await reach(tester, text(Tr.planLevel));
      await tap(tester, text(Tr.planLevel));
      expect(text(Tr.onlyOnWeb), findsOneWidget);

      await reach(tester, text(Tr.planSound));
      expect(text(Tr.planSoundWeak, {'sound': 'Jarangsiz th'}), findsOneWidget);
      await tap(tester, text(Tr.planSound));
      expect(find.text('Jarangsiz th'), findsOneWidget);
      expect(text(Tr.howToSay), findsOneWidget);
      await tap(tester, back);

      await tap(tester, text(Tr.planTalk));
      expect(app.viewModel.tab, AppTab.talk);
    });

    testWidgets('the clock can be read on the silk and on the page', (tester) async {
      SystemUiOverlayStyle? style() => SystemChrome.latestStyle;
      tester.view.padding = const FakeViewPadding(top: 40 * 3, bottom: 24 * 3);
      await open(tester);
      expect(style()?.statusBarIconBrightness, Brightness.light);
      expect(style()?.systemNavigationBarIconBrightness, Brightness.dark);
      expect(style()?.systemNavigationBarColor, Colors.transparent);

      // Scrolled: the page itself is behind the clock now
      await tester.drag(find.byType(ListView).first, const Offset(0, -400));
      await pumps(tester);
      expect(style()?.statusBarIconBrightness, Brightness.dark);

      await open(tester, token: 'saved');
      expect(style()?.statusBarIconBrightness, Brightness.dark);
      app.viewModel.settings.themeMode = ThemeMode.dark;
      await pumps(tester);
      expect(style()?.statusBarIconBrightness, Brightness.light);
      expect(style()?.systemNavigationBarIconBrightness, Brightness.light);
    });

    testWidgets('no page is faded as a whole while the silk moves on it', (tester) async {
      // Weak phones cannot paint it twice for every picture, and the emulator of Android dies of it
      await open(tester, token: 'saved');
      tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures();
      await tester.pump();
      final faded = find.ancestor(
        of: find.byType(Silk),
        matching: find.byWidgetPredicate(
          (it) => it is FadeTransition || it is Opacity || it is SnapshotWidget,
        ),
      );
      Finder tab(Tr label) => find.descendant(of: find.byType(AbrTabBar), matching: text(label));
      for (final next in [tab(Tr.tabTalk), tab(Tr.tabToday), find.byType(Avatar)]) {
        await tester.tap(next);
        for (var i = 0; i < 6; i += 1) {
          await tester.pump(const Duration(milliseconds: 40));
          expect(find.byType(Silk), findsWidgets);
          expect(faded, findsNothing);
        }
        await tester.pump(const Duration(seconds: 1));
      }
      expect(find.byType(ProfilePage), findsOneWidget);
    });

    testWidgets('begins with news of a newer version, when there is one', (tester) async {
      final server = FakeServer();
      server.answers['GET /app.json'] = (_) =>
          jsonAnswer({'build': 4, 'version': '1.0.3', 'url': '$testServer/tilora.apk'});
      await open(tester, token: 'saved', server: server, build: 4);
      await app.viewModel.lookForNewerApp();
      await pumps(tester);
      expect(text(Tr.newerApp), findsNothing);

      await open(tester, token: 'saved', server: server, build: 3);
      await app.viewModel.lookForNewerApp();
      await pumps(tester);
      await tap(tester, text(Tr.newerApp));
      expect(app.openedLinks.single.toString(), '$testServer/tilora.apk');

      // A link that is not safe is no news, and neither is a server that cannot be reached
      for (final answer in [
        (_) => jsonAnswer({'build': 9, 'url': 'http://api.test/tilora.apk'}),
        (_) => offline(),
      ]) {
        server.answers['GET /app.json'] = answer;
        await open(tester, token: 'saved', server: server, build: 3);
        await app.viewModel.lookForNewerApp();
        await pumps(tester);
        expect(text(Tr.newerApp), findsNothing);
      }
      server.requests.clear();
      await open(tester, token: 'saved', server: server); // made by hand: it has no number
      await app.viewModel.lookForNewerApp();
      expect(server.to('GET /app.json'), isEmpty);
    });

    testWidgets('homework is answered and marked on the spot', (tester) async {
      final server = FakeServer()
        ..homework = [
          homeworkItem('h1', {'kind': 'speak'}),
        ];
      server.answers['POST /api/v1/homework/h1/answer'] = (_) {
        server.homework = [
          homeworkItem('h1', {'kind': 'speak'}, score: 75, attempts: 1, detail: markedAnswer),
        ];
        return jsonAnswer({
          'score': 75,
          'detail': markedAnswer,
          'result': {'score': 75, 'attempts': 1},
        });
      };
      await open(tester, token: 'saved', server: server);
      await tap(tester, find.text('Homework h1'));
      expect(find.text('Nodira Aliyeva: Kamida 5 ta gap'), findsOneWidget);
      await tap(tester, button(Tr.micStart));
      expect(find.textContaining(Tr.homeworkTapStop.uzLatn), findsOneWidget);
      app.recorder.hear(pcm(1500));
      await pumps(tester);
      await tap(tester, button(Tr.micFinish));

      expect(find.text('75'), findsOneWidget);
      expect(find.text('Savolga aniq javob berdingiz.'), findsOneWidget);
      expect(find.text('8/10'), findsOneWidget);
      expect(find.text('90%'), findsOneWidget);
      expect(find.text('I go to work by bus yesterday'), findsOneWidget);

      await tap(tester, back);
      expect(find.text('75'), findsOneWidget, reason: 'it is on the list, too');
    });
  });

  group('Reviewing cards', () {
    Finder counter(int at, int of) => find.text('$at / $of');

    testWidgets('turns a card, takes a grade and ends with a way into the conversation', (
      tester,
    ) async {
      await open(tester, token: 'saved');
      await reach(tester, text(Tr.planWords));
      await tap(tester, text(Tr.planWords));
      expect(counter(1, 2), findsOneWidget);
      expect(find.text('reliable'), findsOneWidget);
      expect(find.text('ishonchli'), findsNothing);
      expect(text(Tr.gradeGood), findsNothing);

      await tap(tester, text(Tr.showAnswer));
      expect(find.text('ishonchli'), findsOneWidget);
      expect(text(Tr.inDays, {'n': 2}), findsOneWidget);
      await tap(tester, text(Tr.gradeGood));
      expect(counter(2, 2), findsOneWidget);

      await tap(tester, find.text('commute')); // a tap on the card turns it, too
      await tap(tester, text(Tr.gradeHard));
      expect(text(Tr.wordsReviewed, {'n': 2}), findsOneWidget);
      expect(app.server.to('POST /api/v1/vocab/words/w1/review').single.json['grade'], 'good');
      expect(app.server.to('POST /api/v1/vocab/words/w2/review').single.json['grade'], 'hard');
      await tap(tester, text(Tr.reviewToTalk));
      expect(app.viewModel.tab, AppTab.talk);
    });

    testWidgets('a turned card can be thrown; one that was hardly moved comes back', (
      tester,
    ) async {
      await open(tester, token: 'saved');
      await goTo(tester, AppTab.words);
      await tap(tester, text(Tr.reviewStart));
      final card = find.descendant(
        of: find.byType(CardReviewPage),
        matching: find.text('reliable'),
      );
      final place = tester.getCenter(card);

      // Not before it was turned
      await tester.drag(card, const Offset(300, 0));
      await pumps(tester);
      expect(counter(1, 2), findsOneWidget);
      expect(tester.getCenter(card), place);

      await tap(tester, text(Tr.showAnswer));
      await tester.drag(find.text('ishonchli'), const Offset(60, 0));
      await pumps(tester);
      expect(counter(1, 2), findsOneWidget);
      await tester.drag(find.text('ishonchli'), const Offset(-200, 10));
      await pumps(tester);
      expect(counter(2, 2), findsOneWidget);
      expect(app.server.to('POST /api/v1/vocab/words/w1/review').single.json['grade'], 'hard');
    });

    testWidgets('mistakes ask for the right version', (tester) async {
      await open(tester, token: 'saved');
      await goTo(tester, AppTab.words);
      await tap(tester, text(Tr.myMistakes));
      await tap(tester, text(Tr.reviewStart));
      expect(text(Tr.mistakeAsk), findsOneWidget);
      expect(find.text('I went to'), findsNothing);
      await tap(tester, text(Tr.mistakeReveal));
      expect(find.text('I went to'), findsOneWidget);
      expect(find.text('O‘tgan zamon'), findsOneWidget);
    });
  });

  group('Words', () {
    testWidgets('own words are added, and examples open under a word', (tester) async {
      await open(tester, token: 'saved');
      await goTo(tester, AppTab.words);
      app.server.answers['POST /api/v1/vocab/words'] = (_) =>
          jsonAnswer({'word': word('w3', 'figure out', 'tushunib yetmoq'), 'added': true});
      await tester.enterText(input(Tr.ownWordHint), 'figure out');
      await tap(tester, text(Tr.ownWordAdd));
      expect(find.text('tushunib yetmoq'), findsOneWidget);
      expect(find.text('A figure out thing.'), findsOneWidget, reason: 'the new one is open');
      expect(text(Tr.wordAdded, {'word': 'figure out'}), findsOneWidget);

      await tap(tester, find.text('commute'));
      expect(find.text('A commute thing.'), findsOneWidget);
      expect(find.text('A figure out thing.'), findsNothing);
    });

    testWidgets('something that was no mistake can be removed', (tester) async {
      await open(tester, token: 'saved');
      app.server.answers['DELETE /api/v1/mistakes/m1'] = (_) => jsonAnswer({'ok': true});
      await goTo(tester, AppTab.words);
      await tap(tester, text(Tr.myMistakes));
      expect(find.text('I went to'), findsOneWidget);
      await tap(tester, button(Tr.mistakeRemove));
      expect(text(Tr.mistakesEmpty), findsOneWidget);
    });

    testWidgets('say how many reviews still have to be sent', (tester) async {
      await open(tester, token: 'saved');
      app.server.isOffline = true;
      app.viewModel.words.grade(app.viewModel.words.words.first, ReviewGrade.good);
      await goTo(tester, AppTab.words);
      expect(text(Tr.reviewsWaiting, {'n': 1}), findsOneWidget);
    });
  });

  group('Sounds', () {
    testWidgets('are heard, slowly too, and practised', (tester) async {
      await open(tester, token: 'saved');
      app.server.answers['GET /api/v1/sounds/1/course'] = (_) => jsonAnswer({
        'course': {
          'words': ['{th}ink', '{th}ree', 'mon{th}'],
        },
      });
      app.server.answers['POST /api/v1/sounds/1/say'] = (_) => jsonAnswer({
        'words': [
          {'word': 'think', 'score': 38, 'heard': 's'},
          {'word': 'three', 'score': 92, 'heard': 'θ'},
          {'word': 'month', 'score': 90, 'heard': 'θ'},
        ],
        'score': 73,
        'isPassed': true,
      });
      await goTo(tester, AppTab.sounds);
      expect(find.text('58%'), findsOneWidget);
      await tap(tester, find.text('Jarangsiz th'));

      await tap(tester, button(Tr.listenSlow).first);
      expect(app.player.played.last.text, 'think');
      expect(app.server.to('POST /api/v1/tts/speak').last.json['speed'], 0.75);
      expect(app.player.lastRate, 0.75, reason: 'this voice cannot speak slowly by itself');
      app.player.finish();

      await reach(tester, text(Tr.sayYourself));
      await tap(tester, button(Tr.micStart));
      app.recorder.hear(pcm(1500));
      await pumps(tester);
      await tap(tester, button(Tr.micFinish));
      expect(text(Tr.soundAlmost, {'word': 'think'}), findsOneWidget);
      expect(text(Tr.heardInstead, {'sound': 's'}), findsOneWidget);
      expect(find.text('38'), findsOneWidget);
    });
  });

  group('Scenes', () {
    testWidgets('begin with the goals, and tick them off', (tester) async {
      await open(tester, token: 'saved');
      await goTo(tester, AppTab.scenes);
      await tap(tester, find.text('Title of dispatch-rate-negotiation'));
      expect(find.text('Hi, this is Mike.'), findsOneWidget);
      expect(find.text('Vaznini so‘rang'), findsOneWidget);
      await tap(tester, text(Tr.scenePhrases));
      expect(find.text('What does it pay?'), findsOneWidget);

      await say(tester);
      expect(find.text('I need a better rate'), findsOneWidget);
      expect(find.text('Best I can do is 2,100.'), findsOneWidget);
      expect(text(Tr.goalNext), findsOneWidget);
      expect(find.text('Narxni kelishing'), findsOneWidget);
      expect(find.text('Vaznini so‘rang'), findsNothing);

      app.player.finish();
      await pumps(tester);
      app.server.answers['POST /api/v1/chat/voice-turn'] = (_) =>
          jsonAnswer(sceneAnswer(heard: 'Deal.', goalsDone: ['g1', 'g2']));
      await say(tester);
      expect(text(Tr.goalsAll), findsOneWidget);
      app.player.finish();
      await pumps(tester);
      await tap(tester, button(Tr.sceneAgain));
      expect(find.text('Vaznini so‘rang'), findsOneWidget);
      expect(find.text('Deal.'), findsNothing);
    });

    testWidgets('of the Pro plan say so', (tester) async {
      await open(tester, token: 'saved');
      await goTo(tester, AppTab.scenes);
      expect(find.text('Pro'), findsOneWidget);
      await tap(tester, find.text('Title of visa-us-f1-student'));
      expect(text(Tr.onlyPro), findsOneWidget);
      expect(find.text('Hi, this is Mike.'), findsNothing);
    });
  });

  group('Without a connection', () {
    testWidgets('the saved session is kept, can be retried, and practice still works', (
      tester,
    ) async {
      final server = FakeServer()..isOffline = true;
      await open(tester, token: 'saved', server: server);
      expect(text(Tr.offlineTitle), findsOneWidget);

      await goTo(tester, AppTab.words);
      await tap(tester, text(Tr.reviewStart));
      expect(find.text('think'), findsOneWidget);
      await tap(tester, text(Tr.showAnswer));
      await tap(tester, text(Tr.gradeGood));
      expect(find.text('weather'), findsOneWidget);
      await tap(tester, button(Tr.close));

      await goTo(tester, AppTab.sounds);
      await tap(tester, find.text('Jarangsiz th'));
      expect(text(Tr.examples), findsOneWidget);
      await reach(tester, find.text('month'));
      expect(text(Tr.sayYourself), findsNothing, reason: 'nobody could listen');
      await tap(tester, button(Tr.listen).first);
      expect(
        text(Tr.errorSessionEnded).evaluate().length + text(Tr.errorConnection).evaluate().length,
        1,
      );
      await tap(tester, back);

      await goTo(tester, AppTab.scenes);
      await reach(tester, text(Tr.drillPicture));
      await tap(tester, text(Tr.drillPicture));
      await tap(tester, text(Tr.timerStart));
      await tester.pump(const Duration(seconds: 2));
      expect(find.textContaining('Tayyorlaning'), findsOneWidget);
      await tap(tester, back);

      server.isOffline = false;
      await goTo(tester, AppTab.talk);
      await tap(tester, text(Tr.retry));
      expect(text(Tr.topicTitle), findsOneWidget);
    });

    testWidgets('a build without a server address says so', (tester) async {
      await open(tester, baseUrl: null);
      expect(text(Tr.noServerTitle), findsOneWidget);
      expect(find.textContaining('API_BASE_URL'), findsOneWidget);
      expect(app.server.requests, isEmpty);
    });
  });

  group('Profile', () {
    Future<void> openProfile(WidgetTester tester, [FakeServer? server]) async {
      await open(tester, token: 'saved', server: server);
      await tap(tester, button(Tr.profile));
    }

    Future<void> tapIn(WidgetTester tester, Finder finder) async {
      await reach(tester, finder);
      await tester.tap(finder);
      await pumps(tester);
    }

    testWidgets('switching the language changes the whole app', (tester) async {
      await openProfile(tester);
      for (final lang in UiLang.values) {
        await tapIn(tester, find.text(lang.label));
        expect(find.text(Tr.profile.of(lang)), findsOneWidget);
        await reach(tester, find.text(Tr.accent.of(lang)));
      }
      await tester.binding.handlePopRoute();
      await pumps(tester);
      expect(find.text(Tr.tabTalk.of(UiLang.values.last)), findsOneWidget);
    });

    testWidgets('somebody else can read words and sentences', (tester) async {
      await openProfile(tester, FakeServer()..isOffline = false);
      final speaker = app.viewModel.speaker;
      Future<void> hear(String word) async {
        speaker.say(word).ignore();
        await pumps(tester);
        app.player.finish();
        await pumps(tester);
      }

      await hear('think');
      await hear('think');
      app.server.answers['GET /api/v1/voices'] = (_) => offline();
      await tapIn(tester, text(Tr.voiceReader));
      expect(text(Tr.errorConnection), findsOneWidget);
      app.server.answers['GET /api/v1/voices'] = (_) => jsonAnswer({
        'voices': [
          voice('Jonli', ['woman']),
          voice('Yo‘g‘on', ['man3']),
        ],
      });
      await tap(tester, text(Tr.retry));
      expect(text(Tr.voicesWomen), findsOneWidget);
      expect(text(Tr.voicesMen), findsOneWidget);
      await tap(tester, find.text('Yo‘g‘on'));
      app.player.finish();
      await pumps(tester);
      expect(app.viewModel.session.user!.voices, {'reader': 'man3'});
      await hear('think'); // the same word is asked for again: it sounds another way now
      final words = app.server
          .to('POST /api/v1/tts/speak')
          .where((request) => request.json['text'] == 'think');
      expect(words.map((request) => request.json.containsKey('speaker')), [false, false]);
    });

    testWidgets('an account gets its Telegram, and with it what was done in the bot', (
      tester,
    ) async {
      await openProfile(tester);
      await tapIn(tester, text(Tr.tgLink));
      expect(
        app.server.to('POST /api/v1/account/telegram/door').single.authorization,
        'Bearer saved',
      );
      app.server.requests.clear();
      final joined = {...app.server.user, 'hasTelegram': true};
      app.server.answers['POST /api/v1/auth/telegram/door/wait'] = (_) =>
          jsonAnswer({'status': 'open', ...app.server.session('saved'), 'user': joined});
      app.server.answers['GET /api/v1/account/me'] = (_) => jsonAnswer({'user': joined});
      await tester.pump(TelegramDoorPanel.lookEvery);
      await pumps(tester);
      expect(find.text('47'), findsNothing);
      expect(text(Tr.tgLinked), findsOneWidget);
      expect(text(Tr.tgLink), findsNothing);
      expect(app.server.to('GET /api/v1/vocab/daily'), isNotEmpty); // the words are asked for again
    });

    testWidgets('dark can be chosen, whatever the phone is set to', (tester) async {
      await openProfile(tester);
      Brightness brightness() => Theme.of(tester.element(text(Tr.profile))).brightness;
      expect(brightness(), Brightness.light);
      await tapIn(tester, text(Tr.themeDark));
      expect(brightness(), Brightness.dark);
    });

    testWidgets('signing out leads back to the sign-in form', (tester) async {
      await openProfile(tester);
      expect(find.text('Dilnoza'), findsOneWidget);
      await tapIn(tester, text(Tr.signOut));
      await reach(tester, text(Tr.accountNone));
      expect(find.text('Dilnoza'), findsNothing);
      await tapIn(tester, find.widgetWithText(FilledButton, Tr.signIn.uzLatn));
      expect(text(Tr.signInTitle), findsOneWidget);
    });

    testWidgets('a group is joined with a code, after reading what the teacher will see', (
      tester,
    ) async {
      final server = FakeServer();
      await openProfile(tester, server);
      const group = {'id': 'g1', 'name': 'B2 kechki', 'teacherName': 'Nodira Aliyeva'};
      server.answers['GET /api/v1/groups/by-code/K7M2PX'] = (_) =>
          jsonAnswer({'error': 'WRONG_CODE'}, 404);
      await tester.enterText(input(Tr.groupCode), 'K7M2PX');
      await tap(tester, text(Tr.groupFind));
      expect(text(Tr.errorWrongCode), findsOneWidget);

      server.answers['GET /api/v1/groups/by-code/K7M2PX'] = (_) => jsonAnswer({'group': group});
      server.answers['POST /api/v1/groups/join'] = (_) {
        server
          ..groups = [group]
          ..homework = [
            homeworkItem('h1', {'kind': 'scene', 'slug': 'visa-us-f1-student'}),
          ];
        return jsonAnswer({'group': group});
      };
      await tap(tester, text(Tr.groupFind));
      expect(find.text('B2 kechki'), findsOneWidget);
      expect(text(Tr.groupConsent), findsOneWidget);
      expect(server.to('POST /api/v1/groups/join'), isEmpty);
      await tap(tester, text(Tr.groupJoin));
      expect(server.to('POST /api/v1/groups/join').single.json, {'code': 'K7M2PX'});
      expect(text(Tr.groupConsent), findsNothing);
      expect(find.text('B2 kechki'), findsOneWidget);
      expect(app.viewModel.hub.homework, hasLength(1));

      server.answers['DELETE /api/v1/groups/g1/membership'] = (_) {
        server
          ..groups = []
          ..homework = [];
        return jsonAnswer({'left': true});
      };
      await tap(tester, text(Tr.groupLeave).first);
      expect(server.to('DELETE /api/v1/groups/g1/membership'), isEmpty, reason: 'asks first');
      await tap(tester, text(Tr.groupLeaveSure));
      expect(find.text('B2 kechki'), findsNothing);
    });

    testWidgets('deleting the account warns first and needs the password', (tester) async {
      await openProfile(tester);
      app.server.answers['DELETE /api/v1/account'] = (_) =>
          jsonAnswer({'error': 'INVALID_PASSWORD'}, 403);
      await tapIn(tester, text(Tr.deleteAccount));
      expect(text(Tr.deleteWarning), findsOneWidget);
      await tap(tester, text(Tr.cancel));
      expect(app.server.to('DELETE /api/v1/account'), isEmpty);

      await tapIn(tester, text(Tr.deleteAccount));
      await tap(tester, text(Tr.deleteConfirm));
      expect(text(Tr.needValue), findsOneWidget);
      expect(app.server.to('DELETE /api/v1/account'), isEmpty);

      await tester.enterText(field(Tr.password), 'wrong');
      await tap(tester, text(Tr.deleteConfirm));
      expect(text(Tr.errorWrongPassword), findsOneWidget);

      app.server.answers['DELETE /api/v1/account'] = (_) => jsonAnswer({'deleted': true});
      await tester.enterText(field(Tr.password), 'secret1');
      await tap(tester, text(Tr.deleteConfirm));
      expect(app.server.to('DELETE /api/v1/account').last.json, {'password': 'secret1'});
      expect(text(Tr.accountDeleted), findsOneWidget);
      await reach(tester, text(Tr.accountNone));
    });

    testWidgets('an account without a password is not asked for one', (tester) async {
      final server = FakeServer();
      server.user = {...server.user, 'hasPassword': false};
      server.answers['DELETE /api/v1/account'] = (_) => jsonAnswer({'deleted': true});
      await openProfile(tester, server);
      await tapIn(tester, text(Tr.deleteAccount));
      expect(text(Tr.changePassword), findsNothing);
      expect(text(Tr.addEmail), findsNothing);
      expect(find.byType(TextFormField), findsNothing);
      await tap(tester, text(Tr.deleteConfirm));
      expect(server.to('DELETE /api/v1/account').single.json, isEmpty);
    });

    testWidgets('an email for password recovery can be added', (tester) async {
      await openProfile(tester);
      await reach(tester, text(Tr.addEmail));
      expect(text(Tr.emailMissing), findsOneWidget);
      await tapIn(tester, text(Tr.addEmail));
      await tester.enterText(field(Tr.email), 'not an email');
      await tester.enterText(field(Tr.currentPassword), 'secret1');
      await tap(tester, text(Tr.save));
      expect(text(Tr.needEmail), findsOneWidget);
      expect(app.server.to('POST /api/v1/account/email'), isEmpty);

      app.server.answers['POST /api/v1/account/email'] = (_) => jsonAnswer({'error': 'x'}, 409);
      await tester.enterText(field(Tr.email), ' dilnoza@mail.example ');
      await tap(tester, text(Tr.save));
      expect(text(Tr.errorNameTaken), findsOneWidget);

      app.server.answers['POST /api/v1/account/email'] = (_) => jsonAnswer({
        'user': {...app.server.user, 'email': 'dilnoza@mail.example'},
      });
      await tap(tester, text(Tr.save));
      expect(app.server.to('POST /api/v1/account/email').last.json, {
        'email': 'dilnoza@mail.example',
        'password': 'secret1',
      });
      expect(text(Tr.emailSaved), findsOneWidget);
      expect(find.text('dilnoza@mail.example'), findsOneWidget);
      expect(text(Tr.changeEmail), findsOneWidget);
    });

    testWidgets('the password can be changed', (tester) async {
      await openProfile(tester);
      app.server.answers['POST /api/v1/account/password'] = (_) =>
          jsonAnswer(app.server.session('fresh'));
      await tapIn(tester, text(Tr.changePassword));
      await tester.enterText(field(Tr.currentPassword), 'secret1');
      await tester.enterText(field(Tr.newPassword), 'secret2');
      await tap(tester, text(Tr.save));
      expect(text(Tr.passwordChanged), findsOneWidget);
      expect(app.api.token, 'fresh');
    });
  });

  testWidgets('every screen fits a small phone with large text, in every language', (tester) async {
    final server = FakeServer()
      ..groups = [
        {'id': 'g1', 'name': 'B2 kechki guruh, payshanba', 'teacherName': 'Nodira Aliyeva'},
      ]
      ..homework = [
        homeworkItem('h1', {'kind': 'speak'}, score: 75, attempts: 1, detail: markedAnswer),
        homeworkItem('h2', {'kind': 'words'}),
      ];
    server.user = {
      ...server.user,
      'cefrLevel': 'B1',
      'cefrScore': 48.2,
      'progress': {'nextLevel': 'B2', 'pointsToNextLevel': 14.8},
      'avgIntelligibility': 81,
      'sessionsCount': 128,
      'currentStreak': 12,
    };
    server.answers['GET /api/v1/sounds/9/course'] = (_) => jsonAnswer({
      'course': {
        'words': ['c{a}t', 'b{e}d', 'underst{a}nd'],
      },
    });
    server.answers['POST /api/v1/coach/conversations/thread-1/summary'] = (_) => jsonAnswer({
      'summary': {
        'summary': 'Ishga borish haqida gaplashdingiz.',
        'mistakes': markedAnswer['mistakes'],
        'phrases': [
          {'english': 'be stuck in traffic', 'meaning': 'tirbandlikda qolmoq'},
        ],
        'nextStep': 'O‘tgan zamonni mashq qiling.',
      },
    });
    await open(tester, token: 'saved', server: server);
    tester.view
      ..physicalSize = const Size(320, 568) * 2
      ..devicePixelRatio = 2;
    tester.platformDispatcher.textScaleFactorTestValue = 1.3;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);

    final vm = app.viewModel;
    server.answers['POST /api/v1/coach/turn'] = (_) =>
        lines(talkEvents(repeat: 'I think it is a good idea to go there tomorrow'));
    await answer(tester, 'Hello');
    final [free, locked] = vm.hub.scenes;
    final pages = <String, Widget Function()>{
      'a scene': () => SceneRoom(viewModel: vm, scene: free),
      'a sound': () => SoundPage(viewModel: vm, rule: vm.rules[8]),
      'homework': () => HomeworkPage(viewModel: vm, homework: vm.hub.homework.last),
      'the profile': () => ProfilePage(viewModel: vm),
      'the voices': () => VoicesPage(viewModel: vm),
      'the voices of a partner': () => VoicesPage(viewModel: vm, partner: vm.coach.partner),
      'cards': () => CardReviewPage(viewModel: vm, cards: vm.words.words),
      'no cards': () => CardReviewPage(viewModel: vm, cards: const []),
      'an exam task': () => DrillPage(viewModel: vm, drill: vm.drills.first),
      'the summary': () => TalkSummaryPage(viewModel: vm, threadId: 'thread-1'),
      'the companion': () => MatePage(viewModel: vm),
      'a look back': () =>
          MateRecapPage(viewModel: vm, threadId: 'mate-1', onEnglish: () {}, onNew: () {}),
    };
    expect(vm.canPlay(locked), isFalse);

    /// Goes down the page, so that all of it is built.
    Future<void> expectFits(String what) async {
      await pumps(tester);
      final lists = find.byWidgetPredicate(
        (it) => it is ListView && it.scrollDirection == Axis.vertical,
      );
      for (var i = 0; i < 6; i += 1) {
        expect(tester.takeException(), isNull, reason: '$what in ${vm.uiLang.name}');
        if (lists.evaluate().isEmpty) return;
        await tester.drag(lists.last, const Offset(0, -350), warnIfMissed: false);
        await tester.pump(const Duration(milliseconds: 400));
      }
    }

    // The help in a talk, on the way: asking, the answer, and the simpler line
    final coach = vm.coach..isTyping = true;
    vm.setTab(AppTab.talk);
    for (final lang in UiLang.values) {
      vm.setUiLang(lang);
      await coach.askHow();
      await expectFits('asking');
      await coach.sendText('ertaga kela olmayman');
      await expectFits('an answer');
      await coach.endHelp();
      coach.saySimpler(coach.turns.last).ignore();
      await expectFits('a simpler line');
      app.player.finish();
      await pumps(tester);
    }
    server.answers['POST /api/v1/coach/turn'] = (_) => lines(
      talkEvents(
        heard: 'I think it is good to go there tomorrow with all of my friends',
        hint: 'Bu qachon bo‘lgan? Birinchi so‘zga yana bir marta qarang.',
        practisedRule: 'Predloglar (in, on, at, to)',
      ),
    );
    await answer(tester, 'Hello');
    for (final lang in UiLang.values) {
      vm.setUiLang(lang);
      await expectFits('a mistake to find');
      await coach.beginFix(coach.turns.last);
      await coach.sendText('it is good');
      await expectFits('a mistake being put right');
      await coach.endHelp();
    }
    await coach.showAnswer(coach.turns.last);
    await expectFits('the answer');
    coach.isTyping = false;

    for (final lang in UiLang.values) {
      vm.setUiLang(lang);
      for (final tab in AppTab.values) {
        vm.setTab(tab);
        await expectFits(tab.name);
      }
      for (final MapEntry(key: name, value: build) in pages.entries) {
        openPage<void>(tester.element(find.byType(AbrTabBar)), build()).ignore();
        await expectFits(name);
        if (name == 'cards') {
          await tap(tester, text(Tr.showAnswer));
          await expectFits('a turned card');
        }
        if (name == 'the companion') {
          Future<void> toTop() async {
            await tester.drag(find.byType(ListView).last, const Offset(0, 3000));
            await pumps(tester);
          }

          await toTop();
          await tap(tester, text(Tr.mateDebate));
          await expectFits('a debate to choose');
          await toTop();
          await tap(tester, text(Tr.mateFree));
          await tap(tester, text(Tr.mateBegin));
          await tap(tester, button(Tr.typeInstead));
          await tester.enterText(find.byType(TextField), 'Men bankda ishlayman');
          await tap(tester, button(Tr.send));
          expect(text(Tr.mateForget), findsOneWidget);
          await expectFits('a talk in Uzbek');
          await tap(tester, button(Tr.mateFacts));
          await expectFits('what is known');
          await tester.binding.handlePopRoute();
          await pumps(tester);
          await tester.binding.handlePopRoute(); // first out of the talk
          await pumps(tester);
          expect(text(Tr.mateBegin), findsOneWidget);
          await tap(tester, button(Tr.mateHistory));
          await expectFits('earlier talks');
          await tester.binding.handlePopRoute();
          await pumps(tester);
        }
        await tester.binding.handlePopRoute();
        await pumps(tester);
      }
    }
    await vm.session.signOut();
    vm.setTab(AppTab.today);
    for (final lang in UiLang.values) {
      vm.setUiLang(lang);
      await expectFits('signing in');
    }
  });
}

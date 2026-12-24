import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/data/services/tilora_api_service.dart';
import 'package:tilora_mobile/domain/models/phonetic_rule.dart';
import 'package:tilora_mobile/domain/models/sm2_card.dart';
import 'package:tilora_mobile/ui/features/auth/view_models/session_view_model.dart';
import 'package:tilora_mobile/ui/features/home/view_models/app_view_model.dart';

import 'support/fakes.dart';

Matcher failsWith(ApiError error) =>
    throwsA(isA<ApiException>().having((e) => e.error, 'error', error));

void main() {
  group('Signing in', () {
    test('sends the credentials, keeps the token and survives a restart', () async {
      final app = await TestApp.start();
      expect(app.viewModel.session.status, SessionStatus.signedOut);

      await app.viewModel.session.signIn(' dilnoza ', 'secret 1');
      final sent = app.server.to('POST /api/v1/auth/login').single;
      expect(sent.json, {'identifier': 'dilnoza', 'password': 'secret 1'});
      expect(sent.authorization, isNull);
      expect(app.viewModel.session.status, SessionStatus.signedIn);
      expect(app.viewModel.session.user?.displayName, 'Dilnoza');
      expect(await savedToken(), 'login-token');

      final reopened = await app.restart();
      expect(reopened.viewModel.session.status, SessionStatus.signedIn);
      expect(app.server.to('GET /api/v1/account/me').single.authorization, 'Bearer login-token');
    });

    test('explains a wrong password and stays signed out', () async {
      final app = await TestApp.start();
      app.server.answers['POST /api/v1/auth/login'] =
          (_) => jsonAnswer({'error': 'INVALID_CREDENTIALS', 'message': 'x'}, 401);
      await expectLater(
        app.viewModel.session.signIn('dilnoza', 'wrong'),
        failsWith(ApiError.wrongLogin),
      );
      expect(app.viewModel.session.status, SessionStatus.signedOut);
      expect(app.viewModel.session.endedByServer, isFalse);
      expect(await savedToken(), isNull);
    });

    test('registers with the chosen language and leaves out an empty email', () async {
      final app = await TestApp.start();
      app.viewModel.setUiLang(UiLang.ru);
      Future<void> register(String email) => app.viewModel.session.register(
            username: 'dilnoza',
            displayName: 'Dilnoza',
            password: 'secret1',
            email: email,
            uiLang: app.viewModel.uiLang,
            accent: app.viewModel.targetAccent,
          );

      await register('');
      final expected = {
        'username': 'dilnoza',
        'displayName': 'Dilnoza',
        'password': 'secret1',
        'uiLang': 'ru',
        'targetAccent': 'US',
      };
      expect(app.server.to('POST /api/v1/auth/register').single.json, expected);
      expect(await savedToken(), 'new-token');

      await register('d@example.com');
      expect(
        app.server.to('POST /api/v1/auth/register').last.json,
        {...expected, 'email': 'd@example.com'},
      );
    });

    test('reports a taken name, too many attempts and a missing mail service', () async {
      final app = await TestApp.start();
      final session = app.viewModel.session;
      app.server.answers['POST /api/v1/auth/login'] =
          (_) => jsonAnswer({'error': 'TOO_MANY_ATTEMPTS', 'retryAfterSec': 60}, 429);
      await expectLater(session.signIn('a', 'b'), failsWith(ApiError.tooManyAttempts));

      app.server.answers['POST /api/v1/auth/register'] =
          (_) => jsonAnswer({'error': 'REQUEST_ERROR', 'message': 'x'}, 409);
      await expectLater(
        session.register(
          username: 'dilnoza',
          displayName: 'D',
          password: 'secret1',
          email: '',
          uiLang: UiLang.en,
          accent: AccentTarget.us,
        ),
        failsWith(ApiError.nameTaken),
      );

      app.server.answers['POST /api/v1/auth/password/forgot'] =
          (_) => jsonAnswer({'error': 'MAIL_NOT_CONFIGURED', 'message': 'x'}, 503);
      await expectLater(session.requestPasswordReset('d@e.uz'), failsWith(ApiError.noMail));
      app.server.answers['POST /api/v1/auth/password/forgot'] = (_) => jsonAnswer({'ok': true});
      await session.requestPasswordReset(' d@e.uz ');
      expect(
        app.server.to('POST /api/v1/auth/password/forgot').last.json,
        {'email': 'd@e.uz'},
      );
    });

    test('the page of a public Wi-Fi is a connection problem, not an answer', () async {
      final app = await TestApp.start();
      app.server.answers['POST /api/v1/auth/login'] =
          (_) => jsonAnswer(null, 200); // valid HTTP, but not what the API sends
      await expectLater(app.viewModel.session.signIn('a', 'b'), failsWith(ApiError.connection));
    });
  });

  group('A saved session', () {
    test('is kept while the server cannot be reached, and can be retried', () async {
      final server = FakeServer()..answers['GET /api/v1/account/me'] = (_) => offline();
      final app = await TestApp.start(token: 'saved', server: server);
      final session = app.viewModel.session;
      expect(session.status, SessionStatus.unreachable);
      expect(await savedToken(), 'saved');

      // Practice that needs no server still works
      app.viewModel.gradeCard(app.viewModel.dueCards.first.id, Sm2Quality.good);
      expect(app.viewModel.rules, hasLength(12));

      server.answers['GET /api/v1/account/me'] = (_) => jsonAnswer({'user': server.user});
      await session.restore();
      expect(session.status, SessionStatus.signedIn);
      expect(server.requests.last.authorization, 'Bearer saved');
    });

    test('is kept when the server answers with an error of its own', () async {
      final server = FakeServer()
        ..answers['GET /api/v1/account/me'] = (_) => jsonAnswer({'error': 'INTERNAL_ERROR'}, 500);
      final app = await TestApp.start(token: 'saved', server: server);
      expect(app.viewModel.session.status, SessionStatus.unreachable);
      expect(await savedToken(), 'saved');
    });

    test('is dropped when the server no longer accepts it', () async {
      final server = FakeServer()
        ..answers['GET /api/v1/account/me'] = (_) => jsonAnswer({'error': 'ACCOUNT_NOT_FOUND'}, 401);
      final app = await TestApp.start(token: 'saved', server: server);
      expect(app.viewModel.session.status, SessionStatus.signedOut);
      expect(app.viewModel.session.endedByServer, isTrue);
      expect(await savedToken(), isNull);
    });
  });

  test('a 401 on any request leads to the sign-in screen and clears the session', () async {
    final app = await TestApp.start(token: 'saved');
    app.viewModel.setTab(2);
    app.server.answers['POST /api/v1/chat/turn'] =
        (_) => jsonAnswer({'error': 'REQUEST_ERROR', 'message': 'expired'}, 401);
    expect(await app.viewModel.brokerChat.send('Hello'), isFalse);
    await settle();

    expect(app.viewModel.selectedTab, AppViewModel.talkTab);
    expect(app.viewModel.session.status, SessionStatus.signedOut);
    expect(app.viewModel.session.endedByServer, isTrue);
    expect(app.viewModel.brokerChat.lines, isEmpty);
    expect(await savedToken(), isNull);
  });

  test('a late 401 for an old token does not end the session that replaced it', () async {
    final app = await TestApp.start(token: 'saved');
    app.server.answers['POST /api/v1/chat/turn'] = (_) {
      app.api.token = 'newer';
      return jsonAnswer({'error': 'REQUEST_ERROR'}, 401);
    };
    await app.viewModel.brokerChat.send('Hello');
    expect(app.viewModel.session.status, SessionStatus.signedIn);
    expect(app.api.token, 'newer');
  });

  group('Account', () {
    Future<TestApp> practised() async {
      final app = await TestApp.start(token: 'saved');
      app.viewModel.coach.optInDataset = true;
      await app.viewModel.coach.sendText('Hello there');
      app.player.finish();
      app.server.answers['POST /api/v1/chat/turn'] =
          (_) => jsonAnswer({'responseRaw': '{"reply":"Best I can do is 2,100."}'});
      await app.viewModel.brokerChat.send('Can you do 2,400?');
      app.viewModel.gradeCard('card_1', Sm2Quality.good);
      await settle();
      expect(app.viewModel.coach.turns, isNotEmpty);
      expect(app.viewModel.brokerChat.lines, hasLength(2));
      return app;
    }

    Future<void> expectCleared(TestApp app) async {
      expect(app.viewModel.session.status, SessionStatus.signedOut);
      expect(app.viewModel.session.user, isNull);
      expect(app.api.token, isNull);
      expect(await savedToken(), isNull);
      expect(app.viewModel.coach.turns, isEmpty);
      expect(app.viewModel.coach.optInDataset, isFalse);
      expect(app.viewModel.brokerChat.lines, isEmpty);
      expect((await app.restart()).viewModel.session.status, SessionStatus.signedOut);

      // The next learner on this phone does not continue the previous one's thread
      await app.viewModel.session.signIn('other', 'secret1');
      await app.viewModel.coach.sendText('Hi');
      expect(app.server.coachTurns.last.json, isNot(contains('threadId')));
    }

    test('signing out clears the session but not the offline progress', () async {
      final app = await practised();
      await app.viewModel.session.signOut();
      expect(app.viewModel.allCards.first.repetitions, 1);
      await expectCleared(app);
    });

    test('deleting the account sends the password and clears the session', () async {
      final app = await practised();
      app.server.answers['DELETE /api/v1/account'] = (_) => jsonAnswer({'deleted': true});
      await app.viewModel.session.deleteAccount(password: 'secret1');
      expect(app.server.to('DELETE /api/v1/account').single.json, {'password': 'secret1'});
      await expectCleared(app);
    });

    test('a wrong password deletes nothing and keeps the session', () async {
      final app = await practised();
      app.server.answers['DELETE /api/v1/account'] =
          (_) => jsonAnswer({'error': 'INVALID_PASSWORD', 'message': 'x'}, 403);
      await expectLater(
        app.viewModel.session.deleteAccount(password: 'wrong'),
        failsWith(ApiError.wrongPassword),
      );
      expect(app.viewModel.session.status, SessionStatus.signedIn);
      expect(app.viewModel.coach.turns, isNotEmpty);
      expect(await savedToken(), 'saved');
    });

    test('changing the password replaces the token', () async {
      final app = await TestApp.start(token: 'saved');
      app.server.answers['POST /api/v1/account/password'] =
          (_) => jsonAnswer(app.server.session('fresh'));
      await app.viewModel.session.changePassword(currentPassword: 'old', newPassword: 'newer1');
      final sent = app.server.to('POST /api/v1/account/password').single;
      expect(sent.json, {'currentPassword': 'old', 'newPassword': 'newer1'});
      expect(sent.authorization, 'Bearer saved');
      expect(app.api.token, 'fresh');
      expect(await savedToken(), 'fresh');
    });
  });

  test('the broker is reminded of the earlier lines', () async {
    final app = await TestApp.start(token: 'saved');
    app.server.answers['POST /api/v1/chat/turn'] =
        (_) => jsonAnswer({'responseRaw': '{"reply":"No."}'});
    await app.viewModel.brokerChat.send('First');
    await app.viewModel.brokerChat.send('Second');
    final sent = app.server.to('POST /api/v1/chat/turn').last.json;
    expect(sent['userUtterance'], 'Second');
    expect(sent['history'], [
      {'role': 'user', 'text': 'First'},
      {'role': 'ai', 'text': 'No.'},
    ]);
  });
}

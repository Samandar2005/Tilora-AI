import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/config/api_address.dart';
import 'package:tilora_mobile/data/services/tilora_api_service.dart';
import 'package:tilora_mobile/ui/features/auth/view_models/session_view_model.dart';

import 'support/fakes.dart';

void main() {
  String? resolve(
    String fromBuild, {
    bool release = false,
    bool web = false,
    TargetPlatform platform = TargetPlatform.android,
  }) =>
      ApiAddress.resolve(fromBuild: fromBuild, release: release, web: web, platform: platform);

  test('a release build accepts https only and has no default', () {
    expect(resolve('https://api.tilora.uz/', release: true), 'https://api.tilora.uz');
    expect(resolve('', release: true), isNull);
    expect(resolve('  ', release: true), isNull);
    expect(resolve('http://api.tilora.uz', release: true), isNull);
    expect(resolve('api.tilora.uz', release: true), isNull);
    expect(resolve('https://', release: true), isNull);
  });

  test('a debug build defaults to the API on the developer’s computer', () {
    expect(resolve(''), 'http://10.0.2.2:3010');
    expect(resolve('', platform: TargetPlatform.iOS), 'http://127.0.0.1:3010');
    expect(resolve('', web: true), 'http://127.0.0.1:3010');
    expect(resolve('http://192.168.1.5:3010'), 'http://192.168.1.5:3010');
    expect(resolve('ftp://192.168.1.5'), isNull);
  });

  test('without an address nothing is sent, not even the saved session', () async {
    final app = await TestApp.start(token: 'saved', baseUrl: null);
    expect(app.viewModel.session.status, SessionStatus.notConfigured);
    await expectLater(
      app.api.login('dilnoza', 'secret'),
      throwsA(isA<ApiException>().having((e) => e.error, 'error', ApiError.notConfigured)),
    );
    expect(app.server.requests, isEmpty);
    expect(await savedToken(), 'saved');
  });
}

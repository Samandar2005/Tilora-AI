import 'package:flutter/foundation.dart';

/// Where the API lives. Set at build time: `--dart-define=API_BASE_URL=https://api.example.uz`.
abstract final class ApiAddress {
  static const String _fromBuild = String.fromEnvironment('API_BASE_URL');

  /// The address for this build, or `null` when it has none it may use.
  static String? current() => resolve(
        fromBuild: _fromBuild,
        release: kReleaseMode,
        web: kIsWeb,
        platform: defaultTargetPlatform,
      );

  /// Release builds talk to `https://` only and have no default, so that a build made without
  /// the address says so instead of sending passwords and voice over an open connection.
  static String? resolve({
    required String fromBuild,
    required bool release,
    required bool web,
    required TargetPlatform platform,
  }) {
    if (fromBuild.trim().isNotEmpty) return normalize(fromBuild, httpsOnly: release);
    if (release) return null;
    // The Android emulator reaches the computer it runs on through 10.0.2.2
    final host = !web && platform == TargetPlatform.android ? '10.0.2.2' : '127.0.0.1';
    return 'http://$host:3010';
  }

  /// The address without a trailing slash, or `null` when it cannot be used.
  static String? normalize(String raw, {required bool httpsOnly}) {
    final uri = Uri.tryParse(raw.trim());
    if (uri == null || uri.host.isEmpty) return null;
    if (uri.scheme != 'https' && (httpsOnly || uri.scheme != 'http')) return null;
    return raw.trim().replaceAll(RegExp(r'/+$'), '');
  }
}

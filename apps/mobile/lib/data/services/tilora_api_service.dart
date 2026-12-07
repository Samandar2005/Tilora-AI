import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

class ApiHealthStatus {
  const ApiHealthStatus({
    required this.ok,
    required this.bot,
    required this.activeProviders,
  });

  final bool ok;
  final String bot;
  final List<String> activeProviders;
}

class LiveVoiceCoachResult {
  const LiveVoiceCoachResult({
    required this.heardTranscript,
    required this.intelligibilityPct,
    required this.estimatedCefr,
    required this.spokenFeedbackUz,
    required this.nativeDemoPhrase,
    required this.uzbekAudioBase64,
    required this.englishAudioBase64,
    this.betterNativeVariant = '',
    this.upgradeReasonUz = '',
    this.turnStatus = 'continue_chat',
    this.retryTarget = '',
    this.aiPartnerReply = '',
    this.pinpointFixes = const [],
  });

  final String heardTranscript;
  final int intelligibilityPct;
  final String estimatedCefr;
  final String spokenFeedbackUz;
  final String nativeDemoPhrase;
  final String uzbekAudioBase64;
  final String englishAudioBase64;
  final String betterNativeVariant;
  final String upgradeReasonUz;
  final String turnStatus;
  final String retryTarget;
  final String aiPartnerReply;
  final List<String> pinpointFixes;
}

/// Cross-platform HTTP client using `package:http` (Android, iOS & Web).
class TiloraApiService {
  TiloraApiService({
    String? baseUrl,
    http.Client? client,
  })  : baseUrl = baseUrl ?? defaultBaseUrl(),
        _client = client ?? http.Client();

  String baseUrl;
  final http.Client _client;
  String? _token;

  static String defaultBaseUrl() {
    if (kIsWeb) return 'http://127.0.0.1:3000';
    return 'http://10.0.2.2:3000';
  }

  Future<ApiHealthStatus> checkHealth() async {
    final uri = Uri.parse('${baseUrl.replaceAll(RegExp(r'/+$'), '')}/health');
    final res = await _client.get(uri).timeout(const Duration(seconds: 5));
    if (res.statusCode != 200) {
      throw Exception('API returned HTTP ${res.statusCode}');
    }
    final data = jsonDecode(res.body) as Map<String, Object?>;
    final providersMap = (data['providers'] as Map<String, Object?>?) ?? const {};
    final active = providersMap.entries
        .where((e) => e.value == true)
        .map((e) => e.key)
        .toList();
    return ApiHealthStatus(
      ok: data['status'] == 'ok',
      bot: (data['bot'] as String?) ?? '@tiloraAi_bot',
      activeProviders: active,
    );
  }

  Future<String> ensureDevToken(String uiLangCode, {bool devPro = true}) async {
    if (_token != null) return _token!;
    final uri = Uri.parse('${baseUrl.replaceAll(RegExp(r'/+$'), '')}/api/v1/auth/dev');
    final res = await _client
        .post(
          uri,
          headers: {'Content-Type': 'application/json; charset=UTF-8'},
          body: jsonEncode({
            'uiLang': uiLangCode,
            'demoUserNumber': devPro ? 7777 : 2001,
            'isPro': devPro,
          }),
        )
        .timeout(const Duration(seconds: 6));

    if (res.statusCode != 200) {
      throw Exception('Auth error HTTP ${res.statusCode}');
    }
    final json = jsonDecode(res.body) as Map<String, Object?>;
    final token = json['token'] as String?;
    if (token == null || token.isEmpty) {
      throw Exception('Missing token in auth response');
    }
    _token = token;
    return token;
  }

  Future<String> sendRoleplayTurn({
    required String scenarioSlug,
    required String userUtterance,
    required String accentCode,
    required String uiLangCode,
  }) async {
    final token = await ensureDevToken(uiLangCode);
    final uri = Uri.parse('${baseUrl.replaceAll(RegExp(r'/+$'), '')}/api/v1/chat/turn');
    final res = await _client
        .post(
          uri,
          headers: {
            'Content-Type': 'application/json; charset=UTF-8',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode({
            'scenarioSlug': scenarioSlug,
            'userUtterance': userUtterance,
            'activeSpeechSec': 12,
            'targetAccent': accentCode,
            'uiLang': uiLangCode,
          }),
        )
        .timeout(const Duration(seconds: 15));

    if (res.statusCode != 200) {
      throw Exception('Chat error HTTP ${res.statusCode}: ${res.body}');
    }

    final data = jsonDecode(res.body) as Map<String, Object?>;
    final raw = (data['responseRaw'] as String?) ?? '';
    try {
      final parsed = jsonDecode(raw) as Map<String, Object?>;
      if (parsed['reply'] is String) {
        return parsed['reply'] as String;
      }
    } catch (_) {
      // Plain text fallback
    }
    return raw;
  }

  Future<LiveVoiceCoachResult> sendLiveVoiceCoachTurn({
    required Uint8List wavBytes,
    required String expectedText,
    required String accentCode,
    required String uiLangCode,
    required bool optInDataset,
    String conversationContext = 'daily_life',
    String repairTarget = '',
  }) async {
    final token = await ensureDevToken(uiLangCode);
    final uri = Uri.parse(
      '${baseUrl.replaceAll(RegExp(r'/+$'), '')}/api/v1/coach/live-voice-turn',
    );
    final res = await _client
        .post(
          uri,
          headers: {
            'Content-Type': 'application/json; charset=UTF-8',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode({
            'audioBase64': base64Encode(wavBytes),
            'mimeType': 'audio/wav',
            'expectedText': expectedText,
            'conversationContext': conversationContext,
            'repairTarget': repairTarget,
            'activeSpeechSec': 8,
            'targetAccent': accentCode,
            'uiLang': uiLangCode,
            'optInDataset': optInDataset,
          }),
        )
        .timeout(const Duration(seconds: 25));

    if (res.statusCode != 200) {
      throw Exception('Live Coach HTTP ${res.statusCode}: ${res.body}');
    }

    final json = jsonDecode(res.body) as Map<String, Object?>;
    final analysis = (json['analysis'] as Map<String, Object?>?) ?? const {};
    final rawPinpoints = (analysis['pinpoint_fixes'] as List<Object?>?) ?? const [];
    final pinpointFixes = rawPinpoints
        .whereType<Map<String, Object?>>()
        .map((p) => '${p['word'] ?? ''}: ${p['wrong_part'] ?? ''} -> ${p['how_to_fix_uz'] ?? ''}')
        .toList();

    return LiveVoiceCoachResult(
      heardTranscript: (analysis['heard_transcript'] as String?) ?? '',
      intelligibilityPct: ((analysis['intelligibility_pct'] as num?) ?? 0).round(),
      estimatedCefr: (analysis['estimated_cefr'] as String?) ?? 'B1',
      spokenFeedbackUz: (analysis['spoken_feedback_localized'] as String?) ?? '',
      nativeDemoPhrase: (analysis['native_demo_phrase'] as String?) ?? '',
      uzbekAudioBase64: (json['uzbekFeedbackAudioBase64'] as String?) ?? '',
      englishAudioBase64: (json['englishDemoAudioBase64'] as String?) ?? '',
      betterNativeVariant: (analysis['better_native_variant'] as String?) ?? '',
      upgradeReasonUz: (analysis['upgrade_reason_uz'] as String?) ?? '',
      turnStatus: (analysis['turn_status'] as String?) ?? 'continue_chat',
      retryTarget: (analysis['retry_target'] as String?) ?? '',
      aiPartnerReply: (analysis['ai_partner_reply'] as String?) ?? '',
      pinpointFixes: pinpointFixes,
    );
  }
}

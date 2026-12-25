import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';

import '../../domain/models/account.dart';
import '../../domain/models/coach_turn.dart';
import '../../domain/models/phonetic_rule.dart';
import '../../domain/use_cases/speech_capture.dart';

/// Why a request failed, in terms the app can explain to the learner.
enum ApiError {
  notConfigured,
  connection,
  server,
  sessionEnded,
  wrongLogin,
  wrongPassword,
  nameTaken,
  invalidInput,
  dailyLimit,
  tooManyAttempts,
  noMail,
  noSpeech,
}

class ApiException implements Exception {
  const ApiException(this.error);

  final ApiError error;

  @override
  String toString() => 'ApiException(${error.name})';
}

/// One line of a written dialogue.
class ChatLine {
  const ChatLine({required this.fromLearner, required this.text});

  final bool fromLearner;
  final String text;
}

/// Client of the Tilora API. Every failure is an [ApiException].
class TiloraApiService {
  TiloraApiService({required this.baseUrl, http.Client? client}) : _client = client ?? http.Client();

  /// `null` when this build has no address it may use; every call then fails without being sent.
  String? baseUrl;

  /// The current session, sent with every request that needs one.
  String? token;

  /// Called when the server no longer accepts [token].
  VoidCallback? onSessionEnded;

  final http.Client _client;

  static const Duration _timeout = Duration(seconds: 20);

  /// Uploading a minute of speech over a slow network, analysing it and making two voices.
  static const Duration _aiTimeout = Duration(seconds: 90);

  Future<AuthSession> login(String identifier, String password) async => _session(
        await _json('POST', '/api/v1/auth/login', signedIn: false, body: {
          'identifier': identifier.trim(),
          'password': password,
        }),
      );

  Future<AuthSession> register({
    required String username,
    required String displayName,
    required String password,
    required String email,
    required UiLang uiLang,
    required AccentTarget accent,
  }) async =>
      _session(
        await _json('POST', '/api/v1/auth/register', signedIn: false, body: {
          'username': username.trim(),
          'displayName': displayName.trim(),
          'password': password,
          if (email.trim().isNotEmpty) 'email': email.trim(),
          'uiLang': uiLang.code,
          'targetAccent': accent.code,
        }),
      );

  /// The local API's test account. Debug builds only: a real server does not have this route.
  Future<AuthSession> signInDemo(UiLang uiLang) async {
    if (!kDebugMode) throw const ApiException(ApiError.notConfigured);
    return _session(
      await _json('POST', '/api/v1/auth/dev', signedIn: false, body: {
        'uiLang': uiLang.code,
        'demoUserNumber': 2001,
      }),
    );
  }

  Future<void> requestPasswordReset(String email) => _json(
        'POST',
        '/api/v1/auth/password/forgot',
        signedIn: false,
        body: {'email': email.trim()},
      );

  Future<UserProfile> fetchProfile() async => _user(await _json('GET', '/api/v1/account/me'));

  Future<UserProfile> updateProfile({
    required UiLang uiLang,
    required AccentTarget accent,
  }) async =>
      _user(
        await _json('PATCH', '/api/v1/account/profile', body: {
          'uiLang': uiLang.code,
          'targetAccent': accent.code,
        }),
      );

  /// Ends every other session of the account, so the returned token replaces the current one.
  Future<AuthSession> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async =>
      _session(
        await _json('POST', '/api/v1/account/password', body: {
          'currentPassword': currentPassword,
          'newPassword': newPassword,
        }),
      );

  /// Sets the address for password recovery.
  Future<UserProfile> changeEmail({required String email, required String password}) async => _user(
        await _json('POST', '/api/v1/account/email', body: {
          'email': email.trim(),
          'password': password,
        }),
      );

  Future<void> deleteAccount({required String? password}) =>
      _json('DELETE', '/api/v1/account', body: {'password': ?password});

  /// Sends one spoken ([recording]) or typed ([text]) answer. An empty [threadId] starts a new
  /// conversation; the returned one continues it.
  Future<({CoachTurn turn, String threadId})> sendCoachTurn({
    VoiceRecording? recording,
    String text = '',
    required String threadId,
    required CoachTopic topic,
    required String repeatTarget,
    required UiLang uiLang,
    required AccentTarget accent,
    required bool optInDataset,
  }) async {
    const path = '/api/v1/coach/live-voice-turn';
    final fields = <String, String>{
      if (threadId.isNotEmpty) 'threadId': threadId,
      'conversationContext': topic.code,
      if (repeatTarget.isNotEmpty) 'repairTarget': repeatTarget,
      'targetAccent': accent.code,
      'uiLang': uiLang.code,
    };

    final Map<String, Object?> json;
    if (recording == null) {
      json = await _json('POST', path, timeout: _aiTimeout, body: {
        ...fields,
        'textInput': text,
        'activeSpeechSec': 0,
      });
    } else {
      // Sent as a file part: a base64 copy of the voice could not be overwritten afterwards
      json = await _send(
        (uri) => http.MultipartRequest('POST', uri)
          ..fields.addAll({
            ...fields,
            'activeSpeechSec': '${(recording.duration.inMilliseconds / 1000).ceil()}',
            'optInDataset': '$optInDataset',
          })
          ..files.add(http.MultipartFile.fromBytes(
            'audio',
            recording.wav,
            filename: 'speech.wav',
            contentType: MediaType('audio', 'wav'),
          )),
        path,
        timeout: _aiTimeout,
      );
    }

    return (
      turn: _coachTurn(json, typedText: recording == null ? text : null),
      threadId: _text(_map(json['thread']), 'id'),
    );
  }

  /// Sends a written message to the freight broker and returns the broker's answer.
  Future<String> sendBrokerMessage({
    required String message,
    required List<ChatLine> history,
    required UiLang uiLang,
    required AccentTarget accent,
  }) async {
    final json = await _json('POST', '/api/v1/chat/turn', timeout: _aiTimeout, body: {
      'scenarioSlug': 'dispatch-rate-negotiation',
      'userUtterance': message,
      'activeSpeechSec': 0, // the server estimates it from the text
      'targetAccent': accent.code,
      'uiLang': uiLang.code,
      'history': [
        for (final line in history) {'role': line.fromLearner ? 'user' : 'ai', 'text': line.text},
      ],
    });
    final reply = _text(_map(_decode(_text(json, 'responseRaw'))), 'reply');
    if (reply.isEmpty) throw const ApiException(ApiError.server);
    return reply;
  }

  Future<Map<String, Object?>> _json(
    String method,
    String path, {
    Map<String, Object?>? body,
    bool signedIn = true,
    Duration timeout = _timeout,
  }) =>
      _send(
        (uri) {
          final request = http.Request(method, uri);
          if (body != null) {
            request
              ..headers['Content-Type'] = 'application/json; charset=utf-8'
              ..body = jsonEncode(body);
          }
          return request;
        },
        path,
        signedIn: signedIn,
        timeout: timeout,
      );

  Future<Map<String, Object?>> _send(
    http.BaseRequest Function(Uri uri) build,
    String path, {
    bool signedIn = true,
    required Duration timeout,
  }) async {
    final base = baseUrl;
    if (base == null) throw const ApiException(ApiError.notConfigured);
    final usedToken = signedIn ? token : null;
    if (signedIn && usedToken == null) throw const ApiException(ApiError.sessionEnded);

    final http.Response response;
    try {
      final request = build(Uri.parse('$base$path'));
      if (usedToken != null) request.headers['Authorization'] = 'Bearer $usedToken';
      response = await _client.send(request).then(http.Response.fromStream).timeout(timeout);
    } on Object {
      throw const ApiException(ApiError.connection); // no network, no answer in time, bad address
    }

    // Decoded by hand: `response.body` would guess the charset from the headers
    final json = _decode(utf8.decode(response.bodyBytes, allowMalformed: true));
    if (json is! Map<String, Object?>) {
      // Something else answered, such as a proxy or the sign-in page of a public Wi-Fi
      throw ApiException(response.statusCode >= 500 ? ApiError.server : ApiError.connection);
    }
    if (response.statusCode >= 200 && response.statusCode < 300) return json;

    final error = _errorFor(response.statusCode, json['error']);
    // An answer to an older token says nothing about the session that replaced it
    if (error == ApiError.sessionEnded && usedToken != null && usedToken == token) {
      onSessionEnded?.call();
    }
    throw ApiException(error);
  }

  static ApiError _errorFor(int status, Object? code) => switch ((status, code)) {
        (_, 'QUOTA_EXCEEDED') => ApiError.dailyLimit,
        (_, 'INVALID_CREDENTIALS') => ApiError.wrongLogin,
        (_, 'INVALID_PASSWORD') => ApiError.wrongPassword,
        (_, 'MAIL_NOT_CONFIGURED') => ApiError.noMail,
        (401, _) => ApiError.sessionEnded,
        (409, _) => ApiError.nameTaken,
        (422, _) => ApiError.noSpeech,
        (429, _) => ApiError.tooManyAttempts,
        (400 || 413, _) => ApiError.invalidInput,
        _ => ApiError.server,
      };

  static Object? _decode(String text) {
    try {
      return jsonDecode(text);
    } on FormatException {
      return null;
    }
  }

  static Map<String, Object?> _map(Object? json) => json is Map<String, Object?> ? json : const {};

  static String _text(Map<String, Object?> json, String key) =>
      switch (json[key]) { final String text => text.trim(), _ => '' };

  static UserProfile _user(Map<String, Object?> json) => UserProfile.fromJson(_map(json['user']));

  static AuthSession _session(Map<String, Object?> json) {
    final token = _text(json, 'token');
    if (token.isEmpty) throw const ApiException(ApiError.server);
    return AuthSession(token: token, user: _user(json));
  }

  static CoachTurn _coachTurn(Map<String, Object?> json, {required String? typedText}) {
    final analysis = _map(json['analysis']);
    String text(String key) => _text(analysis, key);

    final heard = text('heard_transcript');
    final learnerText = typedText ?? (heard.isEmpty ? text('intended_english') : heard);
    final better = text('better_native_variant');
    final mustRepeat = analysis['turn_status'] == 'needs_repair' && text('retry_target').isNotEmpty;
    final clearPercent = switch (analysis['intelligibility_pct']) {
      final num pct when typedText == null => pct.round().clamp(0, 100),
      _ => null,
    };

    return CoachTurn(
      learnerText: learnerText,
      typed: typedText != null,
      clearPercent: clearPercent,
      feedback: text('spoken_feedback_localized'),
      fixes: [
        if (analysis['pinpoint_fixes'] case final List<Object?> fixes when clearPercent != null)
          for (final fix in fixes.map(_map))
            if (_text(fix, 'word').isNotEmpty)
              PinpointFix(
                word: _text(fix, 'word'),
                wrongPart: _text(fix, 'wrong_part'),
                howToFix: _text(fix, 'how_to_fix_uz'),
              ),
      ],
      betterVariant: _sameWords(better, learnerText) ? '' : better,
      betterReason: text('upgrade_reason_uz'),
      partnerReply: mustRepeat ? '' : text('ai_partner_reply'),
      repeatTarget: mustRepeat ? text('retry_target') : '',
      feedbackVoice: _voice(json['uzbekFeedbackAudioBase64'], json['uzbekFeedbackMimeType']),
      englishVoice: _voice(json['englishDemoAudioBase64'], json['englishDemoMimeType']),
    );
  }

  /// Whether two phrases differ in case and punctuation only.
  static bool _sameWords(String a, String b) {
    String words(String s) => s.toLowerCase().replaceAll(RegExp(r'[^\p{L}\p{N}]+', unicode: true), ' ').trim();
    return words(a) == words(b);
  }

  /// The server sends an empty string when it could not make a voice.
  static VoiceClip? _voice(Object? base64, Object? mimeType) {
    if (base64 is! String || base64.isEmpty) return null;
    try {
      return VoiceClip(
        bytes: base64Decode(base64),
        mimeType: mimeType is String && mimeType.isNotEmpty ? mimeType : 'audio/wav',
      );
    } on FormatException {
      return null;
    }
  }
}

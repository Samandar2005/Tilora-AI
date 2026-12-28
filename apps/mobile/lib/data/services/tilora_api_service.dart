import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';

import '../../domain/json_reader.dart';
import '../../domain/models/account.dart';
import '../../domain/models/coach_turn.dart';
import '../../domain/models/mate.dart';
import '../../domain/models/partner.dart';
import '../../domain/models/voice_choice.dart';
import '../../domain/models/phonetic_rule.dart';
import '../../domain/models/review_card.dart';
import '../../domain/models/scene.dart';
import '../../domain/models/sound_try.dart';
import '../../domain/models/today.dart';
import '../../domain/use_cases/clip_upload.dart';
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

  /// The server lacks a piece of a clip that was sent while it was spoken.
  clipIncomplete,
  tooShort,

  /// No service could understand the learner's own language aloud; writing still works.
  writeInstead,

  /// What the learner asked made no sense.
  notUnderstood,
  needsPro,
  gone,
  wrongCode,
  ownGroup,
  groupFull,
  noAttemptsLeft,
  homeworkClosed,

  /// The server has no bot, so nobody can sign in with Telegram.
  telegramOff,

  /// The account has its Telegram already.
  telegramTaken,

  /// Nobody agreed in Telegram in time, or somebody refused.
  doorGone,
}

class ApiException implements Exception {
  const ApiException(this.error);

  final ApiError error;

  @override
  String toString() => 'ApiException(${error.name})';
}

/// One line of a dialogue.
class ChatLine {
  const ChatLine({required this.fromLearner, required this.text});

  final bool fromLearner;
  final String text;

  Map<String, Object?> toJson() => {'role': fromLearner ? 'user' : 'ai', 'text': text};
}

/// A review that is on its way to the server.
class SentReview {
  const SentReview({
    required this.isMistake,
    required this.id,
    required this.grade,
    required this.at,
  });

  static SentReview? fromJson(Map<String, Object?> json) {
    final grade = ReviewGrade.values.where((grade) => grade.name == json['grade']).firstOrNull;
    final at = json.time('at');
    if (grade == null || at == null || json.text('id').isEmpty) return null;
    return SentReview(isMistake: json.flag('isMistake'), id: json.text('id'), grade: grade, at: at);
  }

  final bool isMistake;
  final String id;
  final ReviewGrade grade;

  /// When it was done. The server counts from this moment, and never counts it twice.
  final DateTime at;

  Map<String, Object?> toJson() => {
    'isMistake': isMistake,
    'id': id,
    'grade': grade.name,
    'at': at.toIso8601String(),
  };
}

/// Client of the Tilora API. Every failure is an [ApiException].
class TiloraApiService {
  TiloraApiService({required this.baseUrl, http.Client? client})
    : _client = client ?? http.Client();

  /// `null` when this build has no address it may use; every call then fails without being sent.
  String? baseUrl;

  /// The current session, sent with every request that needs one.
  String? token;

  /// Called when the server no longer accepts [token].
  VoidCallback? onSessionEnded;

  final http.Client _client;

  static const Duration _timeout = Duration(seconds: 20);

  /// Uploading a minute of speech over a slow network and answering it.
  static const Duration _aiTimeout = Duration(seconds: 90);

  // ---------- account

  Future<AuthSession> login(String identifier, String password) async => _session(
    await _json(
      'POST',
      '/api/v1/auth/login',
      signedIn: false,
      body: {'identifier': identifier.trim(), 'password': password},
    ),
  );

  Future<AuthSession> register({
    required String username,
    required String displayName,
    required String password,
    required String email,
    required UiLang uiLang,
    required AccentTarget accent,
  }) async => _session(
    await _json(
      'POST',
      '/api/v1/auth/register',
      signedIn: false,
      body: {
        'username': username.trim(),
        'displayName': displayName.trim(),
        'password': password,
        if (email.trim().isNotEmpty) 'email': email.trim(),
        'uiLang': uiLang.code,
        'targetAccent': accent.code,
      },
    ),
  );

  /// The local API's test account. Debug builds only: a real server does not have this route.
  Future<AuthSession> signInDemo(UiLang uiLang) async {
    if (!kDebugMode) throw const ApiException(ApiError.notConfigured);
    return _session(
      await _json(
        'POST',
        '/api/v1/auth/dev',
        signedIn: false,
        body: {'uiLang': uiLang.code, 'demoUserNumber': 2001},
      ),
    );
  }

  /// Where a build newer than [build] can be had, or `null` when there is none.
  Future<Uri?> findNewerApp(int build) async {
    final json = await _json('GET', '/app.json', signedIn: false);
    final url = Uri.tryParse(json.text('url'));
    return json.count('build') > build && url != null && url.isScheme('https') ? url : null;
  }

  /// Begins a sign-in with Telegram or, for a signed-in account, gives it its Telegram.
  Future<TelegramDoor> openTelegramDoor({required bool forAccount}) async {
    final json = await _json(
      'POST',
      forAccount ? '/api/v1/account/telegram/door' : '/api/v1/auth/telegram/door',
      signedIn: forAccount,
      body: const {},
    );
    return TelegramDoor(
      url: Uri.parse(json.text('url')),
      number: json.count('number'),
      secret: json.text('secret'),
    );
  }

  /// The session behind the door once somebody has agreed in Telegram, and `null` until then.
  Future<AuthSession?> passTelegramDoor(String secret) async {
    final json = await _json(
      'POST',
      '/api/v1/auth/telegram/door/wait',
      signedIn: false,
      body: {'secret': secret},
    );
    return json.text('status') == 'open' ? _session(json) : null;
  }

  Future<void> requestPasswordReset(String email) =>
      _json('POST', '/api/v1/auth/password/forgot', signedIn: false, body: {'email': email.trim()});

  Future<UserProfile> fetchProfile() async => _user(await _json('GET', '/api/v1/account/me'));

  Future<UserProfile> updateProfile({required UiLang uiLang, required AccentTarget accent}) async =>
      _user(
        await _json(
          'PATCH',
          '/api/v1/account/profile',
          body: {'uiLang': uiLang.code, 'targetAccent': accent.code},
        ),
      );

  /// Ends every other session of the account, so the returned token replaces the current one.
  Future<AuthSession> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async => _session(
    await _json(
      'POST',
      '/api/v1/account/password',
      body: {'currentPassword': currentPassword, 'newPassword': newPassword},
    ),
  );

  /// Sets the address for password recovery.
  Future<UserProfile> changeEmail({required String email, required String password}) async => _user(
    await _json(
      'POST',
      '/api/v1/account/email',
      body: {'email': email.trim(), 'password': password},
    ),
  );

  Future<void> deleteAccount({required String? password}) =>
      _json('DELETE', '/api/v1/account', body: {'password': ?password});

  // ---------- conversation

  /// Takes one piece of a clip while it is still being spoken.
  Future<void> sendClipPiece(String id, int index, Uint8List sound) async {
    final response = await _response(
      (uri) => http.Request('POST', uri)
        ..headers.addAll({
          'Content-Type': 'application/octet-stream',
          'X-Clip-Id': id,
          'X-Clip-Piece': '$index',
        })
        ..bodyBytes = sound,
      '/api/v1/clips',
      timeout: _timeout,
    );
    if (response.statusCode != 204) throw ApiException(_errorOf(response));
  }

  /// Runs a request about a recording: with the name of a clip the server has already, and once
  /// more with the sound itself (`null`) when it does not have all of it after all.
  static Future<T> _aboutClip<T>(
    VoiceRecording? recording,
    Future<T> Function(SentClip? clip) ask,
  ) async {
    final clip = await recording?.sent;
    if (clip == null) return ask(null);
    try {
      return await ask(clip);
    } on ApiException catch (e) {
      if (e.error != ApiError.clipIncomplete) rethrow;
      return ask(null);
    }
  }

  static void _addClip(http.MultipartRequest request, VoiceRecording recording, SentClip? clip) {
    if (clip == null) {
      request.files.add(_voice(recording));
    } else {
      request.fields.addAll({'clipId': clip.id, 'clipPieces': '${clip.pieces}'});
    }
  }

  /// Sends one spoken ([recording]) or typed ([text]) answer and tells what happens as soon as it
  /// is known: what was heard, the partner's answer, and later the corrections. An empty [threadId]
  /// starts a new conversation.
  Stream<TalkEvent> sendCoachTurn({
    VoiceRecording? recording,
    String text = '',
    required String threadId,
    String partnerId = '',
    required String topic,
    required String repeatTarget,
    required UiLang uiLang,
    required AccentTarget accent,
    required bool optInDataset,
  }) async* {
    final opened = await _aboutClip(
      recording,
      (clip) => _openLines((uri) {
        final request = http.MultipartRequest('POST', uri)
          ..fields.addAll({
            if (threadId.isNotEmpty) 'threadId': threadId,
            if (threadId.isEmpty && partnerId.isNotEmpty) 'partner': partnerId,
            'conversationContext': topic,
            if (repeatTarget.isNotEmpty) 'repairTarget': repeatTarget,
            'targetAccent': accent.code,
            'uiLang': uiLang.code,
            if (recording == null) 'textInput': text,
            if (recording != null) 'activeSpeechSec': '${_seconds(recording)}',
            if (recording != null) 'optInDataset': '$optInDataset',
          });
        if (recording != null) _addClip(request, recording, clip);
        return request;
      }, '/api/v1/coach/turn'),
    );
    final lines = _readLines(opened);
    await for (final line in lines) {
      switch (line['type']) {
        case 'heard':
          yield LearnerHeard(line.text('text'));
        case 'reply':
          yield _partnerLine(line);
        case 'analysis':
          yield TurnReviewed(
            turnId: line.text('turnId'),
            analysis: line['analysis'] == null ? null : line.object('analysis'),
            practisedRule: line.text('practisedRule'),
          );
      }
    }
  }

  static PartnerReplied _partnerLine(Map<String, Object?> json) => PartnerReplied(
    turnId: json.text('turnId'),
    text: json.text('text'),
    ideas: [for (final idea in json.objects('ideas')) idea.text('english')],
    threadId: json.object('thread').text('id'),
    partnerId: json.object('thread').text('partner'),
  );

  /// The voices to choose from.
  Future<List<VoiceChoice>> fetchVoices(AccentTarget accent) async => [
    for (final voice in (await _json(
      'GET',
      '/api/v1/voices?accent=${accent.code}',
    )).objects('voices'))
      if (voice.texts('speakers').isNotEmpty) VoiceChoice.fromJson(voice),
  ];

  /// Gives [who], the id of a partner or [VoiceChoice.reader], another voice.
  Future<UserProfile> chooseVoice({required String who, required String voice}) async => _user(
    await _json(
      'PATCH',
      '/api/v1/account/profile',
      body: {
        'voices': {who: voice},
      },
    ),
  );

  /// The people to talk to, with the voices they have for this learner.
  Future<List<Partner>> fetchPartners() async => [
    for (final partner in (await _json('GET', '/api/v1/partners')).objects('partners'))
      Partner.fromJson(partner),
  ];

  /// Lets the partner begin a new conversation.
  Future<PartnerReplied> openTalk({
    required String partnerId,
    required String topic,
    required UiLang uiLang,
    required AccentTarget accent,
  }) async => _partnerLine(
    await _json(
      'POST',
      '/api/v1/coach/open',
      body: {
        if (partnerId.isNotEmpty) 'partner': partnerId,
        'conversationContext': topic,
        'uiLang': uiLang.code,
        'targetAccent': accent.code,
      },
      timeout: _aiTimeout,
    ),
  );

  /// How to say something in English, asked aloud or in writing in the learner's own language.
  Future<HowToSay> askHowToSay({
    VoiceRecording? recording,
    String text = '',
    required String threadId,
    required UiLang uiLang,
    required AccentTarget accent,
  }) async {
    final fields = {'threadId': threadId, 'uiLang': uiLang.code, 'targetAccent': accent.code};
    const path = '/api/v1/coach/how-to-say';
    if (recording == null) {
      return HowToSay.fromJson(
        await _json('POST', path, body: {...fields, 'text': text}, timeout: _aiTimeout),
      );
    }
    return HowToSay.fromJson(
      await _aboutClip(
        recording,
        (clip) => _send(
          (uri) {
            final request = http.MultipartRequest('POST', uri)..fields.addAll(fields);
            _addClip(request, recording, clip);
            return request;
          },
          path,
          timeout: _aiTimeout,
        ),
      ),
    );
  }

  /// A try to put the mistake of a turn right, aloud or in writing, or the wish to see the answer.
  Future<({MistakeEnd? end, String hint})> fixMistake({
    VoiceRecording? recording,
    String text = '',
    bool giveUp = false,
    required String threadId,
    required String turnId,
    required UiLang uiLang,
  }) async {
    final fields = {'threadId': threadId, 'turnId': turnId, 'uiLang': uiLang.code};
    const path = '/api/v1/coach/fix';
    final json = recording == null
        ? await _json(
            'POST',
            path,
            body: {...fields, 'text': text, 'giveUp': giveUp},
            timeout: _aiTimeout,
          )
        : await _aboutClip(
            recording,
            (clip) => _send(
              (uri) {
                final request = http.MultipartRequest('POST', uri)..fields.addAll(fields);
                _addClip(request, recording, clip);
                return request;
              },
              path,
              timeout: _aiTimeout,
            ),
          );
    return (end: MistakeEnd.fromCode(json['by']), hint: json.text('hint'));
  }

  /// A line of the partner in easier words.
  Future<SimplerLine> saySimpler({
    required String threadId,
    required String turnId,
    required UiLang uiLang,
    required AccentTarget accent,
  }) async => SimplerLine.fromJson(
    await _json(
      'POST',
      '/api/v1/coach/simpler',
      body: {
        'threadId': threadId,
        'turnId': turnId,
        'uiLang': uiLang.code,
        'targetAccent': accent.code,
      },
      timeout: _aiTimeout,
    ),
  );

  /// The conversation the learner had last, on any device, or `null`.
  Future<SavedTalk?> fetchLastTalk() async {
    final list = await _json('GET', '/api/v1/coach/conversations?kind=live_coach&limit=1');
    final id = list.objects('threads').firstOrNull?.text('id') ?? '';
    if (id.isEmpty) return null;
    final thread = await _json('GET', '/api/v1/coach/conversations/${_part(id)}');
    return SavedTalk.fromJson(thread.object('thread'));
  }

  Future<TalkSummary> summarizeTalk(String threadId) async => TalkSummary.fromJson(
    (await _json(
      'POST',
      '/api/v1/coach/conversations/${_part(threadId)}/summary',
      body: const {},
      timeout: _aiTimeout,
    )).object('summary'),
  );

  /// Why something is wrong, in the learner's language, with examples.
  Future<({String answer, List<({String english, String meaning})> examples})> explain({
    required String said,
    required String better,
  }) async {
    final json = await _json(
      'POST',
      '/api/v1/coach/explain',
      body: {'said': said, 'better': better},
      timeout: _aiTimeout,
    );
    return (
      answer: json.text('answer'),
      examples: [
        for (final example in json.objects('examples'))
          (english: example.text('english'), meaning: example.text('meaning')),
      ],
    );
  }

  /// English read aloud.
  Future<VoiceClip> speak(
    String text, {
    required AccentTarget accent,
    bool slow = false,
    String voice = '',
  }) async {
    const slowly = 0.75;
    final response = await _response(
      _request('POST', {
        'text': text,
        'targetAccent': accent.code,
        if (voice.isNotEmpty) 'speaker': voice,
        if (slow) 'speed': slowly,
        'cacheStatic': true,
      }),
      '/api/v1/tts/speak',
      timeout: _aiTimeout,
    );
    if (response.statusCode != 200) throw ApiException(_errorOf(response));
    return VoiceClip(
      bytes: response.bodyBytes,
      mimeType: response.headers['content-type']?.split(';').first ?? 'audio/wav',
      rate: slow && response.headers['x-tts-speed-applied'] == 'false' ? slowly : 1,
    );
  }

  /// An explanation read in the learner's own language.
  Future<VoiceClip> speakExplanation(
    String text, {
    required UiLang uiLang,
    bool isMan = false,
  }) async {
    final json = await _json(
      'POST',
      '/api/v1/coach/speak-uz',
      timeout: _aiTimeout,
      body: {
        'text': text.length > 480 ? text.substring(0, 480) : text,
        'uiLang': uiLang.code,
        if (isMan) 'voice': 'man',
      },
    );
    try {
      final bytes = base64Decode(json.text('audioBase64'));
      if (bytes.isEmpty) throw const ApiException(ApiError.server);
      final mimeType = json.text('mimeType');
      return VoiceClip(bytes: bytes, mimeType: mimeType.isEmpty ? 'audio/wav' : mimeType);
    } on FormatException {
      throw const ApiException(ApiError.server);
    }
  }

  // ---------- the Uzbek companion

  Future<MateHome> fetchMate(UiLang uiLang) async =>
      MateHome.fromJson(await _json('GET', '/api/v1/mate?uiLang=${uiLang.code}'));

  /// Lets the companion begin. Without a thread the talk is not kept.
  Future<({String threadId, String reply, List<String> ideas})> openMate(
    MateSetting setting, {
    required bool isPrivate,
    required UiLang uiLang,
  }) async {
    final json = await _json(
      'POST',
      '/api/v1/mate/open',
      body: {...setting.toJson(), 'isPrivate': isPrivate, 'uiLang': uiLang.code},
      timeout: _aiTimeout,
    );
    return (threadId: json.text('threadId'), reply: json.text('reply'), ideas: json.texts('ideas'));
  }

  /// One line of the learner, aloud or in writing. The server knows a kept talk by its thread; of a
  /// private one it gets the [history].
  Future<
    ({String threadId, String heard, String reply, List<String> ideas, List<MateFact> learned})
  >
  sendMateTurn(
    MateSetting setting, {
    required String threadId,
    VoiceRecording? recording,
    String text = '',
    required bool isPrivate,
    required List<ChatLine> history,
    required UiLang uiLang,
  }) async {
    const path = '/api/v1/mate/turn';
    final past = [
      if (isPrivate)
        for (final line in history.skip(math.max(0, history.length - 40))) line.toJson(),
    ];
    final common = {...setting.toJson(), 'threadId': threadId, 'uiLang': uiLang.code};
    final json = recording == null
        ? await _json(
            'POST',
            path,
            body: {...common, 'text': text, 'isPrivate': isPrivate, 'history': past},
            timeout: _aiTimeout,
          )
        : await _aboutClip(
            recording,
            (clip) => _send(
              (uri) {
                final request = http.MultipartRequest('POST', uri)
                  ..fields.addAll({
                    for (final MapEntry(:key, :value) in common.entries) key: '$value',
                    if (isPrivate) 'isPrivate': 'true',
                    if (past.isNotEmpty) 'history': jsonEncode(past),
                  });
                _addClip(request, recording, clip);
                return request;
              },
              path,
              timeout: _aiTimeout,
            ),
          );
    if (json.text('reply').isEmpty) throw const ApiException(ApiError.server);
    return (
      threadId: json.text('threadId'),
      heard: json.text('heard'),
      reply: json.text('reply'),
      ideas: json.texts('ideas'),
      learned: [for (final fact in json.objects('learned')) MateFact.fromJson(fact)],
    );
  }

  Future<({MateSetting setting, List<ChatLine> lines})> fetchMateThread(String id) async {
    final thread = (await _json('GET', '/api/v1/mate/threads/${_part(id)}')).object('thread');
    return (
      setting: MateSetting.fromJson(thread),
      lines: [
        for (final line in thread.objects('lines'))
          ChatLine(fromLearner: line.text('role') == 'user', text: line.text('text')),
      ],
    );
  }

  Future<void> deleteMateThread(String id) => _json('DELETE', '/api/v1/mate/threads/${_part(id)}');

  Future<MateRecap> recapMate(String id, {required UiLang uiLang}) async => MateRecap.fromJson(
    (await _json(
      'POST',
      '/api/v1/mate/threads/${_part(id)}/recap',
      body: {'uiLang': uiLang.code},
      timeout: _aiTimeout,
    )).object('recap'),
  );

  /// Forgets one thing about the learner, or with `all` everything. Returns what is left.
  Future<List<MateFact>> forgetMateFact(String id) async => [
    for (final fact in (await _json('DELETE', '/api/v1/mate/facts/${_part(id)}')).objects('facts'))
      MateFact.fromJson(fact),
  ];

  // ---------- scenes

  Future<({List<Scene> catalogue, List<Scene> own})> fetchScenes() async {
    final json = await _json('GET', '/api/v1/scenarios');
    return (
      catalogue: [for (final scene in json.objects('scenarios')) Scene.fromJson(scene)],
      own: [for (final scene in json.objects('own')) Scene.fromJson(scene)],
    );
  }

  /// Sends one answer in a scene. The other person's reply comes back with the goals reached so far.
  Future<({String heard, String reply, List<String> goalsDone})> sendSceneTurn({
    required Scene scene,
    VoiceRecording? recording,
    String text = '',
    required List<ChatLine> history,
    required List<String> goalsDone,
    required UiLang uiLang,
    required AccentTarget accent,
  }) async {
    final earlier = [for (final line in history) line.toJson()];
    final Map<String, Object?> json;
    if (recording == null) {
      json = await _json(
        'POST',
        '/api/v1/chat/turn',
        timeout: _aiTimeout,
        body: {
          'scenarioSlug': scene.slug,
          'userUtterance': text,
          'activeSpeechSec': 0, // the server estimates it from the text
          'targetAccent': accent.code,
          'uiLang': uiLang.code,
          'history': earlier,
          'goalsDone': goalsDone,
        },
      );
    } else {
      json = await _aboutClip(
        recording,
        (clip) => _send(
          (uri) {
            final request = http.MultipartRequest('POST', uri)
              ..fields.addAll({
                'scenarioSlug': scene.slug,
                'activeSpeechSec': '${_seconds(recording)}',
                'targetAccent': accent.code,
                'uiLang': uiLang.code,
                'historyJson': jsonEncode(earlier),
                'goalsDone': goalsDone.join(','),
              });
            _addClip(request, recording, clip);
            return request;
          },
          '/api/v1/chat/voice-turn',
          timeout: _aiTimeout,
        ),
      );
    }
    final raw = json.text('responseRaw');
    final answer = asObject(_decode(raw));
    final reply = answer.text('reply').isEmpty
        ? answer.text('estimated_score')
        : answer.text('reply');
    if (reply.isEmpty) throw const ApiException(ApiError.server);
    return (
      heard: recording == null ? text : json.text('transcript'),
      reply: reply,
      goalsDone: json.texts('goalsDone'),
    );
  }

  /// The saved talk of a scene, so that it goes on where it stopped, here or in the web app.
  Future<({String id, List<ChatLine> lines, List<String> goalsDone})?> fetchSceneTalk(
    Scene scene,
  ) async {
    final list = await _json('GET', '/api/v1/coach/conversations?kind=roleplay&limit=50');
    final id =
        list
            .objects('threads')
            .where((thread) => thread.text('contextPreset') == scene.slug)
            .firstOrNull
            ?.text('id') ??
        '';
    if (id.isEmpty) return null;
    final thread = (await _json(
      'GET',
      '/api/v1/coach/conversations/${_part(id)}',
    )).object('thread');
    return (
      id: id,
      lines: [
        for (final line in thread.objects('historyJson'))
          ChatLine(fromLearner: line['role'] == 'user', text: line.text('text')),
      ],
      goalsDone: thread.objects('turnsJson').lastOrNull?.texts('goalsDone') ?? const [],
    );
  }

  /// Saves the talk of a scene in the shape the web app saves it in. Returns its id.
  Future<String> saveSceneTalk({
    required String? id,
    required Scene scene,
    required String title,
    required List<ChatLine> lines,
    required List<String> goalsDone,
    required AccentTarget accent,
  }) async {
    final json = await _json(
      'POST',
      '/api/v1/coach/conversations',
      body: {
        'id': ?id,
        'kind': 'roleplay',
        'title': title.length > 120 ? title.substring(0, 120) : title,
        'contextPreset': scene.slug,
        'targetAccent': accent.code,
        'historyJson': [for (final line in lines) line.toJson()],
        'turnsJson': [
          for (final (index, line) in lines.indexed)
            {
              'id': 'rp_$index',
              'heardText': line.fromLearner ? line.text : '',
              'intendedEnglish': line.fromLearner ? line.text : '',
              'betterVariant': '',
              'upgradeReasonUz': '',
              'aiReply': line.fromLearner ? '' : line.text,
              'turnStatus': 'continue_chat',
              'retryTarget': '',
              'intelligibilityPct': null,
              'cefr': '',
              if (index == lines.length - 1 && goalsDone.isNotEmpty) 'goalsDone': goalsDone,
            },
        ],
      },
    );
    return json.object('thread').text('id');
  }

  // ---------- words, mistakes and the day

  /// The learner's words: today's, those to review, and the latest ones.
  Future<List<LearnerWord>> fetchWords() async {
    final json = await _json('GET', '/api/v1/vocab/daily', timeout: _aiTimeout);
    final words = {
      for (final word in [...json.objects('allWords'), ...json.objects('dueWords')])
        word.text('id'): LearnerWord.fromJson(word),
    };
    return words.values.toList();
  }

  /// Keeps a word the learner has met somewhere. Its meaning is looked up by the server.
  Future<({LearnerWord word, bool isNew})> addWord(String text, {String meaning = ''}) async {
    final json = await _json(
      'POST',
      '/api/v1/vocab/words',
      timeout: _aiTimeout,
      body: {'text': text.trim(), if (meaning.isNotEmpty) 'meaning': meaning},
    );
    return (word: LearnerWord.fromJson(json.object('word')), isNew: json.flag('added'));
  }

  Future<List<Mistake>> fetchMistakes() async => [
    for (final mistake in (await _json('GET', '/api/v1/mistakes')).objects('mistakes'))
      Mistake.fromJson(mistake),
  ];

  Future<void> sendReview(SentReview review) => _json(
    'POST',
    '/api/v1/${review.isMistake ? 'mistakes' : 'vocab/words'}/${_part(review.id)}/review',
    body: {'grade': review.grade.name, 'at': review.at.toIso8601String()},
  );

  Future<void> deleteMistake(String id) => _json('DELETE', '/api/v1/mistakes/${_part(id)}');

  Future<List<PlanStep>> fetchPlan() async => [
    for (final step in (await _json('GET', '/api/v1/plan/today')).objects('steps'))
      ?PlanStep.fromJson(step),
  ];

  Future<List<Homework>> fetchHomework() async => [
    for (final item in (await _json('GET', '/api/v1/homework')).objects('homework'))
      ?Homework.fromJson(item),
  ];

  /// Answers a teacher's question aloud. Returns this answer and the homework's best score.
  Future<({int score, MarkedAnswer answer, int best, int attempts})> answerHomework(
    String id,
    VoiceRecording recording,
  ) async {
    final json = await _send(
      (uri) => http.MultipartRequest('POST', uri)..files.add(_voice(recording)),
      '/api/v1/homework/${_part(id)}/answer',
      timeout: _aiTimeout,
    );
    final result = json.object('result');
    return (
      score: json.count('score'),
      answer: MarkedAnswer.fromJson(json.object('detail')),
      best: result.count('score'),
      attempts: result.count('attempts'),
    );
  }

  /// How well each of the 12 sounds comes out, 0..100, for those that were measured.
  Future<Map<int, int>> fetchSoundScores() async => {
    for (final stat in (await _json('GET', '/api/v1/phonetics/rules')).objects('stats'))
      if (stat.count('attempts') > 0) stat.count('ruleId'): stat.count('avgScore'),
  };

  /// Words with a sound to practise. Braces mark the letters that carry it: "{th}ink".
  Future<List<String>> fetchSoundWords(int ruleId) async =>
      (await _json('GET', '/api/v1/sounds/$ruleId/course')).object('course').texts('words');

  /// Says some of those words, by their places in the list, and hears how the sound came out.
  Future<SoundTry> sayWords(int ruleId, List<int> places, VoiceRecording recording) async =>
      SoundTry.fromJson(
        await _send(
          (uri) => http.MultipartRequest('POST', uri)
            ..fields.addAll({'step': 'word', 'items': places.join(',')})
            ..files.add(_voice(recording)),
          '/api/v1/sounds/$ruleId/say',
          timeout: _aiTimeout,
        ),
      );

  // ---------- groups of a teacher

  Future<List<StudyGroup>> fetchGroups() async => [
    for (final group in (await _json('GET', '/api/v1/groups')).objects('learning'))
      StudyGroup.fromJson(group),
  ];

  /// Whose group a code belongs to. Nobody joins by looking.
  Future<StudyGroup> findGroup(String code) async => StudyGroup.fromJson(
    (await _json('GET', '/api/v1/groups/by-code/${_part(code.trim())}')).object('group'),
  );

  Future<void> joinGroup(String code) =>
      _json('POST', '/api/v1/groups/join', body: {'code': code.trim()});

  Future<void> leaveGroup(String id) => _json('DELETE', '/api/v1/groups/${_part(id)}/membership');

  // ---------- requests

  static String _part(String text) => Uri.encodeComponent(text);

  static int _seconds(VoiceRecording recording) =>
      (recording.duration.inMilliseconds / 1000).ceil();

  /// Sent as a file part: a base64 copy of the voice could not be overwritten afterwards.
  static http.MultipartFile _voice(VoiceRecording recording) => http.MultipartFile.fromBytes(
    'audio',
    recording.wav,
    filename: 'speech.wav',
    contentType: MediaType('audio', 'wav'),
  );

  static http.BaseRequest Function(Uri) _request(String method, Map<String, Object?>? body) =>
      (uri) {
        final request = http.Request(method, uri);
        if (body != null) {
          request
            ..headers['Content-Type'] = 'application/json; charset=utf-8'
            ..body = jsonEncode(body);
        }
        return request;
      };

  Future<Map<String, Object?>> _json(
    String method,
    String path, {
    Map<String, Object?>? body,
    bool signedIn = true,
    Duration timeout = _timeout,
  }) => _send(_request(method, body), path, signedIn: signedIn, timeout: timeout);

  Future<Map<String, Object?>> _send(
    http.BaseRequest Function(Uri uri) build,
    String path, {
    bool signedIn = true,
    required Duration timeout,
  }) async {
    final response = await _response(build, path, signedIn: signedIn, timeout: timeout);
    final json = _decode(_textOf(response));
    if (response.statusCode >= 200 && response.statusCode < 300 && json is Map<String, Object?>) {
      return json;
    }
    throw ApiException(_errorOf(response));
  }

  Future<http.Response> _response(
    http.BaseRequest Function(Uri uri) build,
    String path, {
    bool signedIn = true,
    required Duration timeout,
  }) async {
    final (:response, usedToken: _) = await _open(
      build,
      path,
      signedIn: signedIn,
      timeout: timeout,
    );
    try {
      return await http.Response.fromStream(response).timeout(timeout);
    } on Object {
      throw const ApiException(ApiError.connection); // it broke off in the middle
    }
  }

  /// Sends a request. An answer that ends the session is reported before it is returned.
  Future<({http.StreamedResponse response, String? usedToken})> _open(
    http.BaseRequest Function(Uri uri) build,
    String path, {
    bool signedIn = true,
    required Duration timeout,
  }) async {
    final base = baseUrl;
    if (base == null) throw const ApiException(ApiError.notConfigured);
    final usedToken = signedIn ? token : null;
    if (signedIn && usedToken == null) throw const ApiException(ApiError.sessionEnded);
    final http.StreamedResponse response;
    try {
      final request = build(Uri.parse('$base$path'));
      if (usedToken != null) request.headers['Authorization'] = 'Bearer $usedToken';
      response = await _client.send(request).timeout(timeout);
    } on Object {
      throw const ApiException(ApiError.connection); // no network, no answer in time, bad address
    }
    if (response.statusCode != 401 || usedToken == null) {
      return (response: response, usedToken: usedToken);
    }
    final whole = await http.Response.fromStream(response);
    // An answer to an older token says nothing about the session that replaced it
    if (_errorOf(whole) == ApiError.sessionEnded && usedToken == token) onSessionEnded?.call();
    throw ApiException(_errorOf(whole));
  }

  /// Opens an answer that comes line by line. A refusal is thrown before the first line.
  Future<http.StreamedResponse> _openLines(
    http.BaseRequest Function(Uri uri) build,
    String path,
  ) async {
    final (:response, usedToken: _) = await _open(build, path, timeout: _aiTimeout);
    if (response.statusCode == 200) return response;
    throw ApiException(_errorOf(await http.Response.fromStream(response)));
  }

  /// Its lines, each a JSON object.
  Stream<Map<String, Object?>> _readLines(http.StreamedResponse response) async* {
    final lines = response.stream
        .timeout(_aiTimeout)
        .transform(const Utf8Decoder(allowMalformed: true))
        .transform(const LineSplitter());
    try {
      await for (final line in lines) {
        if (line.trim().isEmpty) continue;
        final json = _decode(line);
        if (json is! Map<String, Object?>) throw const ApiException(ApiError.connection);
        if (json['type'] == 'error') {
          throw ApiException(_errorFor(json.count('status'), json['error']));
        }
        yield json;
      }
    } on ApiException {
      rethrow;
    } on Object {
      throw const ApiException(ApiError.connection);
    }
  }

  static ApiError _errorOf(http.Response response) {
    final json = _decode(_textOf(response));
    if (json is Map<String, Object?>) return _errorFor(response.statusCode, json['error']);
    // Something else answered, such as a proxy or the sign-in page of a public Wi-Fi
    return response.statusCode >= 500 ? ApiError.server : ApiError.connection;
  }

  static ApiError _errorFor(int status, Object? code) => switch ((status, code)) {
    (_, 'QUOTA_EXCEEDED') => ApiError.dailyLimit,
    (_, 'INVALID_CREDENTIALS') => ApiError.wrongLogin,
    (_, 'INVALID_PASSWORD') => ApiError.wrongPassword,
    (_, 'MAIL_NOT_CONFIGURED') => ApiError.noMail,
    (_, 'CLIP_INCOMPLETE') => ApiError.clipIncomplete,
    (_, 'WRONG_CODE') => ApiError.wrongCode,
    (_, 'OWN_GROUP') => ApiError.ownGroup,
    (_, 'GROUP_FULL') => ApiError.groupFull,
    (_, 'NO_ATTEMPTS_LEFT') => ApiError.noAttemptsLeft,
    (_, 'HOMEWORK_CLOSED') => ApiError.homeworkClosed,
    (_, 'ANSWER_TOO_SHORT' || 'TALK_TOO_SHORT') => ApiError.tooShort,
    (_, 'WRITE_INSTEAD') => ApiError.writeInstead,
    (_, 'NOT_UNDERSTOOD') => ApiError.notUnderstood,
    (_, 'TELEGRAM_OFF') => ApiError.telegramOff,
    (_, 'TELEGRAM_TAKEN') => ApiError.telegramTaken,
    (_, 'DOOR_GONE') => ApiError.doorGone,
    (401, _) => ApiError.sessionEnded,
    (403, _) => ApiError.needsPro,
    (404, _) => ApiError.gone,
    (409, _) => ApiError.nameTaken,
    (422, _) => ApiError.noSpeech,
    (429, _) => ApiError.tooManyAttempts,
    (400 || 413, _) => ApiError.invalidInput,
    _ => ApiError.server,
  };

  /// Decoded by hand: `response.body` would guess the charset from the headers.
  static String _textOf(http.Response response) =>
      utf8.decode(response.bodyBytes, allowMalformed: true);

  static Object? _decode(String text) {
    try {
      return jsonDecode(text);
    } on FormatException {
      return null;
    }
  }

  static UserProfile _user(Map<String, Object?> json) => UserProfile.fromJson(json.object('user'));

  static AuthSession _session(Map<String, Object?> json) {
    final token = json.text('token');
    if (token.isEmpty) throw const ApiException(ApiError.server);
    return AuthSession(token: token, user: _user(json));
  }
}

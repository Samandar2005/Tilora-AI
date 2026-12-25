import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tilora_mobile/data/local_store.dart';
import 'package:tilora_mobile/data/services/tilora_api_service.dart';
import 'package:tilora_mobile/data/services/token_store.dart';
import 'package:tilora_mobile/data/services/voice_player.dart';
import 'package:tilora_mobile/data/services/voice_recorder.dart';
import 'package:tilora_mobile/ui/features/home/view_models/app_view_model.dart';

const String testServer = 'https://api.test';

/// PCM16 at 16 kHz: a 200 Hz tone, or silence when [amplitude] is 0.
Uint8List pcm(int milliseconds, {double amplitude = 0.3}) {
  final samples = 16 * milliseconds;
  final data = ByteData(samples * 2);
  for (var i = 0; i < samples; i += 1) {
    final value = amplitude * math.sin(2 * math.pi * 200 * i / 16000);
    data.setInt16(i * 2, (value * 32767).round(), Endian.little);
  }
  return data.buffer.asUint8List();
}

Uint8List silence(int milliseconds) => pcm(milliseconds, amplitude: 0);

class FakeRecorder implements VoiceRecorder {
  FakeRecorder(this.log);

  final List<String> log;
  bool allowed = true;
  bool broken = false;
  StreamController<Uint8List>? microphone;

  bool get isRecording => microphone != null;

  void hear(Uint8List audio) => microphone!.add(audio);

  @override
  Future<bool> requestPermission() async => allowed;

  @override
  Future<Stream<Uint8List>> start() async {
    if (broken) throw StateError('microphone in use');
    log.add('record');
    return (microphone = StreamController<Uint8List>()).stream;
  }

  @override
  Future<void> stop() async {
    log.add('stop recording');
    final open = microphone;
    microphone = null;
    unawaited(open?.close());
  }

  @override
  Future<void> dispose() async {}
}

class FakePlayer implements VoicePlayer {
  FakePlayer(this.log);

  final List<String> log;
  final List<({String text, String mimeType})> played = [];

  Completer<void>? _playing;

  bool get isPlaying => _playing != null;

  /// The voice reaches its end by itself.
  void finish() {
    final playing = _playing;
    _playing = null;
    playing?.complete();
  }

  @override
  Future<void> play(Uint8List audio, {required String mimeType}) {
    finish();
    log.add('play');
    played.add((text: utf8.decode(audio), mimeType: mimeType));
    return (_playing = Completer<void>()).future;
  }

  @override
  Future<void> stop() async {
    if (isPlaying) log.add('stop playing');
    finish();
  }

  @override
  Future<void> dispose() async {}
}

class SentRequest {
  SentRequest(this._request);

  final http.Request _request;

  String get route => '${_request.method} ${_request.url.path}';
  String? get authorization => _request.headers['authorization'];
  Map<String, Object?> get json => jsonDecode(_request.body) as Map<String, Object?>;

  /// Text fields of a multipart request.
  Map<String, String> get fields => {
        for (final (:headers, :body) in _parts)
          if (!headers.contains('filename=')) _name(headers): utf8.decode(body),
      };

  /// The uploaded file of a multipart request.
  ({String name, String headers, Uint8List bytes}) get file {
    final (:headers, :body) = _parts.singleWhere((part) => part.headers.contains('filename='));
    return (name: _name(headers), headers: headers, bytes: Uint8List.fromList(body));
  }

  static String _name(String headers) => RegExp(' name="([^"]+)"').firstMatch(headers)!.group(1)!;

  Iterable<({String headers, List<int> body})> get _parts sync* {
    final boundary = RegExp('boundary=(.+)').firstMatch(_request.headers['content-type']!)!.group(1)!;
    // latin1 maps every byte to one character, so positions in the text are positions in the bytes
    final text = latin1.decode(_request.bodyBytes);
    for (final part in text.split('--$boundary').skip(1)) {
      final split = part.indexOf('\r\n\r\n');
      if (split < 0) continue;
      yield (
        headers: part.substring(0, split),
        body: latin1.encode(part.substring(split + 4, part.length - 2)),
      );
    }
  }
}

typedef Answer = http.Response Function(SentRequest request);

http.Response jsonAnswer(Object? json, [int status = 200]) => http.Response.bytes(
      utf8.encode(jsonEncode(json)),
      status,
      headers: {'content-type': 'application/json'},
    );

http.Response offline() => throw http.ClientException('no network');

/// A Tilora API in memory. Tests replace the answers they care about.
class FakeServer {
  final List<SentRequest> requests = [];

  late final Map<String, Answer> answers = {
    'GET /api/v1/account/me': (_) => jsonAnswer({'user': user}),
    'PATCH /api/v1/account/profile': (_) => jsonAnswer({'user': user}),
    'POST /api/v1/auth/login': (_) => jsonAnswer(session('login-token')),
    'POST /api/v1/auth/register': (_) => jsonAnswer(session('new-token')),
    'POST /api/v1/coach/live-voice-turn': (_) => jsonAnswer(coachAnswer()),
  };

  Map<String, Object?> user = {
    'id': 'u1',
    'displayName': 'Dilnoza',
    'username': 'dilnoza',
    'uiLang': 'uz_latn',
    'targetAccent': 'US',
    'hasPassword': true,
  };

  Map<String, Object?> session(String token) => {'token': token, 'user': user, 'quota': <String, Object?>{}};

  /// The app's own buffers with the voices it sent: not copies, so tests see them overwritten.
  final List<List<int>> voiceBuffers = [];

  late final http.Client client = MockClient.streaming((request, body) async {
    final parts = await body.toList();
    if (request is http.MultipartRequest) {
      voiceBuffers.addAll(parts.where((part) => part.length > 44 && part[0] == 0x52)); // "RIFF"
    }
    final sent = SentRequest(
      http.Request(request.method, request.url)
        ..headers.addAll(request.headers)
        ..bodyBytes = parts.expand((part) => part).toList(),
    );
    requests.add(sent);
    final answer = answers[sent.route];
    final response = answer == null ? jsonAnswer({'error': 'NOT_FOUND'}, 404) : answer(sent);
    return http.StreamedResponse(
      Stream.value(response.bodyBytes),
      response.statusCode,
      headers: response.headers,
    );
  });

  List<SentRequest> to(String route) => requests.where((r) => r.route == route).toList();

  List<SentRequest> get coachTurns => to('POST /api/v1/coach/live-voice-turn');
}

/// The API's answer to one turn; the "voices" are plain text so tests can tell them apart.
Map<String, Object?> coachAnswer({
  String heard = 'I sink it is good',
  String reply = 'Why do you like it?',
  String repeat = '',
  String threadId = 'thread-1',
  String? feedbackVoice = 'uz voice',
  String? englishVoice = 'en voice',
  num? clear = 81.6,
}) =>
    {
      'analysis': {
        'heard_transcript': heard,
        'intended_english': 'I think it is good',
        'better_native_variant': 'I reckon it’s pretty good',
        'upgrade_reason_uz': 'Kundalik nutqda shunday aytiladi',
        'pinpoint_fixes': [
          {'word': 'think', 'wrong_part': 's', 'how_to_fix_uz': 'Til uchini tishlar orasiga qo‘ying'},
        ],
        'intelligibility_pct': clear,
        'estimated_cefr': 'B1',
        'turn_status': repeat.isEmpty ? 'continue_chat' : 'needs_repair',
        'retry_target': repeat,
        'ai_partner_reply': reply,
        'spoken_feedback_localized': 'Yaxshi, faqat «th» tovushiga e’tibor bering.',
      },
      'uzbekFeedbackAudioBase64': feedbackVoice == null ? '' : base64Encode(utf8.encode(feedbackVoice)),
      'uzbekFeedbackMimeType': 'audio/wav',
      'englishDemoAudioBase64': englishVoice == null ? '' : base64Encode(utf8.encode(englishVoice)),
      'englishDemoMimeType': 'audio/mpeg',
      'thread': {'id': threadId, 'title': 'Kundalik hayot', 'turnsCount': 1},
    };

/// The whole app on top of fakes. [restart] opens it again with what the phone has kept.
class TestApp {
  TestApp._(this.server, this.log, this.recorder, this.player, this.api, this.viewModel);

  final FakeServer server;

  /// What the microphone and the speaker did, in order.
  final List<String> log;
  final FakeRecorder recorder;
  final FakePlayer player;
  final TiloraApiService api;
  final AppViewModel viewModel;

  static Future<TestApp> start({
    String? token,
    Map<String, Object> preferences = const {},
    FakeServer? server,
    String? baseUrl = testServer,
  }) async {
    SharedPreferences.setMockInitialValues(preferences);
    FlutterSecureStorage.setMockInitialValues({TokenStore.key: ?token});
    return _open(server ?? FakeServer(), baseUrl);
  }

  Future<TestApp> restart() async {
    SharedPreferences.resetStatic(); // read from the "phone" again, not from the plugin's cache
    return _open(server, api.baseUrl);
  }

  static Future<TestApp> _open(FakeServer server, String? baseUrl) async {
    final log = <String>[];
    final recorder = FakeRecorder(log);
    final player = FakePlayer(log);
    final api = TiloraApiService(baseUrl: baseUrl, client: server.client);
    final viewModel = AppViewModel(
      store: await LocalStore.open(),
      api: api,
      tokens: const TokenStore(),
      recorder: recorder,
      player: player,
    );
    addTearDown(viewModel.dispose);
    await viewModel.session.restore();
    return TestApp._(server, log, recorder, player, api, viewModel);
  }
}

Future<String?> savedToken() => const TokenStore().read();

/// Lets everything that is not waiting for time or for the test itself run to its end.
Future<void> settle() async {
  for (var i = 0; i < 30; i += 1) {
    await Future<void>.delayed(Duration.zero);
  }
}

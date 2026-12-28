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
import 'package:tilora_mobile/domain/models/review_card.dart';
import 'package:tilora_mobile/domain/use_cases/review_schedule.dart';
import 'package:tilora_mobile/domain/use_cases/tashkent_day.dart';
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

  /// Voices are plain text in these tests, so it shows what was said.
  final List<({String text, String mimeType})> played = [];
  double lastRate = 1;

  Completer<void>? _playing;

  bool get isPlaying => _playing != null;

  /// The voice reaches its end by itself.
  void finish() {
    final playing = _playing;
    _playing = null;
    playing?.complete();
  }

  @override
  Future<void> play(Uint8List audio, {required String mimeType, double rate = 1}) {
    finish();
    lastRate = rate;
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
  Map<String, String> get query => _request.url.queryParameters;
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
    final boundary = RegExp('boundary=(.+)')
        .firstMatch(_request.headers['content-type']!)!
        .group(1)!;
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

typedef Answer = http.BaseResponse Function(SentRequest request);

http.Response jsonAnswer(Object? json, [int status = 200]) => http.Response.bytes(
  utf8.encode(jsonEncode(json)),
  status,
  headers: {'content-type': 'application/json'},
);

http.Response offline() => throw http.ClientException('no network');

/// An answer that comes line by line.
http.Response lines(List<Map<String, Object?>> events) => http.Response.bytes(
  utf8.encode(events.map((event) => '${jsonEncode(event)}\n').join()),
  200,
  headers: {'content-type': 'application/x-ndjson'},
);

/// The same with the test deciding when each line arrives.
http.StreamedResponse slowLines(StreamController<Map<String, Object?>> events) =>
    http.StreamedResponse(events.stream.map((event) => utf8.encode('${jsonEncode(event)}\n')), 200);

/// A Tilora API in memory. Tests replace the answers they care about.
class FakeServer {
  final List<SentRequest> requests = [];

  /// Nothing arrives while this is on.
  bool isOffline = false;

  late final Map<String, Answer> answers = {
    'GET /api/v1/account/me': (_) => jsonAnswer({'user': user}),
    'PATCH /api/v1/account/profile': (request) {
      final voices = {...?user['voices'] as Map?, ...?request.json['voices'] as Map?};
      return jsonAnswer({
        'user': user = {...user, 'voices': voices},
      });
    },
    'GET /api/v1/voices': (_) => jsonAnswer({
      'voices': [
        voice('Jonli', ['woman']),
        voice('Iliq', ['man']),
        voice('Vazmin', ['woman2', 'woman3']),
        voice('Yo‘g‘on', ['man2']),
      ],
    }),
    'POST /api/v1/auth/login': (_) => jsonAnswer(session('login-token')),
    'POST /api/v1/auth/register': (_) => jsonAnswer(session('new-token')),
    'POST /api/v1/auth/telegram/door': (_) => jsonAnswer(telegramDoor),
    'POST /api/v1/account/telegram/door': (_) => jsonAnswer(telegramDoor),
    'POST /api/v1/auth/telegram/door/wait': (_) => jsonAnswer({'status': 'waiting'}),
    'POST /api/v1/coach/turn': (_) => lines(talkEvents()),
    'GET /api/v1/partners': (_) => jsonAnswer({'partners': partners}),
    'POST /api/v1/coach/open': (request) =>
        jsonAnswer(opening(partner: request.json['partner'] as String? ?? 'emma')),
    'POST /api/v1/coach/how-to-say': (_) => jsonAnswer(howToSay),
    'POST /api/v1/coach/simpler': (_) => jsonAnswer(simplerLine),
    'POST /api/v1/coach/fix': (request) => jsonAnswer(fixed(request)),
    'GET /api/v1/coach/conversations': (_) => jsonAnswer({'threads': <Object>[]}),
    'POST /api/v1/coach/conversations': (_) => jsonAnswer({
      'thread': {'id': 'scene-talk'},
    }),
    'POST /api/v1/coach/speak-uz': (request) => jsonAnswer({
      'audioBase64': base64Encode(utf8.encode('uz: ${request.json['text']}')),
      'mimeType': 'audio/wav',
    }),
    'POST /api/v1/tts/speak': (request) => http.Response.bytes(
      utf8.encode(request.json['text']! as String),
      200,
      headers: {'content-type': 'audio/mpeg', 'x-tts-speed-applied': 'false'},
    ),
    'GET /api/v1/mate': (_) => jsonAnswer(mate),
    'POST /api/v1/mate/open': (request) => jsonAnswer({
      'threadId': request.json['isPrivate'] == true ? '' : 'mate-1',
      'reply': 'Assalomu alaykum! Bugun kuningiz qanday o‘tdi?',
      'ideas': ['Yaxshi o‘tdi.', 'Biroz charchadim.'],
    }),
    'POST /api/v1/mate/turn': (_) => jsonAnswer(mateAnswer),
    'GET /api/v1/mate/threads/mate-0': (_) => jsonAnswer({
      'thread': {
        'id': 'mate-0',
        'person': 'temur',
        'mode': 'debate',
        'side': 'against',
        'topic': 'Shahar hayoti qishloq hayotidan yaxshiroq',
        'lines': [
          {'role': 'ai', 'text': 'Men shahar tarafdoriman.'},
          {'role': 'user', 'text': 'Qishloqda havo toza.'},
        ],
      },
    }),
    'DELETE /api/v1/mate/threads/mate-0': (_) => jsonAnswer({'ok': true}),
    'DELETE /api/v1/mate/facts/f1': (_) => jsonAnswer({'facts': <Object>[]}),
    'DELETE /api/v1/mate/facts/all': (_) => jsonAnswer({'facts': <Object>[]}),
    'POST /api/v1/mate/threads/mate-1/recap': (_) => jsonAnswer({'recap': mateRecap}),
    'GET /api/v1/vocab/daily': (_) => jsonAnswer({'allWords': words, 'dueWords': words}),
    'GET /api/v1/mistakes': (_) => jsonAnswer({'mistakes': mistakes}),
    for (final id in ['w1', 'w2'])
      'POST /api/v1/vocab/words/$id/review': (request) => _reviewed(words, id, request),
    'POST /api/v1/mistakes/m1/review': (request) => _reviewed(mistakes, 'm1', request),
    'POST /api/v1/chat/turn': (_) => jsonAnswer(sceneAnswer()),
    'POST /api/v1/chat/voice-turn': (_) => jsonAnswer(sceneAnswer(heard: 'I need a better rate')),
    'GET /api/v1/plan/today': (_) => jsonAnswer({'steps': plan}),
    'GET /api/v1/homework': (_) => jsonAnswer({'homework': homework}),
    'GET /api/v1/phonetics/rules': (_) => jsonAnswer({
      'stats': [
        {'ruleId': 1, 'attempts': 3, 'avgScore': 58.4},
        {'ruleId': 2, 'attempts': 0, 'avgScore': 0},
      ],
    }),
    'GET /api/v1/scenarios': (_) => jsonAnswer({'scenarios': scenes, 'own': <Object>[]}),
    'GET /api/v1/groups': (_) => jsonAnswer({'teaching': <Object>[], 'learning': groups}),
  };

  List<Map<String, Object?>> words = [
    word('w1', 'reliable', 'ishonchli'),
    word('w2', 'commute', 'qatnamoq'),
  ];
  List<Map<String, Object?>> mistakes = [
    {'id': 'm1', 'said': 'I go to', 'correct': 'I went to', 'why': 'O‘tgan zamon'},
  ];
  List<Map<String, Object?>> plan = [
    {'kind': 'level', 'done': false},
    {'kind': 'words', 'count': 2, 'done': false},
    {'kind': 'sound', 'ruleId': 1, 'done': false},
    {'kind': 'talk', 'done': true},
  ];
  List<Map<String, Object?>> partners = [
    partner('emma', 'Emma', 'woman', 'piyola'),
    partner('jack', 'Jack', 'man', 'rocket'),
    partner('grace', 'Grace', 'woman2', 'registan'),
    partner('leo', 'Leo', 'man2', 'truck'),
  ];
  List<Map<String, Object?>> homework = [];
  List<Map<String, Object?>> groups = [];
  List<Map<String, Object?>> scenes = [
    scene('dispatch-rate-negotiation', isFree: true),
    scene('visa-us-f1-student'),
  ];

  Map<String, Object?> user = {
    'id': 'u1',
    'displayName': 'Dilnoza',
    'username': 'dilnoza',
    'uiLang': 'uz_latn',
    'targetAccent': 'US',
    'hasPassword': true,
  };

  Map<String, Object?> session(String token) => {
    'token': token,
    'user': user,
    'quota': <String, Object?>{},
  };

  static http.Response _reviewed(List<Map<String, Object?>> cards, String id, SentRequest request) {
    final card = cards.where((card) => card['id'] == id).firstOrNull;
    if (card == null) return jsonAnswer({'error': 'NOT_FOUND'}, 404);
    final grade = ReviewGrade.values.byName(request.json['grade']! as String);
    final at = DateTime.parse(request.json['at']! as String);
    card.addAll(ReviewSchedule.review(Memory.fromJson(card), grade, at).toJson());
    return jsonAnswer({'word': card});
  }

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
    if (isOffline) throw http.ClientException('no network');
    requests.add(sent);
    final answer = answers[sent.route];
    final response = answer == null ? jsonAnswer({'error': 'NOT_FOUND'}, 404) : answer(sent);
    if (response is http.StreamedResponse) return response;
    response as http.Response;
    return http.StreamedResponse(
      Stream.value(response.bodyBytes),
      response.statusCode,
      headers: response.headers,
    );
  });

  List<SentRequest> to(String route) => requests.where((r) => r.route == route).toList();

  List<SentRequest> get coachTurns => to('POST /api/v1/coach/turn');
}

/// The first page of the Uzbek companion.
const Map<String, Object?> mate = {
  'person': 'zilola',
  'people': [
    {
      'id': 'zilola',
      'name': 'Zilola',
      'about': 'Kitobxon, samimiy, yaxshi tinglaydi',
      'voice': 'woman',
      'thing': 'piyola',
    },
    {
      'id': 'temur',
      'name': 'Temur',
      'about': 'Hazilkash, bahsni yaxshi ko‘radi',
      'voice': 'man',
      'thing': 'registan',
    },
  ],
  'question': 'Yaxshi do‘st qanday bo‘ladi?',
  'opinions': ['Baxt nima: erishishmi yoki qanoatmi?', 'Yaxshi do‘st qanday bo‘ladi?'],
  'debates': [
    'Shahar hayoti qishloq hayotidan yaxshiroq',
    'Oliy ma’lumotsiz ham muvaffaqiyatga erishsa bo‘ladi',
  ],
  'facts': <Object>[],
  'threads': [
    {
      'id': 'mate-0',
      'title': 'Shahar hayoti qishloq hayotidan yaxshiroq',
      'lastLine': 'Qishloqda havo toza.',
      'person': 'temur',
    },
  ],
};

const Map<String, Object?> mateAnswer = {
  'threadId': 'mate-1',
  'heard': 'Men bankda ishlayman, bugun ishim ko‘p bo‘ldi',
  'reply': 'Charchagandirsiz! Eng qiyini nima bo‘ldi?',
  'ideas': ['Mijozlar ko‘p edi.', 'Hisobot yozdim.'],
  'learned': [
    {'id': 'f1', 'text': 'Bankda mijozlar bilan ishlaydi', 'date': '2027-01-02'},
  ],
};

const Map<String, Object?> mateRecap = {
  'summary': 'Shahar va qishloq haqida bahslashdik.',
  'view': 'Siz qishloqni afzal ko‘rasiz.',
  'question': 'Ish joyingiz istalgan yerda bo‘lsa-chi?',
  'debate': {
    'marks': {'argument': 7, 'proof': 5, 'answering': 6, 'manner': 9},
    'total': 65,
    'best': 'Havo haqidagi gapingiz.',
    'weak': 'Raqam keltirmadingiz.',
    'stronger': 'Aniq misol ayting.',
  },
};

/// Somebody to talk to, with a text about as long as the real ones.
Map<String, Object?> partner(String id, String name, String speaker, String thing) => {
  'id': id,
  'name': name,
  'speaker': speaker,
  'thing': thing,
  'about': {
    'uz_latn': 'Yuk mashinasi haydovchisi. Quvnoq va ochiq.',
    'uz_cyrl': 'Юк машинаси ҳайдовчиси. Қувноқ ва очиқ.',
    'ru': 'Дальнобойщик. Весёлый и открытый.',
    'en': 'Long-haul driver. Cheerful and open.',
  },
};

/// The partner's first line of a new talk.
Map<String, Object?> opening({String partner = 'emma', String text = 'Hi! How was your day?'}) => {
  'turnId': 'opening',
  'text': text,
  'ideas': [
    {'english': 'It was good, thank you.'},
  ],
  'thread': {'id': 'thread-1', 'partner': partner, 'title': 'Kundalik hayot', 'turnsCount': 1},
};

/// The first wrong try gets a closer hint; "it's" is right; giving up shows the answer.
Map<String, Object?> fixed(SentRequest request) {
  final text = request.json['text']! as String;
  if (request.json['giveUp'] == true) return {'by': 'shown', 'tries': 0, 'hint': ''};
  return text.contains('it’s')
      ? {'by': 'self', 'tries': 1, 'hint': ''}
      : {'by': null, 'tries': 1, 'hint': 'Qisqa shakl: i… good'};
}

const Map<String, Object?> howToSay = {
  'heard': 'Men ertaga kela olmayman, chunki imtihonim bor',
  'phrases': [
    {'label_localized': 'Oson', 'english': 'I can’t come tomorrow.', 'level': 'A2'},
    {
      'label_localized': 'Tabiiyroq',
      'english': 'I won’t be able to make it tomorrow, I’ve got an exam.',
      'level': 'B1',
    },
  ],
  'note': 'Inglizchada “menda bor” o‘rniga I have deyiladi.',
};
const Map<String, Object?> simplerLine = {
  'text': 'Do you like it? Tell me why.',
  'meaning': 'Bu sizga nega yoqadi?',
  'words': [
    {'english': 'Why', 'meaning': 'nega, nima uchun'},
  ],
};

/// What the server tells about one turn: what was heard, the partner's answer, the corrections.
List<Map<String, Object?>> talkEvents({
  String heard = 'I sink it is good',
  String reply = 'Why do you like it?',
  String repeat = '',
  String threadId = 'thread-1',
  String turnId = 'turn-1',
  num? clear = 81.6,
  bool analysed = true,
  String hint = '',
  String practisedRule = '',
}) => [
  {'type': 'heard', 'text': heard},
  {
    'type': 'reply',
    'turnId': turnId,
    'text': reply,
    'ideas': [
      {'english': 'Because it is fast.'},
    ],
    'thread': {'id': threadId, 'title': 'Kundalik hayot', 'turnsCount': 1},
  },
  {
    'type': 'analysis',
    'turnId': turnId,
    'analysis': analysed
        ? {
            'heard_transcript': heard,
            'intended_english': 'I think it is good',
            'better_native_variant': 'I reckon it’s pretty good',
            'upgrade_reason_uz': 'Kundalik nutqda shunday aytiladi',
            'pinpoint_fixes': [
              {
                'word': 'think',
                'wrong_part': 'th → s',
                'how_to_fix_uz': 'Til uchini tishlar orasiga qo‘ying',
              },
            ],
            'mistakes': [
              {
                'said': 'it is good',
                'correct': 'it’s good',
                'why': 'Qisqartma tabiiyroq',
                'hint': hint,
              },
            ],
            'intelligibility_pct': clear,
            'turn_status': repeat.isEmpty ? 'continue_chat' : 'needs_repair',
            'retry_target': repeat,
            'spoken_feedback_localized': 'Yaxshi, faqat «th» tovushiga e’tibor bering.',
          }
        : null,
    'practisedRule': practisedRule,
  },
];

Map<String, Object?> voice(String about, List<String> speakers) => {
  'speakers': speakers,
  'about': {'uz_latn': about, 'uz_cyrl': about, 'ru': about, 'en': about},
};

/// The other person's answer in a scene. The AI writes it as JSON of its own.
Map<String, Object?> sceneAnswer({
  String? heard,
  String reply = 'Best I can do is 2,100.',
  List<String> goalsDone = const ['g1'],
}) => {
  'transcript': ?heard,
  'responseRaw': jsonEncode({'reply': reply}),
  'goalsDone': goalsDone,
};

/// A homework as the learner's list has it.
Map<String, Object?> homeworkItem(
  String id,
  Map<String, Object?> task, {
  int? score,
  int attempts = 0,
  bool isLate = false,
  Map<String, Object?>? detail,
}) => {
  'id': id,
  'task': task,
  'title': 'Homework $id',
  'note': 'Kamida 5 ta gap',
  'dueDate': '2026-12-28',
  'teacherName': 'Nodira Aliyeva',
  'isLate': isLate,
  'result': score == null ? null : {'score': score, 'attempts': attempts, 'detail': detail},
};

const Map<String, Object?> markedAnswer = {
  'transcript': 'I go to work by bus yesterday',
  'marks': {'content': 8, 'grammar': 6, 'vocabulary': 7},
  'clarityPct': 90,
  'mistakes': [
    {'said': 'I go to', 'correct': 'I went to', 'why': 'O‘tgan zamon kerak.'},
  ],
  'comment': 'Savolga aniq javob berdingiz.',
};

Map<String, Object?> word(
  String id,
  String english,
  String meaning, {
  String? lastUsedAt,
  int intervalDays = 1,
}) => {
  'id': id,
  'word': english,
  'ipa': '/x/',
  'meaningLocalized': meaning,
  'examplesJson': [
    {'english': 'A $english thing.', 'localized': ''},
  ],
  'source': 'daily',
  'assignedDate': tashkentDay(DateTime.now()),
  'status': lastUsedAt == null ? 'new' : 'learning',
  'easeFactor': 2.5,
  'intervalDays': intervalDays,
  'lastUsedAt': lastUsedAt,
};

Map<String, Object?> scene(String slug, {bool isFree = false}) {
  Map<String, String> everywhere(String text) => {
    'uz_latn': text,
    'uz_cyrl': text,
    'ru': text,
    'en': text,
  };
  return {
    'slug': slug,
    'mode': slug.startsWith('visa') ? 'VISA' : 'DISPATCH',
    'cefrTarget': 'B1',
    'isFreeTier': isFree,
    'isOwn': false,
    'titleJson': everywhere('Title of $slug'),
    'descriptionJson': everywhere('About $slug'),
    'speaker': 'man',
    'opening': 'Hi, this is Mike.',
    'goals': [
      {'id': 'g1', 'text': everywhere('Vaznini so‘rang')},
      {'id': 'g2', 'text': everywhere('Narxni kelishing')},
    ],
    'phrases': [
      {'english': 'What does it pay?', 'meaning': everywhere('Qancha to‘laydi?')},
    ],
    'thing': null,
  };
}

/// What is begun in the app and agreed to in Telegram.
const Map<String, Object> telegramDoor = {
  'url': 'https://t.me/tilora_test_bot?start=login_abc',
  'number': 47,
  'secret': 'known to this phone only',
  'expiresInSec': 300,
};

/// The whole app on top of fakes. [restart] opens it again with what the phone has kept.
class TestApp {
  TestApp._(
    this.server,
    this.log,
    this.recorder,
    this.player,
    this.api,
    this.viewModel,
    this.openedLinks,
  );

  final FakeServer server;

  /// What the microphone and the speaker did, in order.
  final List<String> log;
  final FakeRecorder recorder;
  final FakePlayer player;
  final TiloraApiService api;
  final AppViewModel viewModel;

  /// Links that were handed to other apps.
  final List<Uri> openedLinks;

  static Future<TestApp> start({
    int build = 0,
    String? token,
    Map<String, Object> preferences = const {},
    FakeServer? server,
    String? baseUrl = testServer,
  }) async {
    SharedPreferences.setMockInitialValues(preferences);
    FlutterSecureStorage.setMockInitialValues({TokenStore.key: ?token});
    return _open(server ?? FakeServer(), baseUrl, build);
  }

  /// Forgets what was asked so far, so that a test sees only what it causes itself.
  Future<void> arrive() async {
    await settle();
    server.requests.clear();
  }

  Future<TestApp> restart() async {
    SharedPreferences.resetStatic(); // read from the "phone" again, not from the plugin's cache
    return _open(server, api.baseUrl, 0);
  }

  static Future<TestApp> _open(FakeServer server, String? baseUrl, int build) async {
    final log = <String>[];
    final recorder = FakeRecorder(log);
    final player = FakePlayer(log);
    final api = TiloraApiService(baseUrl: baseUrl, client: server.client);
    final openedLinks = <Uri>[];
    final viewModel = AppViewModel(
      store: await LocalStore.open(),
      api: api,
      tokens: const TokenStore(),
      recorder: recorder,
      player: player,
      build: build,
      openLink: (link) async {
        openedLinks.add(link);
        return true;
      },
    );
    addTearDown(viewModel.dispose);
    await viewModel.session.restore();
    return TestApp._(server, log, recorder, player, api, viewModel, openedLinks);
  }
}

Future<String?> savedToken() => const TokenStore().read();

/// Lets everything that is not waiting for time or for the test itself run to its end.
Future<void> settle() async {
  for (var i = 0; i < 30; i += 1) {
    await Future<void>.delayed(Duration.zero);
  }
}

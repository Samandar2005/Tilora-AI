import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/data/services/tilora_api_service.dart';
import 'package:tilora_mobile/domain/models/mate.dart';
import 'package:tilora_mobile/domain/models/phonetic_rule.dart';
import 'package:tilora_mobile/l10n/app_strings.dart';
import 'package:tilora_mobile/ui/features/mate/mate_view_model.dart';

import 'support/fakes.dart';

void main() {
  late TestApp app;
  late MateViewModel mate;

  Future<void> enter() async {
    app = await TestApp.start(token: 'saved');
    await app.arrive();
    mate = app.viewModel.talkInUzbek();
    addTearDown(mate.dispose);
    await mate.load();
  }

  List<String> lines() => [for (final line in mate.lines ?? const <MateLine>[]) line.text];
  Map<String, Object?> voice() => app.server.to('POST /api/v1/coach/speak-uz').last.json;

  test('the companion begins, in their own voice and in Uzbek', () async {
    await enter();
    expect(mate.person?.name, 'Zilola');
    app.viewModel.setUiLang(UiLang.ru);
    mate.setting = mate.setting.change(person: 'temur');
    await mate.begin();
    await settle();
    expect(app.server.to('POST /api/v1/mate/open').single.json, {
      'person': 'temur',
      'mode': 'free',
      'side': 'for',
      'topic': '',
      'isPrivate': false,
      'uiLang': 'ru',
    });
    expect(lines(), ['Assalomu alaykum! Bugun kuningiz qanday o‘tdi?']);
    expect(mate.ideas, hasLength(2));
    // Not the Russian voice that reads explanations in the Russian interface
    expect(voice(), containsPair('voice', 'man'));
    expect(voice(), containsPair('uiLang', 'uz_latn'));
    expect(mate.isPlaying, isTrue);
  });

  test('a question or a debate needs something to talk about', () async {
    await enter();
    mate.setting = mate.setting.change(mode: MateMode.debate, side: MateSide.contra);
    expect(mate.canBegin, isFalse);
    mate.setting = mate.setting.change(topic: '  Uydan ishlash yaxshi ');
    expect(mate.canBegin, isTrue);
    await mate.begin();
    final sent = app.server.to('POST /api/v1/mate/open').single.json;
    expect(sent, containsPair('side', 'against'));
    expect(sent, containsPair('topic', 'Uydan ishlash yaxshi'));
  });

  test('what was learned is shown, and can be forgotten at once', () async {
    await enter();
    await mate.begin();
    await settle();
    await mate.skipVoice();
    await settle();
    app.server.requests.clear();
    expect(await mate.sendText('Men bankda ishlayman'), isTrue);
    final sent = app.server.to('POST /api/v1/mate/turn').single.json;
    expect(sent, containsPair('threadId', 'mate-1'));
    expect(sent, containsPair('history', <Object>[])); // the server has the talk
    expect(app.server.to('POST /api/v1/coach/speak-uz'), isEmpty); // written: it stays quiet
    expect(lines(), hasLength(3));
    expect(mate.lines![1].learned.single.text, 'Bankda mijozlar bilan ishlaydi');
    expect(mate.facts.single.day, '2027-01-02');

    expect(await mate.forget('f1'), isNull);
    expect(mate.facts, isEmpty);
    expect(mate.lines![1].learned, isEmpty);
  });

  test('an answer aloud is answered aloud, and the voice is not kept', () async {
    await enter();
    await mate.begin();
    await mate.skipVoice();
    await mate.toggleMicrophone();
    app.recorder.hear(pcm(1500));
    await settle();
    await mate.toggleMicrophone();
    await settle();
    final fields = app.server.to('POST /api/v1/mate/turn').single.fields;
    expect(fields, containsPair('threadId', 'mate-1'));
    expect(fields, containsPair('mode', 'free'));
    expect(fields, isNot(contains('isPrivate')));
    expect(lines()[1], 'Men bankda ishlayman, bugun ishim ko‘p bo‘ldi');
    expect(mate.isPlaying, isTrue);
    for (final buffer in app.server.voiceBuffers) {
      expect(buffer, everyElement(0));
    }
  });

  test('a private talk stays on the phone and goes along with every line', () async {
    await enter();
    app.server.answers['POST /api/v1/mate/turn'] = (_) =>
        jsonAnswer({...mateAnswer, 'threadId': '', 'learned': <Object>[]});
    mate.isPrivate = true;
    await mate.begin();
    await mate.skipVoice();
    await mate.sendText('Salom');
    await mate.sendText('Yana salom');
    final sent = app.server.to('POST /api/v1/mate/turn').last.json;
    expect(sent, containsPair('isPrivate', true));
    expect(sent['history'], hasLength(3));
    expect(mate.canFinish, isFalse); // nothing is there to look back on
  });

  test('a saved talk goes on as it was', () async {
    await enter();
    expect(await mate.goOn('mate-0'), isNull);
    expect(mate.person?.name, 'Temur');
    expect(mate.setting.mode, MateMode.debate);
    expect(mate.setting.side, MateSide.contra);
    expect(lines(), ['Men shahar tarafdoriman.', 'Qishloqda havo toza.']);
    await mate.sendText('Yana bir gap');
    expect(app.server.to('POST /api/v1/mate/turn').single.json['threadId'], 'mate-0');
    await mate.close();
    expect(mate.lines, isNull);
  });

  test('what cannot be sent is said, and nothing is lost', () async {
    await enter();
    app.server.isOffline = true;
    await mate.begin();
    expect(mate.lines, isNull);
    expect(mate.problem, Tr.errorConnection);
    app.server.isOffline = false;
    await mate.begin();
    app.server.answers['POST /api/v1/mate/turn'] = (_) =>
        jsonAnswer({'error': 'QUOTA_EXCEEDED', 'message': 'x'}, 429);
    expect(await mate.sendText('Salom'), isFalse);
    expect(mate.problem, Tr.errorDailyLimit);
    expect(lines(), hasLength(1));
  });

  test('a line is given in English, and the talk can go on there', () async {
    await enter();
    await mate.begin();
    await mate.sendText('Ertaga kela olmayman');
    expect(await mate.translate(mate.lines![1]), isNull);
    expect(mate.lines![1].english!.phrases, isNotEmpty);

    final coach = app.viewModel.coach;
    await coach.talkAbout('Shahar va qishloq');
    await coach.sendText('Hello');
    await settle();
    expect(app.server.coachTurns.last.fields['conversationContext'], 'Shahar va qishloq');
  });

  test('a look back is read without trusting its shape', () {
    expect(MateRecap.fromJson(mateRecap).debate!.marks.manner, 9);
    expect(MateRecap.fromJson(const {'summary': 's'}).debate, isNull);
    expect(const ApiException(ApiError.server).toString(), contains('server'));
  });
}

import '../json_reader.dart';
import 'scene.dart';

/// Kinds of a talk in Uzbek.
enum MateMode { free, opinion, debate }

/// The learner's side in a debate; the companion takes the other one.
enum MateSide {
  pro('for'),
  contra('against');

  const MateSide(this.code);
  final String code;

  static MateSide fromCode(String code) => code == contra.code ? contra : pro;
}

/// Somebody to talk to in Uzbek.
class MatePerson {
  const MatePerson({
    required this.id,
    required this.name,
    required this.about,
    required this.isMan,
    required this.thing,
  });

  factory MatePerson.fromJson(Map<String, Object?> json) => MatePerson(
    id: json.text('id'),
    name: json.text('name'),
    about: json.text('about'),
    isMan: json.text('voice') == 'man',
    thing: Scene.pictures.contains(json.text('thing')) ? json.text('thing') : 'bubbles',
  );

  final String id;
  final String name;
  final String about;
  final bool isMan;
  final String thing;
}

/// Something the learner has told about themselves.
class MateFact {
  const MateFact({required this.id, required this.text, required this.day});

  factory MateFact.fromJson(Map<String, Object?> json) =>
      MateFact(id: json.text('id'), text: json.text('text'), day: json.text('date'));

  final String id;
  final String text;

  /// "2026-12-28" when it is about a certain day, otherwise empty.
  final String day;
}

/// What a talk is to be.
class MateSetting {
  const MateSetting({
    this.person = '',
    this.mode = MateMode.free,
    this.side = MateSide.pro,
    this.topic = '',
  });

  factory MateSetting.fromJson(Map<String, Object?> json) => MateSetting(
    person: json.text('person'),
    mode: MateMode.values.asNameMap()[json.text('mode')] ?? MateMode.free,
    side: MateSide.fromCode(json.text('side')),
    topic: json.text('topic'),
  );

  final String person;
  final MateMode mode;
  final MateSide side;
  final String topic;

  MateSetting change({String? person, MateMode? mode, MateSide? side, String? topic}) =>
      MateSetting(
        person: person ?? this.person,
        mode: mode ?? this.mode,
        side: side ?? this.side,
        topic: topic ?? this.topic,
      );

  Map<String, Object?> toJson() => {
    'person': person,
    'mode': mode.name,
    'side': side.code,
    'topic': topic.trim(),
  };
}

/// A saved talk in the list.
class MateThread {
  const MateThread({
    required this.id,
    required this.title,
    required this.lastLine,
    required this.person,
  });

  factory MateThread.fromJson(Map<String, Object?> json) => MateThread(
    id: json.text('id'),
    title: json.text('title'),
    lastLine: json.text('lastLine'),
    person: json.text('person'),
  );

  final String id;
  final String title;
  final String lastLine;
  final String person;
}

/// Everything the companion's first page shows.
class MateHome {
  const MateHome({
    required this.person,
    required this.people,
    required this.question,
    required this.opinions,
    required this.debates,
    required this.facts,
    required this.threads,
  });

  factory MateHome.fromJson(Map<String, Object?> json) => MateHome(
    person: json.text('person'),
    people: [for (final person in json.objects('people')) MatePerson.fromJson(person)],
    question: json.text('question'),
    opinions: json.texts('opinions'),
    debates: json.texts('debates'),
    facts: [for (final fact in json.objects('facts')) MateFact.fromJson(fact)],
    threads: [for (final thread in json.objects('threads')) MateThread.fromJson(thread)],
  );

  /// Who they talked to last.
  final String person;
  final List<MatePerson> people;

  /// The question of the day.
  final String question;
  final List<String> opinions;
  final List<String> debates;
  final List<MateFact> facts;
  final List<MateThread> threads;
}

/// How well something was argued, out of 10.
typedef MateMarks = ({int argument, int proof, int answering, int manner});

/// A look back on a talk; after a debate with the judge's view.
class MateRecap {
  const MateRecap({
    required this.summary,
    required this.view,
    required this.question,
    required this.debate,
  });

  factory MateRecap.fromJson(Map<String, Object?> json) {
    final debate = json.object('debate');
    final marks = debate.object('marks');
    return MateRecap(
      summary: json.text('summary'),
      view: json.text('view'),
      question: json.text('question'),
      debate: debate.isEmpty
          ? null
          : (
              marks: (
                argument: marks.count('argument'),
                proof: marks.count('proof'),
                answering: marks.count('answering'),
                manner: marks.count('manner'),
              ),
              total: debate.count('total'),
              best: debate.text('best'),
              weak: debate.text('weak'),
              stronger: debate.text('stronger'),
            ),
    );
  }

  final String summary;
  final String view;
  final String question;
  final ({MateMarks marks, int total, String best, String weak, String stronger})? debate;
}

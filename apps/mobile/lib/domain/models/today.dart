import '../json_reader.dart';
import 'coach_turn.dart';

/// A step of the day's plan, made by the server for this learner.
enum PlanKind {
  level(isHere: false),
  mistakes,
  words,
  sound,
  talk,
  exam(isHere: false);

  const PlanKind({this.isHere = true});

  /// Whether it can be done in this app; the exams are taken in the web app.
  final bool isHere;
}

class PlanStep {
  const PlanStep({
    required this.kind,
    this.count = 0,
    this.ruleId,
    this.isIelts = false,
    this.done = false,
  });

  static PlanStep? fromJson(Map<String, Object?> json) {
    final kind = PlanKind.values.where((kind) => kind.name == json['kind']).firstOrNull;
    if (kind == null) return null; // a kind of step this version does not know yet
    return PlanStep(
      kind: kind,
      count: json.count('count'),
      ruleId: json.number('ruleId')?.round(),
      isIelts: json.text('exam') == 'IELTS',
      done: json.flag('done'),
    );
  }

  final PlanKind kind;
  final int count;
  final int? ruleId;
  final bool isIelts;
  final bool done;
}

enum HomeworkKind { speak, scene, sound, words, exam }

/// What a teacher has given to the learner's group.
class Homework {
  const Homework({
    required this.id,
    required this.kind,
    required this.title,
    required this.note,
    required this.dueDate,
    required this.teacherName,
    required this.isLate,
    this.slug = '',
    this.ruleId,
    this.words = const [],
    this.isIelts = false,
    this.score,
    this.attempts = 0,
    this.answer,
  });

  static Homework? fromJson(Map<String, Object?> json) {
    final task = json.object('task');
    final kind = HomeworkKind.values.where((kind) => kind.name == task['kind']).firstOrNull;
    if (kind == null || json.text('id').isEmpty) return null;
    final result = json.object('result');
    return Homework(
      id: json.text('id'),
      kind: kind,
      title: json.text('title'),
      note: json.text('note'),
      dueDate: json.text('dueDate'),
      teacherName: json.text('teacherName'),
      isLate: json.flag('isLate'),
      slug: task.text('slug'),
      ruleId: task.number('ruleId')?.round(),
      words: [for (final word in task.objects('words')) word.text('word')],
      isIelts: task.text('exam') == 'IELTS',
      score: result.number('score')?.round(),
      attempts: result.count('attempts'),
      answer: result['detail'] == null ? null : MarkedAnswer.fromJson(result.object('detail')),
    );
  }

  /// Nothing below this is finished, as long as there is time to do better.
  static const int _goodEnough = 60;

  final String id;
  final HomeworkKind kind;
  final String title;

  /// The teacher's own words to the group, or empty.
  final String note;

  /// The last day, "2026-12-28".
  final String dueDate;
  final String teacherName;
  final bool isLate;

  /// The scene to play, for [HomeworkKind.scene].
  final String slug;
  final int? ruleId;
  final List<String> words;
  final bool isIelts;

  /// The best result so far, 0..100, or `null` when it was not done.
  final int? score;
  final int attempts;

  /// The best spoken answer, for [HomeworkKind.speak].
  final MarkedAnswer? answer;

  bool get isOpen => !isLate && (score ?? 0) < _goodEnough;
}

/// A spoken answer as the teacher sees it. The marks are out of ten.
class MarkedAnswer {
  const MarkedAnswer({
    required this.transcript,
    required this.content,
    required this.grammar,
    required this.vocabulary,
    required this.clearPercent,
    required this.mistakes,
    required this.comment,
  });

  factory MarkedAnswer.fromJson(Map<String, Object?> json) {
    final marks = json.object('marks');
    return MarkedAnswer(
      transcript: json.text('transcript'),
      content: marks.count('content'),
      grammar: marks.count('grammar'),
      vocabulary: marks.count('vocabulary'),
      clearPercent: json.number('clarityPct')?.round(),
      mistakes: [for (final mistake in json.objects('mistakes')) Correction.fromJson(mistake)],
      comment: json.text('comment'),
    );
  }

  final String transcript;
  final int content;
  final int grammar;
  final int vocabulary;

  /// `null` when nobody could listen to the voice.
  final int? clearPercent;
  final List<Correction> mistakes;
  final String comment;
}

import '../json_reader.dart';

/// How easy it was to remember a card.
enum ReviewGrade { hard, good, easy }

enum MemoryStatus {
  fresh('new'),
  learning('learning'),
  mastered('mastered');

  const MemoryStatus(this.code);
  final String code;

  static MemoryStatus fromCode(Object? code) =>
      values.where((status) => status.code == code).firstOrNull ?? fresh;
}

/// How well a card is remembered, as the server keeps it.
class Memory {
  const Memory({
    this.easeFactor = 2.5,
    this.intervalDays = 1,
    this.lastUsedAt,
    this.status = MemoryStatus.fresh,
  });

  factory Memory.fromJson(Map<String, Object?> json) {
    final ease = json.number('easeFactor')?.toDouble() ?? 2.5;
    return Memory(
      easeFactor: ease.isFinite ? ease.clamp(1.3, 3.0) : 2.5,
      intervalDays: json.count('intervalDays').clamp(1, 365),
      lastUsedAt: json.time('lastUsedAt'),
      status: MemoryStatus.fromCode(json['status']),
    );
  }

  final double easeFactor;
  final int intervalDays;

  /// The last review, or `null` before the first one.
  final DateTime? lastUsedAt;
  final MemoryStatus status;

  Map<String, Object?> toJson() => {
    'easeFactor': easeFactor,
    'intervalDays': intervalDays,
    'lastUsedAt': lastUsedAt?.toIso8601String(),
    'status': status.code,
  };
}

/// Something that is learned by reviewing it: a word, or a mistake.
sealed class ReviewCard {
  const ReviewCard({required this.id, required this.memory});

  final String id;
  final Memory memory;

  ReviewCard remembered(Memory memory);
}

class LearnerWord extends ReviewCard {
  const LearnerWord({
    required super.id,
    required this.word,
    required this.ipa,
    required this.meaning,
    this.examples = const [],
    this.ownSentence = '',
    this.isOwn = false,
    this.assignedDate = '',
    super.memory = const Memory(),
  });

  factory LearnerWord.fromJson(Map<String, Object?> json) => LearnerWord(
    id: json.text('id'),
    word: json.text('word'),
    ipa: json.text('ipa'),
    meaning: json.text('meaningLocalized'),
    examples: [
      for (final example in json.objects('examplesJson'))
        (english: example.text('english'), meaning: example.text('localized')),
    ],
    ownSentence: json.text('ownSentence'),
    isOwn: json.text('source') == 'own',
    assignedDate: json.text('assignedDate'),
    memory: Memory.fromJson(json),
  );

  final String word;
  final String ipa;
  final String meaning;
  final List<({String english, String meaning})> examples;

  /// A sentence the learner made with the word, or empty.
  final String ownSentence;

  /// Chosen by the learner or a teacher, not one of the ten words of a day.
  final bool isOwn;

  /// The day it came, "2026-12-25".
  final String assignedDate;

  /// What the answer side shows under the meaning.
  String get sentence =>
      ownSentence.isNotEmpty ? ownSentence : (examples.firstOrNull?.english ?? '');

  @override
  LearnerWord remembered(Memory memory) => LearnerWord(
    id: id,
    word: word,
    ipa: ipa,
    meaning: meaning,
    examples: examples,
    ownSentence: ownSentence,
    isOwn: isOwn,
    assignedDate: assignedDate,
    memory: memory,
  );

  Map<String, Object?> toJson() => {
    'id': id,
    'word': word,
    'ipa': ipa,
    'meaningLocalized': meaning,
    'examplesJson': [
      for (final (:english, :meaning) in examples) {'english': english, 'localized': meaning},
    ],
    'ownSentence': ownSentence,
    'source': isOwn ? 'own' : 'daily',
    'assignedDate': assignedDate,
    ...memory.toJson(),
  };
}

/// Something the learner said wrong, and how to say it.
class Mistake extends ReviewCard {
  const Mistake({
    required super.id,
    required this.said,
    required this.correct,
    required this.why,
    super.memory = const Memory(),
  });

  factory Mistake.fromJson(Map<String, Object?> json) => Mistake(
    id: json.text('id'),
    said: json.text('said'),
    correct: json.text('correct'),
    why: json.text('why'),
    memory: Memory.fromJson(json),
  );

  final String said;
  final String correct;
  final String why;

  @override
  Mistake remembered(Memory memory) =>
      Mistake(id: id, said: said, correct: correct, why: why, memory: memory);

  Map<String, Object?> toJson() => {
    'id': id,
    'said': said,
    'correct': correct,
    'why': why,
    ...memory.toJson(),
  };
}

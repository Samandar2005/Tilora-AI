import '../json_reader.dart';

/// How a sound came out in the words the learner has just said.
class SoundTry {
  const SoundTry({required this.words, required this.score, required this.isPassed});

  factory SoundTry.fromJson(Map<String, Object?> json) => SoundTry(
    words: [
      for (final word in json.objects('words'))
        (word: word.text('word'), score: word.number('score')?.round(), heard: word.text('heard')),
    ],
    score: json.number('score')?.round(),
    isPassed: json.flag('isPassed'),
  );

  /// [score] is `null` for a word the sound is not in; [heard] is the sound that came out instead.
  final List<({String word, int? score, String heard})> words;

  /// 0..100 over all words, or `null` when the sound was not heard at all.
  final int? score;
  final bool isPassed;

  /// The word that needs another try, when the others are fine.
  String? get weakest {
    final rated = [
      for (final word in words)
        if (word.score != null) word,
    ]..sort((a, b) => a.score!.compareTo(b.score!));
    return rated.isEmpty || rated.first.score! >= 80 ? null : rated.first.word;
  }
}

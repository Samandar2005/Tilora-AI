/// Shorter beginnings such as "Oh!" are read together with what follows.
const int _shortest = 14;

/// The API reads at most 500 characters at once.
const int _longest = 480;

/// A sentence ends before a capital letter, but not after "Mr." or in "8 a.m. Monday".
final RegExp _end = RegExp(
  r'(?<!\b(?:[Mm]rs?|[Mm]s|[Dd]r|[Ss]t|[Vv]s|[Nn]o|[Ee]tc|[A-Za-z]))[.!?]+["”’)]*\s+(?=["“‘(]?[A-ZА-ЯЁЎҚҒҲ0-9])',
);

/// Splits a line to be read aloud into its first sentence and the rest, as the web app does. The
/// first one is short, so its voice is ready soon, and the rest is made while it is being heard.
List<String> speechParts(String line) {
  final text = line.trim();
  final sentences = <String>[];
  var from = 0;
  for (final match in _end.allMatches(text)) {
    if (match.end - from < _shortest) continue;
    sentences.add(text.substring(from, match.end).trim());
    from = match.end;
  }
  sentences.add(text.substring(from).trim());

  final parts = <String>[];
  for (final sentence in sentences) {
    if (sentence.isEmpty) continue;
    if (parts.length > 1 && parts.last.length + sentence.length < _longest) {
      parts.last = '${parts.last} $sentence';
    } else {
      parts.add(sentence.length > _longest ? sentence.substring(0, _longest) : sentence);
    }
  }
  return parts;
}

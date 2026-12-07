enum DrillType {
  dtmPicture,
  ieltsCueCard,
  shadowing,
}

class OfflineDrill {
  const OfflineDrill({
    required this.id,
    required this.type,
    required this.title,
    required this.promptText,
    required this.bulletPoints,
    required this.prepSeconds,
    required this.speakSeconds,
    required this.targetRuleIds,
  });

  final String id;
  final DrillType type;
  final String title;
  final String promptText;
  final List<String> bulletPoints;
  final int prepSeconds;
  final int speakSeconds;
  final List<int> targetRuleIds;
}

import '../json_reader.dart';
import 'phonetic_rule.dart';
import 'voice_choice.dart';

/// Where the learner stands on the way from A1 to C2.
class Level {
  const Level({required this.name, required this.score, this.next = '', this.pointsToNext = 0});

  factory Level.fromJson(Map<String, Object?> user) {
    final progress = user.object('progress');
    return Level(
      name: user.text('cefrLevel').isEmpty ? 'A2' : user.text('cefrLevel'),
      score: (user.number('cefrScore') ?? 0).toDouble().clamp(0, 100),
      next: progress.text('nextLevel'),
      pointsToNext: (progress.number('pointsToNextLevel') ?? 0).ceil(),
    );
  }

  final String name;

  /// 0..100 over all six levels.
  final double score;

  /// The level after this one, or empty at the top.
  final String next;
  final int pointsToNext;
}

class UserProfile {
  const UserProfile({
    required this.id,
    required this.displayName,
    required this.username,
    required this.email,
    required this.uiLang,
    required this.targetAccent,
    required this.hasPassword,
    required this.isPro,
    required this.level,
    required this.streak,
    required this.practisedToday,
    required this.turns,
    required this.clearPercent,
    this.partnerId = '',
    this.voices = const {},
    this.hasTelegram = false,
  });

  factory UserProfile.fromJson(Map<String, Object?> json) => UserProfile(
    id: json.text('id'),
    displayName: json.text('displayName'),
    username: json.text('username'),
    email: json.text('email'),
    uiLang: UiLang.fromCode(json['uiLang']),
    targetAccent: AccentTarget.fromCode(json['targetAccent']),
    hasPassword: json['hasPassword'] != false,
    isPro: json.flag('isPro'),
    level: Level.fromJson(json),
    streak: json.count('currentStreak'),
    practisedToday: json.flag('practicedToday'),
    turns: json.count('sessionsCount'),
    clearPercent: switch (json.number('avgIntelligibility')) {
      final num pct when pct > 0 => pct.round(),
      _ => null,
    },
    partnerId: json.text('partner'),
    voices: {
      for (final MapEntry(key: who, value: voice) in json.object('voices').entries)
        if (voice is String) who: voice,
    },
    hasTelegram: json.flag('hasTelegram'),
  );

  final String id;
  final String displayName;
  final String username;

  /// Where a password reset letter goes, or empty.
  final String email;
  final UiLang? uiLang;
  final AccentTarget? targetAccent;

  /// Whether the account can be asked for a password, e.g. before it is deleted.
  final bool hasPassword;
  final bool isPro;
  final Level level;

  /// Days of practice in a row.
  final int streak;
  final bool practisedToday;

  /// How often the learner has spoken or written.
  final int turns;

  /// How clear the voice was on average, or `null` when it was never rated.
  final int? clearPercent;

  /// Who they talked to last, or empty.
  final String partnerId;

  /// The voices the learner has chosen, by the id of a partner or [VoiceChoice.reader].
  final Map<String, String> voices;

  /// Whether the Telegram bot knows this account too.
  final bool hasTelegram;
}

/// Something begun here and agreed to in the Telegram bot, by picking [number] there.
class TelegramDoor {
  const TelegramDoor({required this.url, required this.number, required this.secret});

  final Uri url;
  final int number;

  /// Known only to this phone: the link alone opens nothing.
  final String secret;
}

class AuthSession {
  const AuthSession({required this.token, required this.user});

  final String token;
  final UserProfile user;
}

/// A teacher's group the learner has joined, or is about to join.
class StudyGroup {
  const StudyGroup({required this.id, required this.name, required this.teacherName});

  factory StudyGroup.fromJson(Map<String, Object?> json) => StudyGroup(
    id: json.text('id'),
    name: json.text('name'),
    teacherName: json.text('teacherName'),
  );

  final String id;
  final String name;
  final String teacherName;
}

import 'phonetic_rule.dart';

class UserProfile {
  const UserProfile({
    required this.displayName,
    required this.username,
    required this.email,
    required this.uiLang,
    required this.targetAccent,
    required this.hasPassword,
  });

  factory UserProfile.fromJson(Map<String, Object?> json) => UserProfile(
        displayName: json['displayName'] as String? ?? '',
        username: json['username'] as String? ?? '',
        email: json['email'] as String? ?? '',
        uiLang: UiLang.fromCode(json['uiLang']),
        targetAccent: AccentTarget.fromCode(json['targetAccent']),
        hasPassword: json['hasPassword'] != false,
      );

  final String displayName;
  final String username;

  /// Where a password reset letter goes, or empty.
  final String email;
  final UiLang? uiLang;
  final AccentTarget? targetAccent;

  /// Whether the account can be asked for a password, e.g. before it is deleted.
  final bool hasPassword;
}

class AuthSession {
  const AuthSession({required this.token, required this.user});

  final String token;
  final UserProfile user;
}

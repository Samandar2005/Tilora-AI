import 'package:flutter/material.dart';

class TiloraTheme {
  static const Color deepIndigo = Color(0xFF1B365D);
  static const Color emeraldTeal = Color(0xFF0D7377);
  static const Color pureWhite = Color(0xFFFFFFFF);
  static const Color iceBg = Color(0xFFF2F6FA);
  static const Color mutedText = Color(0xFF5A6B82);
  static const Color danger = Color(0xFFC5221F);

  static ThemeData build() {
    final scheme = ColorScheme.fromSeed(
      seedColor: deepIndigo,
      primary: deepIndigo,
      secondary: emeraldTeal,
      surface: pureWhite,
    );

    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: iceBg,
      appBarTheme: const AppBarTheme(
        backgroundColor: pureWhite,
        foregroundColor: deepIndigo,
        elevation: 0,
        centerTitle: false,
      ),
      cardTheme: CardThemeData(
        color: pureWhite,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: const BorderSide(color: Color(0xFFDCE4EE)),
        ),
      ),
    );
  }
}

import 'package:flutter/cupertino.dart' show CupertinoPageTransitionsBuilder;
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// The colours of the "Abr" design, the same as in the web app.
///
/// Lapis is the only colour for actions. Green, amber and red say how clear or how good an answer
/// was and nothing else.
@immutable
class Abr extends ThemeExtension<Abr> {
  const Abr._({
    required this.bg,
    required this.surface,
    required this.sunk,
    required this.line,
    required this.ink,
    required this.muted,
    required this.brand,
    required this.brandText,
    required this.brandSoft,
    required this.strong,
    required this.mid,
    required this.weak,
    required this.strongSoft,
    required this.midSoft,
    required this.weakSoft,
    required this.window,
    required this.lift,
  });

  final Color bg;
  final Color surface;
  final Color sunk;
  final Color line;
  final Color ink;
  final Color muted;
  final Color brand;
  final Color brandText;
  final Color brandSoft;
  final Color strong;
  final Color mid;
  final Color weak;
  final Color strongSoft;
  final Color midSoft;
  final Color weakSoft;

  /// Night lapis: 3D things stand in it.
  final Gradient window;
  final List<BoxShadow> lift;

  static const Alignment _light = Alignment(0.24, -0.88);
  static const List<double> _stops = [0, 0.46, 1];

  static const Abr light = Abr._(
    bg: Color(0xFFF3F4FA),
    surface: Color(0xFFFFFFFF),
    sunk: Color(0xFFE8EBF6),
    line: Color(0xFFD9DDEE),
    ink: Color(0xFF101437),
    muted: Color(0xFF575D80),
    brand: Color(0xFF1E32B4),
    brandText: Color(0xFF1E32B4),
    brandSoft: Color(0xFFE3E7FB),
    strong: Color(0xFF15734F),
    mid: Color(0xFF93570A),
    weak: Color(0xFFBB1C40),
    strongSoft: Color(0xFFDEF3EA),
    midSoft: Color(0xFFFDEED2),
    weakSoft: Color(0xFFFCE3E8),
    window: RadialGradient(
      center: _light,
      radius: 1.15,
      colors: [Color(0xFF4560F2), Color(0xFF2438C2), Color(0xFF131F7C)],
      stops: _stops,
    ),
    lift: [
      BoxShadow(color: Color(0x0D101437), blurRadius: 2, offset: Offset(0, 1)),
      BoxShadow(color: Color(0x38101437), blurRadius: 30, spreadRadius: -16, offset: Offset(0, 14)),
    ],
  );

  static const Abr dark = Abr._(
    bg: Color(0xFF0B0E22),
    surface: Color(0xFF141833),
    sunk: Color(0xFF1D2244),
    line: Color(0xFF2B315B),
    ink: Color(0xFFECEEFB),
    muted: Color(0xFFA5ABD0),
    brand: Color(0xFF4A5EEA),
    brandText: Color(0xFFAAB6FF),
    brandSoft: Color(0xFF222A5C),
    strong: Color(0xFF62D5A6),
    mid: Color(0xFFF2B750),
    weak: Color(0xFFFF8AA1),
    strongSoft: Color(0xFF14382F),
    midSoft: Color(0xFF3B2D12),
    weakSoft: Color(0xFF43192A),
    window: RadialGradient(
      center: _light,
      radius: 1.15,
      colors: [Color(0xFF3348CC), Color(0xFF1B2A94), Color(0xFF0E1657)],
      stops: _stops,
    ),
    lift: [
      BoxShadow(color: Color(0xCC000000), blurRadius: 30, spreadRadius: -18, offset: Offset(0, 16)),
    ],
  );

  static Abr of(BuildContext context) => Theme.of(context).extension<Abr>()!;

  /// Ground and ink of a mark out of 100.
  ({Color ground, Color ink}) toneOf(int score) => switch (score) {
    >= 70 => (ground: strongSoft, ink: strong),
    >= 45 => (ground: midSoft, ink: mid),
    _ => (ground: weakSoft, ink: weak),
  };

  @override
  Abr copyWith() => this;

  @override
  Abr lerp(Abr? other, double t) => t < 0.5 || other == null ? this : other;
}

/// The interface is set in Onest; English to be read or spoken always in Gentium.
abstract final class AbrText {
  static const String interface = 'Onest';
  static const String reading = 'Gentium Book Plus';

  static const TextStyle page = TextStyle(
    fontSize: 30,
    height: 1.15,
    fontWeight: FontWeight.w700,
    letterSpacing: -0.9,
  );
  static const TextStyle title = TextStyle(
    fontSize: 18,
    height: 1.3,
    fontWeight: FontWeight.w700,
    letterSpacing: -0.18,
  );
  static const TextStyle strong = TextStyle(fontWeight: FontWeight.w600, height: 1.35);
  static const TextStyle small = TextStyle(fontSize: 14, height: 1.4);

  /// Numbers that change must not make the text around them jump.
  static const List<FontFeature> tabular = [FontFeature.tabularFigures()];

  static TextStyle english(double size, {bool bold = false}) => TextStyle(
    fontFamily: reading,
    fontSize: size,
    height: 1.4,
    fontWeight: bold ? FontWeight.w700 : FontWeight.w400,
  );

  /// Sounds are written in the phone's own font: it has all their letters, so they match.
  static final TextStyle sounds = TextStyle(
    fontFamily: Typography.material2021(platform: defaultTargetPlatform)
        .black
        .bodyMedium
        ?.fontFamily,
  );
}

/// The clock, the battery and the buttons of the phone, on a part of a page that is light or dark. The
/// page goes on behind them.
SystemUiOverlayStyle systemBarsOn(Brightness page) {
  final icons = page == Brightness.dark ? Brightness.light : Brightness.dark;
  return SystemUiOverlayStyle(
    statusBarColor: Colors.transparent,
    statusBarBrightness: page, // iOS
    statusBarIconBrightness: icons,
    systemNavigationBarColor: Colors.transparent,
    systemNavigationBarIconBrightness: icons,
    systemNavigationBarContrastEnforced: false,
  );
}

ThemeData abrTheme(Brightness brightness) {
  final abr = brightness == Brightness.dark ? Abr.dark : Abr.light;
  final scheme = ColorScheme.fromSeed(seedColor: abr.brand, brightness: brightness).copyWith(
    primary: abr.brand,
    onPrimary: Colors.white,
    secondaryContainer: abr.sunk, // the quieter buttons
    onSecondaryContainer: abr.ink,
    surface: abr.surface,
    onSurface: abr.ink,
    onSurfaceVariant: abr.muted,
    surfaceContainerHigh: abr.bg, // dialogs
    outline: abr.line,
    outlineVariant: abr.line,
    error: abr.weak,
    onError: abr.surface,
  );
  const buttonShape = RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(10)));
  const buttonText = TextStyle(
    fontFamily: AbrText.interface,
    fontSize: 16,
    fontWeight: FontWeight.w600,
    height: 1.25,
    letterSpacing: 0,
  );
  OutlineInputBorder border(Color color) => OutlineInputBorder(
    borderRadius: const BorderRadius.all(Radius.circular(10)),
    borderSide: BorderSide(color: color, width: 1.5),
  );

  final base = ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    fontFamily: AbrText.interface,
    scaffoldBackgroundColor: abr.bg,
    extensions: [abr],
  );
  final texts = base.textTheme.apply(bodyColor: abr.ink, displayColor: abr.ink);
  final body = texts.bodyLarge?.copyWith(fontSize: 16, height: 1.45, letterSpacing: 0);
  return base.copyWith(
    textTheme: texts.copyWith(bodyMedium: body, bodyLarge: body),
    // A plain circle under the finger: the sparkle of Android is one more program for the graphics chip,
    // made ready while the first button is being pressed
    splashFactory: InkRipple.splashFactory,
    // A page slides over the last one. What Android does by itself fades both of them, and a page with
    // the silk on it would be painted twice for every picture.
    pageTransitionsTheme: const PageTransitionsTheme(
      builders: {
        TargetPlatform.android: CupertinoPageTransitionsBuilder(),
        TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
      },
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(64, 48),
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 10),
        shape: buttonShape,
        textStyle: buttonText,
        disabledBackgroundColor: abr.sunk,
        disabledForegroundColor: abr.muted,
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: abr.brandText,
        minimumSize: const Size(48, 48),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
        shape: buttonShape,
        textStyle: buttonText,
      ),
    ),
    iconButtonTheme: IconButtonThemeData(
      style: IconButton.styleFrom(foregroundColor: abr.brandText, shape: buttonShape),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: abr.surface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
      hintStyle: TextStyle(color: abr.muted, fontWeight: FontWeight.w400),
      labelStyle: TextStyle(color: abr.muted),
      floatingLabelStyle: TextStyle(color: abr.brandText),
      errorMaxLines: 3,
      border: border(abr.line),
      enabledBorder: border(abr.line),
      focusedBorder: border(abr.brandText),
      errorBorder: border(abr.weak),
      focusedErrorBorder: border(abr.weak),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: abr.bg,
      surfaceTintColor: Colors.transparent,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(22))),
      titleTextStyle: AbrText.title.copyWith(color: abr.ink, fontFamily: AbrText.interface),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: abr.ink,
      contentTextStyle: TextStyle(fontFamily: AbrText.interface, fontSize: 15, color: abr.bg),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(12))),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: abr.brandText),
  );
}

import 'package:flutter/material.dart';

import '../../data/services/tilora_api_service.dart';
import '../../domain/models/account.dart';
import '../../l10n/app_strings.dart';
import 'abr.dart';
import 'abr_icon.dart';
import 'error_text.dart';
import 'speaker.dart';

/// A scrolling page: its title and what is on it, clear of the bar that floats at the bottom.
/// On a page opened over another one the title stays in place, and with it the way back.
class AbrPage extends StatelessWidget {
  const AbrPage({
    super.key,
    required this.title,
    this.subtitle,
    this.trailing,
    this.onRefresh,
    required this.children,
  });

  final String title;
  final Widget? subtitle;
  final Widget? trailing;
  final Future<void> Function()? onRefresh;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    // Not `canPop`: that is still true for the first page while another one is closing over it
    final canGoBack = ModalRoute.of(context)?.isFirst == false;
    final head = Row(
      children: [
        if (canGoBack) ...[const AbrBackButton(), const SizedBox(width: 2)],
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Semantics(
                header: true,
                child: Text(title, style: AbrText.page.copyWith(fontSize: canGoBack ? 24 : 30)),
              ),
              if (subtitle case final subtitle?)
                Padding(padding: const EdgeInsets.only(top: 4), child: subtitle),
            ],
          ),
        ),
        ?trailing,
      ],
    );
    final list = ListView(
      padding: EdgeInsets.fromLTRB(
        16,
        canGoBack ? 10 : 14,
        16,
        MediaQuery.paddingOf(context).bottom + 24,
      ),
      children: [
        if (!canGoBack) ...[head, const SizedBox(height: 18)],
        ...children,
      ],
    );
    final onRefresh = this.onRefresh;
    return SafeArea(
      bottom: false,
      child: canGoBack
          ? Column(
              children: [
                Padding(padding: const EdgeInsets.fromLTRB(6, 8, 16, 6), child: head),
                Expanded(child: list),
              ],
            )
          : onRefresh == null
          ? list
          : RefreshIndicator(onRefresh: onRefresh, child: list),
    );
  }
}

class AbrBackButton extends StatelessWidget {
  const AbrBackButton({super.key});

  @override
  Widget build(BuildContext context) => IconButton(
    onPressed: () => Navigator.of(context).maybePop(),
    tooltip: MaterialLocalizations.of(context).backButtonTooltip,
    color: Abr.of(context).muted,
    icon: const AbrIcon(AbrIcons.back, size: 22),
  );
}

/// A heading between the parts of a page.
class SectionTitle extends StatelessWidget {
  const SectionTitle(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 28, bottom: 12),
    child: Semantics(header: true, child: Text(text, style: AbrText.title)),
  );
}

/// A white surface that lies a little above the page.
class AbrCard extends StatelessWidget {
  const AbrCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(18),
    this.radius = 20,
    this.onTap,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final double radius;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final shape = BorderRadius.circular(radius);
    return DecoratedBox(
      decoration: BoxDecoration(borderRadius: shape, boxShadow: abr.lift),
      child: Material(
        color: abr.surface,
        borderRadius: shape,
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(padding: padding, child: child),
        ),
      ),
    );
  }
}

/// Rows on one surface, with a line between them.
class RowsCard extends StatelessWidget {
  const RowsCard({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) => AbrCard(
    padding: EdgeInsets.zero,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (index, child) in children.indexed) ...[
          if (index > 0) Divider(height: 1, thickness: 1, color: Abr.of(context).line),
          child,
        ],
      ],
    ),
  );
}

/// A row that leads somewhere: a picture, two lines, and a sign at the end.
class LinkRow extends StatelessWidget {
  const LinkRow({
    super.key,
    this.picture,
    required this.title,
    required this.text,
    this.trailing,
    this.isDone = false,
    required this.onTap,
  });

  final Widget? picture;
  final String title;
  final String text;
  final Widget? trailing;
  final bool isDone;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 11, 14, 11),
        child: Row(
          children: [
            if (picture case final picture?) ...[
              Stack(
                clipBehavior: Clip.none,
                children: [
                  ThingWindow(width: 68, height: 58, child: picture),
                  if (isDone)
                    Positioned(
                      right: -7,
                      bottom: -7,
                      child: Container(
                        width: 28,
                        height: 28,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: abr.strong,
                          shape: BoxShape.circle,
                          border: Border.all(color: abr.surface, width: 3),
                        ),
                        child: AbrIcon(AbrIcons.check, size: 16, color: abr.surface),
                      ),
                    ),
                ],
              ),
              const SizedBox(width: 14),
            ],
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: AbrText.strong.copyWith(
                      color: isDone ? abr.muted : null,
                      fontWeight: isDone ? FontWeight.w500 : null,
                    ),
                  ),
                  if (text.isNotEmpty) Text(text, style: AbrText.small.copyWith(color: abr.muted)),
                ],
              ),
            ),
            const SizedBox(width: 10),
            trailing ?? AbrIcon(AbrIcons.right, color: abr.muted),
          ],
        ),
      ),
    );
  }
}

/// A photograph of a 3D thing of the web app.
class Thing extends StatelessWidget {
  const Thing(this.name, {super.key});

  final String name;

  @override
  Widget build(BuildContext context) => Image.asset(
    'assets/things/$name.webp',
    fit: BoxFit.contain,
    excludeFromSemantics: true,
    filterQuality: FilterQuality.medium,
  );
}

/// What stands for each of the 12 sounds, the same as in the web app: a thing whose name has the
/// sound. Pairs have two; [sides] draws both of them.
class SoundThing extends StatelessWidget {
  const SoundThing(this.ruleId, {super.key, this.side = 0});

  /// The sound as it is written (empty when the rule is about more than one), the picture and the
  /// word.
  static const Map<int, List<({String sound, String thing, String word})>> all = {
    1: [(sound: '', thing: 'thread', word: 'thread')],
    2: [(sound: '', thing: 'weather', word: 'weather')],
    3: [(sound: '/w/', thing: 'watch', word: 'watch'), (sound: '/v/', thing: 'vase', word: 'vase')],
    4: [(sound: '', thing: 'house', word: 'house')],
    5: [
      (sound: '/p/', thing: 'plane', word: 'plane'),
      (sound: '/f/', thing: 'phone', word: 'phone'),
    ],
    6: [(sound: '', thing: 'rocket', word: 'rocket')],
    7: [(sound: '', thing: 'bag', word: 'bag')],
    8: [(sound: '', thing: 'ring', word: 'ring')],
    9: [(sound: '/æ/', thing: 'pan', word: 'pan'), (sound: '/e/', thing: 'pen', word: 'pen')],
    10: [
      (sound: '/ɪ/', thing: 'ship', word: 'ship'),
      (sound: '/i:/', thing: 'sheep', word: 'sheep'),
    ],
    11: [(sound: '', thing: 'laptop', word: 'developer')],
    12: [(sound: '', thing: 'piyola', word: 'a cup of tea')],
  };

  static List<({String sound, String thing, String word})> of(int ruleId) =>
      all[ruleId] ?? all[12]!;

  final int ruleId;
  final int side;

  /// Both things of a pair, one behind the other; the only thing of the other sounds.
  static Widget sides(int ruleId) => of(ruleId).length == 1
      ? SoundThing(ruleId)
      : Stack(
          fit: StackFit.expand,
          children: [
            for (final (side, at) in const [Alignment.topLeft, Alignment.bottomRight].indexed)
              FractionallySizedBox(
                alignment: at,
                widthFactor: 0.72,
                heightFactor: 0.8,
                child: SoundThing(ruleId, side: side),
              ),
          ],
        );

  @override
  Widget build(BuildContext context) => Thing(of(ruleId)[side].thing);
}

/// The window of night lapis in which 3D things stand.
class ThingWindow extends StatelessWidget {
  const ThingWindow({
    super.key,
    this.width,
    this.height,
    this.radius = 16,
    this.hasBand = false,
    this.padding = const EdgeInsets.all(3),
    required this.child,
  });

  final double? width;
  final double? height;
  final double radius;

  /// A woven band along the lower edge.
  final bool hasBand;
  final EdgeInsets padding;
  final Widget child;

  @override
  Widget build(BuildContext context) => Container(
    width: width ?? double.infinity,
    height: height,
    clipBehavior: Clip.antiAlias,
    decoration: BoxDecoration(
      gradient: Abr.of(context).window,
      borderRadius: BorderRadius.circular(radius),
    ),
    child: Column(
      children: [
        Expanded(
          child: Padding(padding: padding, child: child),
        ),
        if (hasBand) const WovenBand(),
      ],
    ),
  );
}

/// A narrow band of the ikat pattern.
class WovenBand extends StatelessWidget {
  const WovenBand({super.key});

  @override
  Widget build(BuildContext context) => const SizedBox(
    height: 14,
    width: double.infinity,
    child: CustomPaint(painter: _Band()),
  );
}

class _Band extends CustomPainter {
  const _Band();

  static const double _tile = 40;

  /// Diamonds from the outside in: half their width and height, and their colour.
  static const List<(double, double, Color)> _diamonds = [
    (20, 7, Color(0xFFFFF8EA)),
    (14, 4.6, Color(0xFFFFB01C)),
    (8, 2.6, Color(0xFFE2234F)),
  ];

  @override
  void paint(Canvas canvas, Size size) {
    canvas
      ..clipRect(Offset.zero & size)
      ..drawRect(Offset.zero & size, Paint()..color = const Color(0xFF2C42DC));
    final count = (size.width / _tile).ceil() + 1;
    final first = size.width / 2 - count * _tile / 2 + _tile / 2;
    for (var i = 0; i < count; i += 1) {
      final center = Offset(first + i * _tile, size.height / 2);
      for (final (w, h, color) in _diamonds) {
        final path = Path()..moveTo(center.dx - w, center.dy);
        // Dyed threads have steps instead of straight edges
        for (final (x, y) in [
          (-0.72, -0.3),
          (-0.4, -0.62),
          (-0.14, -0.92),
          (0.14, -0.92),
          (0.4, -0.62),
          (0.72, -0.3),
        ]) {
          path.lineTo(center.dx + w * x, center.dy + h * y);
        }
        path.lineTo(center.dx + w, center.dy);
        for (final (x, y) in [
          (0.72, 0.3),
          (0.4, 0.62),
          (0.14, 0.92),
          (-0.14, 0.92),
          (-0.4, 0.62),
          (-0.72, 0.3),
        ]) {
          path.lineTo(center.dx + w * x, center.dy + h * y);
        }
        canvas.drawPath(path..close(), Paint()..color = color);
      }
    }
  }

  @override
  bool shouldRepaint(_Band old) => false;
}

/// Choose one of a few.
class Segmented<T> extends StatelessWidget {
  const Segmented({
    super.key,
    required this.value,
    required this.options,
    required this.onChanged,
    this.columns,
  });

  final T value;
  final List<(T, String)> options;
  final ValueChanged<T> onChanged;

  /// How many stand next to each other; all of them by default.
  final int? columns;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final columns = this.columns ?? options.length;
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(color: abr.sunk, borderRadius: BorderRadius.circular(12)),
      child: Column(
        children: [
          for (var i = 0; i < options.length; i += columns)
            Row(
              children: [
                for (final (option, label) in options.skip(i).take(columns))
                  Expanded(child: _option(abr, option, label)),
              ],
            ),
        ],
      ),
    );
  }

  Widget _option(Abr abr, T option, String label) {
    final isChosen = option == value;
    return Semantics(
      button: true,
      selected: isChosen,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () => onChanged(option),
        child: Container(
          constraints: const BoxConstraints(minHeight: 44),
          alignment: Alignment.center,
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
          decoration: isChosen
              ? BoxDecoration(
                  color: abr.surface,
                  borderRadius: BorderRadius.circular(9),
                  boxShadow: const [
                    BoxShadow(color: Color(0x24101437), blurRadius: 3, offset: Offset(0, 1)),
                  ],
                )
              : null,
          child: Text(
            label,
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 14,
              height: 1.2,
              fontWeight: FontWeight.w600,
              color: isChosen ? abr.ink : abr.muted,
            ),
          ),
        ),
      ),
    );
  }
}

/// Somebody to talk to. A thing stands for them.
class PersonCard extends StatelessWidget {
  const PersonCard({
    super.key,
    required this.name,
    required this.about,
    required this.thing,
    required this.isChosen,
    required this.onTap,
  });

  final String name;
  final String about;
  final String thing;
  final bool isChosen;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    const shape = BorderRadius.all(Radius.circular(20));
    return Semantics(
      button: true,
      selected: isChosen,
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: shape,
          boxShadow: abr.lift,
          color: abr.surface,
          gradient: isChosen ? abr.window : null,
        ),
        child: Material(
          type: MaterialType.transparency,
          child: InkWell(
            borderRadius: shape,
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 6, 10, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Align(
                    alignment: Alignment.centerRight,
                    child: AnimatedScale(
                      scale: isChosen ? 1.12 : 1,
                      duration: motion(context, 260),
                      curve: Curves.easeOutBack,
                      child: SizedBox(height: 88, width: 112, child: Thing(thing)),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    name,
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w800,
                      color: isChosen ? Colors.white : null,
                    ),
                  ),
                  Text(
                    about,
                    style: AbrText.small.copyWith(
                      height: 1.35,
                      color: isChosen ? const Color(0xFFDFE4FF) : abr.muted,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// One of several things to choose from, or something to say.
class ChoiceBubble extends StatelessWidget {
  const ChoiceBubble(this.text, {super.key, this.above = '', this.isChosen, required this.onTap});

  final String text;

  /// A few smaller words over it.
  final String above;

  /// `null` when it is no choice but something to do.
  final bool? isChosen;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final isOn = isChosen ?? false;
    const shape = BorderRadius.all(Radius.circular(24));
    return Semantics(
      button: true,
      selected: isChosen,
      child: Material(
        color: isOn ? abr.brand : abr.surface,
        borderRadius: shape,
        child: InkWell(
          borderRadius: shape,
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 48),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (above.isNotEmpty)
                    Text(
                      above,
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                        color: isOn ? Colors.white : abr.brandText,
                      ),
                    ),
                  Text(
                    text,
                    style: TextStyle(
                      fontSize: 15,
                      height: 1.5,
                      fontWeight: FontWeight.w600,
                      color: isOn ? Colors.white : null,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A result out of 100, in the colour of its quality.
class ScoreMark extends StatelessWidget {
  const ScoreMark(this.score, {super.key, this.suffix = ''});

  final int score;
  final String suffix;

  @override
  Widget build(BuildContext context) {
    final tone = Abr.of(context).toneOf(score);
    return Container(
      constraints: const BoxConstraints(minWidth: 42, minHeight: 30),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(color: tone.ground, borderRadius: BorderRadius.circular(9)),
      child: Text(
        '$score$suffix',
        textAlign: TextAlign.center,
        style: TextStyle(
          fontSize: 15,
          fontWeight: FontWeight.w700,
          color: tone.ink,
          fontFeatures: AbrText.tabular,
        ),
      ),
    );
  }
}

/// The way from A1 to C2, and where the learner stands on it.
class LevelScale extends StatelessWidget {
  const LevelScale(this.level, {super.key});

  final Level level;

  /// Lower edge of every level on the 0..100 score, as the API calculates it.
  static const List<(String, double)> _starts = [
    ('A1', 0),
    ('A2', 25),
    ('B1', 43),
    ('B2', 63),
    ('C1', 79),
    ('C2', 92),
  ];

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final at = level.score.clamp(3, 97) / 100;
    return Semantics(
      label: '${level.name}, ${level.score.round()} / 100',
      excludeSemantics: true,
      child: LayoutBuilder(
        builder: (context, box) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Align(
              alignment: Alignment(at * 2 - 1, 0),
              child: Text(
                level.name,
                style: TextStyle(
                  fontSize: 20,
                  height: 1.2,
                  fontWeight: FontWeight.w700,
                  color: abr.brandText,
                ),
              ),
            ),
            const SizedBox(height: 6),
            ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: SizedBox(
                height: 8,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    ColoredBox(color: abr.sunk),
                    TweenAnimationBuilder<double>(
                      tween: Tween(begin: 0, end: at),
                      duration: motion(context, 900),
                      curve: Curves.easeOutCubic,
                      builder: (context, value, _) => FractionallySizedBox(
                        alignment: Alignment.centerLeft,
                        widthFactor: value,
                        child: ColoredBox(color: abr.brand),
                      ),
                    ),
                    for (final (_, start) in _starts.skip(1))
                      Positioned(
                        left: box.maxWidth * start / 100,
                        top: 0,
                        bottom: 0,
                        width: 2,
                        child: ColoredBox(color: abr.surface),
                      ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 5),
            SizedBox(
              height: MediaQuery.textScalerOf(context).scale(16),
              child: Stack(
                children: [
                  for (final (name, start) in _starts)
                    Positioned(
                      left: box.maxWidth * start / 100,
                      child: Text(name, style: TextStyle(fontSize: 12.5, color: abr.muted)),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Reads English aloud; a second tap stops it.
class ListenButton extends StatelessWidget {
  const ListenButton(
    this.text, {
    super.key,
    required this.speaker,
    required this.strings,
    this.slow = false,
    this.voice = '',
    this.color,
  });

  final String text;
  final Speaker speaker;
  final AppStrings strings;
  final bool slow;

  /// Whose voice it is, as the API calls it.
  final String voice;
  final Color? color;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: speaker,
    builder: (context, _) {
      final isSaying = speaker.isSaying(text, slow: slow);
      return IconButton(
        onPressed: () async {
          if (isSaying) return speaker.stop();
          final messenger = ScaffoldMessenger.of(context);
          final error = await speaker.say(text, slow: slow, voice: voice);
          if (error != null) tellProblem(messenger, strings, error);
        },
        tooltip: strings(slow ? Tr.listenSlow : Tr.listen),
        color: color,
        icon: AbrIcon(
          isSaying ? AbrIcons.playing : (slow ? AbrIcons.slow : AbrIcons.play),
          size: 22,
        ),
      );
    },
  );
}

/// Says in passing what went wrong.
void tellProblem(ScaffoldMessengerState messenger, AppStrings strings, ApiError error) => messenger
  ..hideCurrentSnackBar()
  ..showSnackBar(SnackBar(content: Text(strings(error.text))));

/// How long a movement takes: no time at all for those who asked for less motion.
Duration motion(BuildContext context, int milliseconds) =>
    MediaQuery.disableAnimationsOf(context) ? Duration.zero : Duration(milliseconds: milliseconds);

/// Opens another page over this one.
Future<T?> openPage<T>(BuildContext context, Widget page) =>
    Navigator.of(context).push(MaterialPageRoute<T>(builder: (_) => Scaffold(body: page)));

/// The initials of the learner; a figure when nobody is signed in.
class Avatar extends StatelessWidget {
  const Avatar(this.name, {super.key, this.size = 40});

  final String name;
  final double size;

  @override
  Widget build(BuildContext context) {
    final abr = Abr.of(context);
    final words = name.trim().split(RegExp(r'\s+')).where((word) => word.isNotEmpty).toList();
    final letters = words.length > 1
        ? '${words[0].characters.first}${words[1].characters.first}'
        : (words.firstOrNull ?? '').characters.take(2).toString();
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: abr.brandSoft, shape: BoxShape.circle),
        child: letters.isEmpty
            ? AbrIcon(AbrIcons.person, size: size * 0.58, color: abr.brandText)
            : Text(
                letters.toUpperCase(),
                textScaler: TextScaler.noScaling,
                style: TextStyle(
                  fontSize: size * 0.35,
                  height: 1,
                  fontWeight: FontWeight.w700,
                  color: abr.brandText,
                ),
              ),
      ),
    );
  }
}

/// Threads hanging from a loom bar: they read as a "T" and as the wave of a voice.
class BrandMark extends StatelessWidget {
  const BrandMark({super.key, this.size = 52});

  final double size;

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: CustomPaint(size: Size.square(size), painter: const _BrandPainter()),
  );
}

class _BrandPainter extends CustomPainter {
  const _BrandPainter();

  static const Color _white = Color(0xFFFFFFFF);
  static const Color _saffron = Color(0xFFFFB51F);
  static const Color _rose = Color(0xFFFF6B8A);
  static const List<(double, double, Color)> _threads = [
    (9.2, 5, _white),
    (13, 10, _rose),
    (16.8, 16, _saffron),
    (20.6, 16, _saffron),
    (24.4, 10, _rose),
    (28.2, 5, _white),
  ];

  @override
  void paint(Canvas canvas, Size size) {
    void bar(double x, double y, double w, double h, double r, Color color) => canvas.drawRRect(
      RRect.fromRectAndRadius(Rect.fromLTWH(x, y, w, h), Radius.circular(r)),
      Paint()..color = color,
    );
    canvas.scale(size.width / 40);
    bar(0, 0, 40, 40, 10, const Color(0xFF1E32B4));
    bar(8, 9, 24, 3.6, 1.8, _white);
    for (final (x, h, color) in _threads) {
      bar(x, 14.6, 2.6, h, 1.3, color);
    }
  }

  @override
  bool shouldRepaint(_BrandPainter old) => false;
}

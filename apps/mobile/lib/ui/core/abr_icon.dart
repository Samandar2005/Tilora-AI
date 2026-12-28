import 'package:flutter/material.dart';

/// The line icons of the web app, as path data on a grid of 24 x 24.
enum AbrIcons {
  today(
    'M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 '
    '17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4',
  ),
  talk('M4 10v4M8 6.5v11M12 3.5v17M16 6.5v11M20 10v4'),
  words(
    'M9 3.5h9a2.5 2.5 0 0 1 2.5 2.5v8a2.5 2.5 0 0 1 -2.5 2.5h-9a2.5 2.5 0 0 1 -2.5 '
    '-2.5v-8a2.5 2.5 0 0 1 2.5 -2.5Z M17.5 20.5h-11a3 3 0 0 1-3-3v-9M10.5 8.5h6M10.5 12h4',
  ),
  sound(
    'M3.5 12c2.6-4.2 5.4-6.3 8.5-6.3s5.9 2.1 8.5 6.3c-2.6 4.2-5.4 6.3-8.5 6.3S6.1 16.2 3.5 '
    '12Z M3.5 12c3 .9 5.3-.8 8.5-.8s5.5 1.7 8.5.8M9 15.2c1.9.9 4.1.9 6 0',
  ),
  scenes('M4 5.5h10.5v7.2a3 3 0 0 1-3 3H8.3L4 19V5.5Z M17.5 9.5H20V21l-3.6-2.8H11'),
  person('M8.5 8.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0Z M5 19.5a7 7 0 0 1 14 0'),
  telegram('M20.5 4.5 3.5 11l5.4 2 2.1 6 3-3.7 4.3 3.2 2.2-14Z M8.9 13l7.4-5'),
  group(
    'M5.5 8.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0Z M3 19.5a6 6 0 0 1 12 0M15.5 5.4a3.5 '
    '3.5 0 0 1 0 6.2M17.5 14.2a6 6 0 0 1 3.5 5.3',
  ),
  mic(
    'M12 3h0a3 3 0 0 1 3 3v5a3 3 0 0 1 -3 3h-0a3 3 0 0 1 -3 -3v-5a3 3 0 0 1 3 -3Z M5.5 '
    '11.5a6.5 6.5 0 0 0 13 0M12 18v3',
  ),
  stop('M9 7h6a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-6a2 2 0 0 1 -2 -2v-6a2 2 0 0 1 2 -2Z', filled: true),
  skip('M6 6.5 14 12l-8 5.5v-11ZM17.5 6.5v11'),
  play('M8 5.5 18.5 12 8 18.5v-13Z'),
  playing('M7 9.5v5M11 6.5v11M15 8.5v7M19 10.5v3'),
  slow(
    'M3 19h13.5a5.75 5.75 0 1 0-5.75-5.75 3.4 3.4 0 0 0 3.4 3.4 2.6 2.6 0 0 0 .3-5.2 M3 '
    '19c3.4 0 4.6-2.2 4.6-5.2V9M7.6 9 6 6.5M7.6 9l1.6-2.5',
  ),
  send('M5 12h13M12.5 6 18.5 12l-6 6'),
  keyboard(
    'M5.5 6h13a2.5 2.5 0 0 1 2.5 2.5v7a2.5 2.5 0 0 1 -2.5 2.5h-13a2.5 2.5 0 0 1 -2.5 '
    '-2.5v-7a2.5 2.5 0 0 1 2.5 -2.5Z M7 10h.01M10.5 10h.01M14 10h.01M17 10h.01M8.5 14h7',
  ),
  close('m6.5 6.5 11 11M17.5 6.5l-11 11'),
  down('m6.5 9.5 5.5 5.5 5.5-5.5'),
  right('m9.5 6.5 5.5 5.5-5.5 5.5'),
  back('M19 12H5.5M11 6l-6 6 6 6'),
  check('m5 12.5 4.5 4.5L19 7.5'),
  plus('M12 5v14M5 12h14'),
  flame(
    'M12 3.5c.6 3.2 5.5 5 5.5 10a5.5 5.5 0 0 1-11 0c0-2 .9-3.3 2-4.5.3 1.3.9 2 1.7 2.4C10 '
    '8.5 10.5 5.7 12 3.5Z',
  ),
  lock(
    'M8 10.5h8a2.5 2.5 0 0 1 2.5 2.5v4.5a2.5 2.5 0 0 1 -2.5 2.5h-8a2.5 2.5 0 0 1 -2.5 '
    '-2.5v-4.5a2.5 2.5 0 0 1 2.5 -2.5Z M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5',
  ),
  trash('M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7'),
  refresh('M19.5 9A8 8 0 1 0 20 12.5M19.8 4.5V9h-4.5'),
  history('M4.5 9.2A8 8 0 1 1 4 12M4.2 5v4.2h4.2 M12 8v4.2l3 1.8'),
  bookmark('M7.5 4h9A1.5 1.5 0 0 1 18 5.5V20l-6-4-6 4V5.5A1.5 1.5 0 0 1 7.5 4Z'),
  bulb(
    'M9.5 17.5h5M10.5 20.5h3M8.7 14.5a5.8 5.8 0 1 1 6.6 0c-.5.4-.8 1-.8 '
    '1.6h-5c0-.6-.3-1.2-.8-1.6Z',
  ),
  logout('M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10M14.5 8l4 4-4 4M18 12H9.5');

  const AbrIcons(this.data, {this.filled = false});

  final String data;
  final bool filled;
}

/// One stroke set for the whole app. Decorative: the control around it carries the label.
class AbrIcon extends StatelessWidget {
  const AbrIcon(this.icon, {super.key, this.size, this.color});

  final AbrIcons icon;
  final double? size;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final theme = IconTheme.of(context);
    return ExcludeSemantics(
      child: CustomPaint(
        size: Size.square(size ?? 20),
        painter: _IconPainter(icon, color ?? theme.color ?? Colors.black),
      ),
    );
  }
}

class _IconPainter extends CustomPainter {
  const _IconPainter(this.icon, this.color);

  static final Map<AbrIcons, Path> _paths = {};

  final AbrIcons icon;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final path = _paths[icon] ??= parsePath(icon.data);
    canvas.scale(size.width / 24);
    final paint = Paint()
      ..color = color
      ..strokeWidth = 1.75
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..style = PaintingStyle.stroke;
    if (icon.filled) canvas.drawPath(path, Paint()..color = color);
    canvas.drawPath(path, paint);
  }

  @override
  bool shouldRepaint(_IconPainter old) => old.icon != icon || old.color != color;
}

/// Reads SVG path data. Knows the commands the icons are made of: M L H V C S A Z.
Path parsePath(String data) {
  final tokens = RegExp(r'[A-Za-z]|[-+]?(?:\d+\.\d*|\.\d+|\d+)').allMatches(data);
  final words = [for (final match in tokens) match.group(0)!];
  final path = Path();
  var at = Offset.zero;
  var start = Offset.zero;
  var bend = Offset.zero; // where the last curve came from, for the smooth ones
  var command = '';
  var i = 0;

  double number() => double.parse(words[i++]);
  Offset point(Offset from) => from + Offset(number(), number());

  while (i < words.length) {
    if (RegExp('[A-Za-z]').hasMatch(words[i])) command = words[i++];
    final from = command == command.toLowerCase() ? at : Offset.zero;
    var bent = false;
    switch (command.toUpperCase()) {
      case 'M':
        at = start = point(from);
        path.moveTo(at.dx, at.dy);
        command = command == 'm' ? 'l' : 'L'; // further points are lines
      case 'L':
        at = point(from);
        path.lineTo(at.dx, at.dy);
      case 'H':
        at = Offset(from.dx + number(), at.dy);
        path.lineTo(at.dx, at.dy);
      case 'V':
        at = Offset(at.dx, from.dy + number());
        path.lineTo(at.dx, at.dy);
      case 'C' || 'S':
        final first = command.toUpperCase() == 'C' ? point(from) : at * 2 - bend;
        final second = point(from);
        at = point(from);
        path.cubicTo(first.dx, first.dy, second.dx, second.dy, at.dx, at.dy);
        bend = second;
        bent = true;
      case 'A':
        final radius = Radius.elliptical(number(), number());
        final rotation = number();
        final (large, clockwise) = (number() == 1, number() == 1);
        at = point(from);
        path.arcToPoint(
          at,
          radius: radius,
          rotation: rotation,
          largeArc: large,
          clockwise: clockwise,
        );
      case 'Z':
        path.close();
        at = start;
      default:
        throw FormatException('Unknown command in path data', data, i);
    }
    if (!bent) bend = at;
  }
  return path;
}

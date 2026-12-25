import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';

/// How the cloth lies: across the page, under the microphone, or hanging from the top.
enum SilkPose { ribbon, stage, curtain }

/// What the cloth is told about the conversation.
enum SilkMode {
  idle,

  /// The learner is speaking: the voice spreads through the cloth.
  live,
  busy,

  /// The partner is speaking.
  play,
}

/// A sheet of ikat silk that moves with the voice, drawn by the GPU.
///
/// It draws 30 pictures a second at rest, fewer on phones that cannot keep up, and none when the
/// learner has asked for less motion, when it is off the screen or when the app is in the
/// background. Without the shader a flat pattern takes its place.
class Silk extends StatefulWidget {
  const Silk(this.pose, {super.key, this.mode = SilkMode.idle, this.level, this.unroll = false});

  final SilkPose pose;
  final SilkMode mode;

  /// Loudness of the microphone, 0..1. It is read for every picture and rebuilds nothing.
  final ValueListenable<double>? level;

  /// Unrolls the cloth when it appears.
  final bool unroll;

  @override
  State<Silk> createState() => _SilkState();
}

class _SilkState extends State<Silk> with SingleTickerProviderStateMixin {
  static const int _restFrameMs = 32;
  static const int _revealMs = 1500;

  /// Shared by all cloths; `null` until it is ready, or for good when the phone cannot run it.
  static ui.FragmentProgram? _program;
  static Future<void>? _loading;

  final ValueNotifier<_Moment> _moment = ValueNotifier(_Moment.still);
  Ticker? _ticker;
  ui.FragmentShader? _shader;
  Duration _drawnAt = Duration.zero;
  double _voice = 0;
  double _late = 0;

  @override
  void initState() {
    super.initState();
    if (_program == null) {
      _loading ??= ui.FragmentProgram.fromAsset('shaders/silk.frag').then(
        (program) => _program = program,
        onError: (Object _) => null, // the flat pattern stays
      );
      _loading!.then((_) {
        if (mounted) setState(() {});
      });
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final still = MediaQuery.disableAnimationsOf(context);
    if (still) {
      _ticker?.dispose();
      _ticker = null;
      _moment.value = _Moment.still;
    } else if (_ticker == null) {
      _Pace.watch();
      _ticker = createTicker(_draw)..start();
    }
  }

  void _draw(Duration elapsed) {
    final sinceLast = (elapsed - _drawnAt).inMilliseconds;
    final reveal = widget.unroll ? math.min(1.0, elapsed.inMilliseconds / _revealMs) : 1.0;
    final busy = widget.mode != SilkMode.idle || _voice > 0.01 || reveal < 1;
    if (sinceLast < (busy ? 0 : _restFrameMs) * _Pace.slowness || sinceLast < _Pace.shortestMs) {
      return;
    }
    if (_Pace.isTooSlow && elapsed.inMilliseconds > _revealMs) return;
    _drawnAt = elapsed;
    final target = _voiceOf(widget.mode, widget.level?.value ?? 0, elapsed.inMilliseconds);
    final step = math.min(1.0, 0.3 * sinceLast / 16);
    _voice += (target - _voice) * step;
    _late += (_voice - _late) * step * 0.35;
    _moment.value = _Moment(
      seconds: elapsed.inMilliseconds / 1000 + 10,
      voice: _voice,
      late: _late,
      reveal: 1 - math.pow(1 - reveal, 3).toDouble(),
    );
  }

  static double _voiceOf(SilkMode mode, double level, int ms) => switch (mode) {
    SilkMode.idle => 0,
    SilkMode.live => math.min(1, level * 1.3),
    SilkMode.busy => 0.16 + 0.12 * math.sin(ms / 170),
    SilkMode.play => 0.5 * (math.sin(ms / 130) * math.sin(ms / 330)).abs() + 0.08,
  };

  @override
  void dispose() {
    _ticker?.dispose();
    _shader?.dispose();
    _moment.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final shader = _shader ??= _program?.fragmentShader();
    return ExcludeSemantics(
      child: IgnorePointer(
        child: RepaintBoundary(
          child: CustomPaint(
            painter: shader == null
                ? _FlatPainter(widget.pose)
                : _SilkPainter(
                    widget.pose,
                    shader,
                    _moment,
                    MediaQuery.devicePixelRatioOf(context),
                  ),
            size: Size.infinite,
          ),
        ),
      ),
    );
  }
}

/// Everything that changes from one picture to the next.
class _Moment {
  const _Moment({
    required this.seconds,
    required this.voice,
    required this.late,
    required this.reveal,
  });

  static const _Moment still = _Moment(seconds: 11.5, voice: 0, late: 0, reveal: 1);

  final double seconds;
  final double voice;
  final double late;
  final double reveal;
}

class _SilkPainter extends CustomPainter {
  _SilkPainter(this.pose, this.shader, this.moment, this.pixelRatio) : super(repaint: moment);

  final SilkPose pose;
  final ui.FragmentShader shader;
  final ValueListenable<_Moment> moment;
  final double pixelRatio;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final now = moment.value;
    shader
      ..setFloat(0, size.width)
      ..setFloat(1, size.height)
      ..setFloat(2, pixelRatio)
      ..setFloat(3, now.seconds)
      ..setFloat(4, now.voice)
      ..setFloat(5, now.late)
      ..setFloat(6, now.reveal)
      ..setFloat(7, pose.index.toDouble());
    canvas.drawRect(Offset.zero & size, Paint()..shader = shader);
  }

  @override
  bool shouldRepaint(_SilkPainter old) =>
      old.pose != pose || old.shader != shader || old.pixelRatio != pixelRatio;
}

/// The same pattern without folds and light.
class _FlatPainter extends CustomPainter {
  const _FlatPainter(this.pose);

  final SilkPose pose;

  static const Color _ground = Color(0xFF1E32B4);
  static const List<(Color, double)> _bands = [
    (Color(0xFFFFFFFF), 1.08),
    (Color(0xFFFFB51F), 0.74),
    (Color(0xFFE0224E), 0.46),
    (Color(0xFF121B66), 0.2),
  ];
  static const double _pitch = 5;
  static const int _period = 24;

  /// The uneven edge that dye leaves on a real thread, -1..1 and always the same.
  static double _feather(int i, int k) {
    final v = math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return (v - v.floorToDouble()) * 2 - 1;
  }

  @override
  void paint(Canvas canvas, Size size) {
    // A ribbon is only a band of the picture; the rest of it stays clear
    final band = pose == SilkPose.ribbon
        ? Rect.fromLTWH(0, size.height * 0.24, size.width, size.height * 0.46)
        : Offset.zero & size;
    canvas
      ..save()
      ..clipRect(band)
      ..drawRect(band, Paint()..color = _ground);
    final count = band.width ~/ _pitch + 2;
    for (var i = 0; i < count; i += 1) {
      final left = band.width / 2 + (i - count / 2) * _pitch;
      final phase = ((i - count / 2).abs() % _period) / _period;
      final facing = (phase * 2 - 1).abs();
      for (final (k, (color, width)) in _bands.indexed) {
        final half = facing * width * band.height / 2 * 0.62 + _feather(i, k) * 3.2 - k * 2.4;
        if (half <= 0) continue;
        canvas.drawRect(
          Rect.fromCenter(center: Offset(left, band.center.dy), width: 3.2, height: half * 2),
          Paint()..color = color,
        );
      }
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(_FlatPainter old) => old.pose != pose;
}

/// Watches how long pictures take, and lets the silk rest on phones that cannot keep up.
abstract final class _Pace {
  static const int _sample = 40;
  static bool _watching = false;
  static double _averageMs = 0;
  static int _seen = 0;

  /// 1 on a fast phone; the silk draws that many times less often.
  static int slowness = 1;
  static bool isTooSlow = false;

  static int get shortestMs => slowness == 1 ? 0 : 60;

  static void watch() {
    if (_watching) return;
    _watching = true;
    SchedulerBinding.instance.addTimingsCallback((timings) {
      for (final timing in timings) {
        _averageMs += (timing.rasterDuration.inMicroseconds / 1000 - _averageMs) / _sample;
        _seen += 1;
      }
      if (_seen < _sample) return;
      _seen = 0;
      if (_averageMs > 45) {
        isTooSlow = true;
      } else if (_averageMs > 18) {
        slowness = 2;
      } else if (_averageMs < 9) {
        slowness = 1;
      }
    });
  }
}

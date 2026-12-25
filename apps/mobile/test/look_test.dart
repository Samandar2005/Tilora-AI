import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/data/repositories/offline_cache_repository.dart';
import 'package:tilora_mobile/domain/models/coach_turn.dart';
import 'package:tilora_mobile/domain/models/scene.dart';
import 'package:tilora_mobile/ui/core/abr.dart';
import 'package:tilora_mobile/ui/core/abr_icon.dart';
import 'package:tilora_mobile/ui/core/pieces.dart';
import 'package:tilora_mobile/ui/features/home/views/today_view.dart';
import 'package:tilora_mobile/ui/features/scenes/views/scenes_view.dart';
import 'package:tilora_mobile/ui/features/sounds/sounds_view.dart';

void main() {
  final files = {
    for (final file in Directory('assets/things').listSync())
      file.uri.pathSegments.last.replaceAll('.webp', ''),
  };

  test('every picture the app shows is part of it', () {
    final ofSounds = {
      for (final things in SoundThing.all.values)
        for (final thing in things) thing.thing,
    };
    expect(files, Scene.pictures.union(ofSounds));

    final used = <String>{
      for (final topic in CoachTopic.values) topic.thing,
      for (final drill in OfflineCacheRepository().getOfflineDrills()) drill.type.thing,
      for (final slug in ['dispatch-rate-negotiation', 'visa-us-f1-student', 'something new'])
        Scene.fromJson({'slug': slug}).thing,
      // Those that are written out in the screens
      for (final file in Directory('lib').listSync(recursive: true).whereType<File>())
        for (final call in RegExp(r'\bThing\(([^)]*)\)').allMatches(file.readAsStringSync()))
          for (final name in RegExp("'([a-z]+)'").allMatches(call.group(1)!)) name.group(1)!,
    };
    expect(used.length, greaterThan(10));
    expect(files, containsAll(used));
  });

  test('every sound has a thing of its own, and pairs have two', () {
    final rules = OfflineCacheRepository().getTop12Rules();
    expect(SoundThing.all.keys, rules.map((rule) => rule.id));
    final all = SoundThing.all.values.expand((things) => things);
    expect(all.map((thing) => thing.thing).toSet(), hasLength(all.length));
    for (final MapEntry(key: ruleId, value: things) in SoundThing.all.entries) {
      expect(things.map((thing) => thing.sound.isNotEmpty), everyElement(things.length == 2));
      expect(things, hasLength({3, 5, 9, 10}.contains(ruleId) ? 2 : 1));
    }
  });

  test('every icon stays on its grid', () {
    const grid = Rect.fromLTWH(0, 0, 24, 24);
    for (final icon in AbrIcons.values) {
      final line = parsePath(icon.data).computeMetrics().toList();
      expect(line.fold<double>(0, (sum, part) => sum + part.length), greaterThan(10));
      // Followed along the line: the bounds of a curve take in its control points, too
      for (final part in line) {
        for (var at = 0.0; at < part.length; at += 0.5) {
          final point = part.getTangentForOffset(at)!.position;
          expect(grid.contains(point), isTrue, reason: '${icon.name}: $point');
        }
      }
    }
  });

  test('path data is read like a browser reads it', () {
    final path = parsePath('M2 2h4v4H2ZM10 10l2 0 0 2');
    expect(path.getBounds(), const Rect.fromLTRB(2, 2, 12, 12));
    expect(path.contains(const Offset(4, 4)), isTrue);
    expect(path.contains(const Offset(8, 8)), isFalse);
    // A smooth curve bends on from the one before it; without the reflection it would be flat
    expect(parsePath('M0 0C0 4 4 4 4 0S8-4 8 0').getBounds().top, lessThan(-2));
    expect(() => parsePath('M0 0Q1 1 2 2'), throwsFormatException);
  });

  test('texts can be read on their ground, by day and at night', () {
    double contrast(Color a, Color b) {
      final [low, high] = [a.computeLuminance(), b.computeLuminance()]..sort();
      return (high + 0.05) / (low + 0.05);
    }

    for (final (name, abr) in [('light', Abr.light), ('dark', Abr.dark)]) {
      for (final (what, ink, ground) in [
        ('text', abr.ink, abr.bg),
        ('text on a card', abr.ink, abr.surface),
        ('quiet text', abr.muted, abr.bg),
        ('quiet text on a card', abr.muted, abr.surface),
        ('quiet text on a switch', abr.muted, abr.sunk),
        ('text on a note', abr.ink, abr.brandSoft),
        ('quiet text on a note', abr.muted, abr.brandSoft),
        ('links', abr.brandText, abr.surface),
        ('a chosen tab', abr.brandText, abr.brandSoft),
        ('buttons', Colors.white, abr.brand),
        ('a good mark', abr.strong, abr.strongSoft),
        ('a middling mark', abr.mid, abr.midSoft),
        ('a weak mark', abr.weak, abr.weakSoft),
        ('a warning', abr.weak, abr.surface),
      ]) {
        expect(contrast(ink, ground), greaterThanOrEqualTo(4.5), reason: '$what, $name');
      }
    }
  });

  test('only the question of a long line is shown again', () {
    expect(openQuestion('Oh, that sounds tiring! Do you drive?'), 'Do you drive?');
    expect(openQuestion('Do you? I do. Really.'), 'Do you?');
    expect(openQuestion('I see. Go on.'), 'Go on.');
    expect(openQuestion('Hello'), 'Hello');
    expect(openQuestion(''), '');
  });

  test('a sound is named without repeating its symbol', () {
    expect(soundName('/θ/ (jarangsiz th)'), 'Jarangsiz th');
    expect(soundName('Schwa /ə/ va Linking'), 'Schwa /ə/ va Linking');
    expect(soundName(''), '');
  });
}

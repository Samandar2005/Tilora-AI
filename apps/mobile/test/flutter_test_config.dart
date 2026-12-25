import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

/// Tests measure texts in the fonts of the app. Without them every letter is a wide square, and
/// what fits a small phone could not be told.
Future<void> testExecutable(FutureOr<void> Function() testMain) async {
  TestWidgetsFlutterBinding.ensureInitialized();
  for (final (family, files) in [
    ('Onest', ['Onest-Regular', 'Onest-Medium', 'Onest-SemiBold', 'Onest-Bold']),
    ('Gentium Book Plus', ['GentiumBookPlus-Regular', 'GentiumBookPlus-Bold']),
  ]) {
    final loader = FontLoader(family);
    for (final file in files) {
      loader.addFont(File('assets/fonts/$file.ttf').readAsBytes().then(ByteData.sublistView));
    }
    await loader.load();
  }
  await testMain();
}

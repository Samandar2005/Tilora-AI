import 'package:flutter_test/flutter_test.dart';
import 'package:tilora_mobile/data/repositories/offline_cache_repository.dart';
import 'package:tilora_mobile/data/services/audio_pipeline_service.dart';
import 'package:tilora_mobile/main.dart';
import 'package:tilora_mobile/ui/features/home/view_models/app_view_model.dart';

void main() {
  testWidgets('Tilora mobile app opens Real-Time Voice Coach, navigates tabs, grades SM-2, and switches scripts', (
    WidgetTester tester,
  ) async {
    final vm = AppViewModel(
      cacheRepo: OfflineCacheRepository(),
      audioPipeline: AudioPipelineService(),
    );

    await tester.pumpWidget(TiloraMobileApp(viewModel: vm));
    expect(find.text('Tilora AI'), findsOneWidget);
    expect(find.text('Jonli Ovozli Murabbiy (Variant B)'), findsOneWidget);

    // Navigate to 12 Rules tab
    await tester.tap(find.text('12 Qoida'));
    await tester.pumpAndSettle();
    expect(find.textContaining('10 daqiqa suhbat trafiki'), findsOneWidget);

    // Navigate to DTM & IELTS Drills tab
    await tester.tap(find.text('DTM & IELTS'));
    await tester.pumpAndSettle();
    expect(find.text('DTM B2/C1 Part 1: Picture Comparison'), findsOneWidget);

    // Navigate to SM-2 Vocab tab and review a card
    await tester.tap(find.text('SM-2 Lug‘at'));
    await tester.pumpAndSettle();
    expect(find.text('think'), findsOneWidget);

    await tester.tap(find.text('Izohni ko‘rish'));
    await tester.pump();
    await tester.tap(find.text('GOOD'));
    await tester.pump();
    expect(find.text('weather'), findsOneWidget);

    // Navigate to Settings tab and switch UI script to Russian
    await tester.tap(find.text('Sozlamalar'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Рус'));
    await tester.pumpAndSettle();
    expect(find.text('Голос AI'), findsOneWidget);
  });
}

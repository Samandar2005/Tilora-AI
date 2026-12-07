import 'dart:convert';
import 'dart:io';

/// Lightweight `dart:io` HTTP client for Tilora Backend API (zero heavy deps, <35MB APK target).
class TiloraApiService {
  TiloraApiService({required this.baseUrl});

  final String baseUrl;

  Future<bool> checkHealth() async {
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 4);
    try {
      final uri = Uri.parse('$baseUrl/health');
      final req = await client.getUrl(uri);
      final res = await req.close();
      if (res.statusCode != 200) return false;
      final body = await res.transform(utf8.decoder).join();
      final decoded = jsonDecode(body) as Map<String, dynamic>;
      return decoded['status'] == 'ok';
    } catch (_) {
      return false;
    } finally {
      client.close(force: true);
    }
  }
}

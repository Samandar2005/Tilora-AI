/// Reads answers of the API without trusting their shape: something missing or of another type is an
/// empty value, never an exception in the middle of a screen.
extension JsonReader on Map<String, Object?> {
  String text(String key) => switch (this[key]) {
    final String text => text.trim(),
    _ => '',
  };

  num? number(String key) => switch (this[key]) {
    final num value => value,
    _ => null,
  };

  int count(String key) => number(key)?.round() ?? 0;

  bool flag(String key) => this[key] == true;

  DateTime? time(String key) => DateTime.tryParse(text(key))?.toUtc();

  Map<String, Object?> object(String key) => asObject(this[key]);

  /// The objects of a list; everything else in it is left out.
  List<Map<String, Object?>> objects(String key) => [
    if (this[key] case final List<Object?> list)
      for (final item in list)
        if (item is Map<String, Object?>) item,
  ];

  List<String> texts(String key) => [
    if (this[key] case final List<Object?> list)
      for (final item in list)
        if (item is String && item.trim().isNotEmpty) item.trim(),
  ];
}

Map<String, Object?> asObject(Object? json) => json is Map<String, Object?> ? json : const {};

/// Lenient JSON readers. The feed is assembled from a third-party API, so a
/// field that is normally a number can arrive as a string, or be missing.
abstract final class Json {
  static String str(Object? v, [String fallback = '']) {
    if (v == null) return fallback;
    final s = v.toString();
    return s.isEmpty ? fallback : s;
  }

  static String? strOrNull(Object? v) {
    if (v == null) return null;
    final s = v.toString();
    return s.isEmpty ? null : s;
  }

  static int integer(Object? v, [int fallback = 0]) {
    if (v is int) return v;
    if (v is num) return v.round();
    if (v is String) return int.tryParse(v) ?? double.tryParse(v)?.round() ?? fallback;
    return fallback;
  }

  static int? intOrNull(Object? v) {
    if (v == null) return null;
    if (v is int) return v;
    if (v is num) return v.round();
    if (v is String) return int.tryParse(v) ?? double.tryParse(v)?.round();
    return null;
  }

  static bool boolean(Object? v, [bool fallback = false]) {
    if (v is bool) return v;
    if (v is num) return v != 0;
    if (v is String) return v == 'true' || v == '1';
    return fallback;
  }

  static Map<String, dynamic> map(Object? v) => v is Map ? v.map((k, val) => MapEntry(k.toString(), val)) : <String, dynamic>{};

  static Map<String, dynamic>? mapOrNull(Object? v) => v is Map ? map(v) : null;

  static List<T> list<T>(Object? v, T Function(Map<String, dynamic>) parse) {
    if (v is! List) return <T>[];
    final out = <T>[];
    for (final item in v) {
      if (item is Map) {
        try {
          out.add(parse(map(item)));
        } catch (_) {
          // Skip one malformed entry rather than losing the whole list.
        }
      }
    }
    return out;
  }
}

/// A failed backend call, carrying a message fit to show the user.
class ApiException implements Exception {
  const ApiException(this.message, {this.statusCode = 0, this.code, this.data});

  final String message;

  /// HTTP status, or 0 when the server could not be reached.
  final int statusCode;

  /// Machine-readable reason from the server, e.g. `DAILY_LIMIT_REACHED`.
  final String? code;

  /// The parsed error body (limit, used, resets_at…), when there is one.
  final Map<String, dynamic>? data;

  bool get isUnauthorized => statusCode == 401;
  bool get isNetwork => statusCode == 0;

  /// The daily watch limit is used up (429).
  bool get isDailyLimit => code == 'DAILY_LIMIT_REACHED';

  /// Watching is switched off for this viewer (limit 0).
  bool get isWatchBlocked => code == 'WATCH_BLOCKED';

  @override
  String toString() => message;
}

import 'json_utils.dart';

/// Maintenance mode, as the server reports it (`GET /api/maintenance`, the
/// socket's `maintenance` event, or a 503 `MAINTENANCE` answer). The website
/// gets exactly the same answer.
class MaintenanceInfo {
  const MaintenanceInfo({required this.enabled, this.message = '', this.endsAt, this.retryAfter});

  static const off = MaintenanceInfo(enabled: false);

  final bool enabled;
  final String message;

  /// Estimated return, in local time; null when the admin set none.
  final DateTime? endsAt;

  /// Seconds the server suggests waiting before asking again.
  final int? retryAfter;

  factory MaintenanceInfo.fromJson(Map<String, dynamic> j) {
    final ends = Json.strOrNull(j['ends_at']);
    return MaintenanceInfo(
      enabled: Json.boolean(j['enabled']),
      message: Json.str(j['message']),
      endsAt: ends == null ? null : DateTime.tryParse(ends)?.toLocal(),
      retryAfter: Json.intOrNull(j['retry_after']),
    );
  }
}

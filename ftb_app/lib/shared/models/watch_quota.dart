import 'json_utils.dart';

/// `GET /api/watch/quota` — how many matches this viewer may still open
/// today. Guests are counted per IP, accounts per user (website + app).
class WatchQuota {
  const WatchQuota({
    required this.role,
    required this.limit,
    required this.used,
    required this.remaining,
    required this.resetsAt,
    required this.watchedToday,
  });

  /// guest | user | superuser | admin
  final String role;

  /// -1 unlimited · 0 blocked · n matches per day.
  final int limit;
  final int used;

  /// Null when unlimited.
  final int? remaining;
  final DateTime? resetsAt;

  /// Matches already opened today — reopening them is free.
  final List<String> watchedToday;

  bool get unlimited => limit < 0;
  bool get blocked => limit == 0;
  bool get isGuest => role == 'guest';

  /// "2 of 3 matches left today".
  String get summary {
    if (unlimited) return 'Unlimited matches';
    if (blocked) return isGuest ? 'Sign in to watch matches' : 'Watching is not available';
    final left = (limit - used).clamp(0, limit);
    return '$left of $limit ${limit == 1 ? 'match' : 'matches'} left today';
  }

  factory WatchQuota.fromJson(Map<String, dynamic> j) => WatchQuota(
        role: Json.str(j['role'], 'guest'),
        limit: Json.integer(j['limit'], 1),
        used: Json.integer(j['used']),
        remaining: Json.intOrNull(j['remaining']),
        resetsAt: DateTime.tryParse(Json.str(j['resets_at']))?.toLocal(),
        watchedToday: (j['watched_today'] is List) ? (j['watched_today'] as List).map((e) => e.toString()).toList() : const [],
      );
}

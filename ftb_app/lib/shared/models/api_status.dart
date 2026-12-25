import 'json_utils.dart';

/// Health of the fixtures feed, as `/api/status` and the socket report it.
class ApiStatus {
  const ApiStatus({
    required this.hasRapidApiKey,
    required this.mode,
    required this.liveMatchesCount,
    required this.totalMatchesCount,
    this.feedUpdatedAt,
    this.upstreamError,
    this.serverTime,
  });

  final bool hasRapidApiKey;

  /// 'rapidapi-connected' | 'no-api-key'
  final String mode;
  final int liveMatchesCount;
  final int totalMatchesCount;

  /// When the feed was last fetched successfully (null before the first success).
  final DateTime? feedUpdatedAt;

  /// Set while the feed is served from cache because upstream is failing.
  final String? upstreamError;
  final DateTime? serverTime;

  bool get healthy => hasRapidApiKey && upstreamError == null;

  factory ApiStatus.fromJson(Map<String, dynamic> j) => ApiStatus(
        // Newer servers send `available`; `hasRapidApiKey` is the legacy name.
        hasRapidApiKey: Json.boolean(j['available'] ?? j['hasRapidApiKey']),
        mode: Json.str(j['mode']),
        liveMatchesCount: Json.integer(j['liveMatchesCount']),
        totalMatchesCount: Json.integer(j['totalMatchesCount']),
        feedUpdatedAt: DateTime.tryParse(Json.str(j['feedUpdatedAt']))?.toLocal(),
        upstreamError: Json.strOrNull(j['upstreamError']),
        serverTime: DateTime.tryParse(Json.str(j['serverTime']))?.toLocal(),
      );
}

import 'json_utils.dart';

/// One playable stream for a match (a "server" in the player's picker).
class StreamLink {
  const StreamLink({
    required this.id,
    required this.name,
    required this.server,
    required this.quality,
    required this.language,
    required this.url,
    required this.isHls,
    required this.status,
    this.bitrate,
    this.embedUrl,
    this.headers = const {},
    this.streamType,
  });

  final String id;
  final String name;
  final String server;

  /// '4K' | '1080p' | '720p' | 'Auto'
  final String quality;
  final String language;
  final String url;
  final bool isHls;

  /// 'online' | 'standby'
  final String status;
  final String? bitrate;

  /// The page the playlist was unwrapped from, for "open externally".
  final String? embedUrl;

  /// Request headers the CDN expects (Referer, Origin, User-Agent…), as
  /// supplied by the fixtures API. Sent with every playlist/segment request.
  final Map<String, String> headers;

  /// Upstream server type: 'direct' | 'referer' | 'drm' (null when unknown).
  final String? streamType;

  /// DRM-protected streams cannot be played by the in-app player.
  bool get isDrm => streamType == 'drm';

  factory StreamLink.fromJson(Map<String, dynamic> j) => StreamLink(
        id: Json.str(j['id']),
        name: Json.str(j['name']),
        server: Json.str(j['server']),
        quality: Json.str(j['quality'], 'Auto'),
        language: Json.str(j['language']),
        url: Json.str(j['url']),
        isHls: Json.boolean(j['isHls'], true),
        status: Json.str(j['status'], 'online'),
        bitrate: Json.strOrNull(j['bitrate']),
        embedUrl: Json.strOrNull(j['embedUrl']),
        headers: {
          for (final e in Json.map(j['headers']).entries)
            if (e.value is String) e.key: e.value as String,
        },
        streamType: Json.strOrNull(j['streamType'])?.toLowerCase(),
      );
}

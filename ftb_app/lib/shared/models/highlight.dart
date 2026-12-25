import 'json_utils.dart';

/// A match highlight from `GET /api/highlights` — the server gathers the last
/// seven days from official league and broadcaster channels on YouTube.
class Highlight {
  const Highlight({
    required this.id,
    required this.title,
    required this.competition,
    required this.logo,
    required this.channel,
    required this.thumbnail,
    required this.thumbnailFallback,
    required this.url,
    this.publishedAt,
  });

  final String id;
  final String title;
  final String competition;

  /// The competition's logo; empty when there is none.
  final String logo;
  final String channel;

  /// 1280×720 — not every video has one, so fall back to [thumbnailFallback].
  final String thumbnail;
  final String thumbnailFallback;

  /// The video's YouTube page. Never opened: highlights play in the app
  /// (HighlightPlayerScreen), by [id].
  final String url;
  final DateTime? publishedAt;

  factory Highlight.fromJson(Map<String, dynamic> j) => Highlight(
        id: Json.str(j['id']),
        title: Json.str(j['title']),
        competition: Json.str(j['competition'], 'Football'),
        logo: Json.str(j['logo']),
        channel: Json.str(j['channel']),
        thumbnail: Json.str(j['thumbnail']),
        thumbnailFallback: Json.str(j['thumbnailFallback']),
        url: Json.str(j['url']),
        publishedAt: DateTime.tryParse(Json.str(j['publishedAt']))?.toLocal(),
      );
}

/// The week's highlights, newest first, and the competitions they cover.
class HighlightFeed {
  const HighlightFeed({required this.competitions, required this.items});

  final List<String> competitions;
  final List<Highlight> items;

  factory HighlightFeed.fromJson(Map<String, dynamic> j) => HighlightFeed(
        competitions: [for (final c in (j['competitions'] is List ? j['competitions'] as List : const [])) Json.str(c)]
          ..removeWhere((c) => c.isEmpty),
        items: Json.list(j['items'], Highlight.fromJson).where((h) => h.id.isNotEmpty).toList(),
      );
}

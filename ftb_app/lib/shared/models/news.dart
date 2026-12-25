import 'json_utils.dart';

/// A story from `GET /api/news` — the server gathers them from public RSS
/// feeds. It is read on the app's own story page; [body] is its excerpt and
/// [url] the original article.
class NewsItem {
  const NewsItem({
    required this.id,
    required this.title,
    required this.summary,
    this.body = '',
    required this.url,
    required this.source,
    this.image,
    this.publishedAt,
  });

  final String id;
  final String title;
  final String summary;

  /// An excerpt of the story (its opening paragraphs): plain paragraphs separated by a blank line.
  final String body;
  final String url;
  final String? image;
  final String source;
  final DateTime? publishedAt;

  factory NewsItem.fromJson(Map<String, dynamic> j) => NewsItem(
        id: Json.str(j['id'], Json.str(j['url'])),
        title: Json.str(j['title']),
        summary: Json.str(j['summary']),
        body: Json.str(j['body']),
        url: Json.str(j['url']),
        image: Json.strOrNull(j['image']),
        source: Json.str(j['source'], 'News'),
        publishedAt: DateTime.tryParse(Json.str(j['publishedAt']))?.toLocal(),
      );
}

/// The headlines, newest first, and the sources they came from.
class NewsFeed {
  const NewsFeed({required this.sources, required this.items});

  final List<String> sources;
  final List<NewsItem> items;

  factory NewsFeed.fromJson(Map<String, dynamic> j) => NewsFeed(
        sources: [for (final s in (j['sources'] is List ? j['sources'] as List : const [])) Json.str(s)]..removeWhere((s) => s.isEmpty),
        items: Json.list(j['items'], NewsItem.fromJson).where((n) => n.title.isNotEmpty && n.url.isNotEmpty).toList(),
      );
}

/// Route arguments for the story page: the story and the list it came from.
class NewsStoryArgs {
  const NewsStoryArgs(this.item, this.all);
  final NewsItem item;
  final List<NewsItem> all;
}

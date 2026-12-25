import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/network/goalstream_api.dart';
import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/date_format.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/app_card.dart';
import '../../shared/widgets/chip_bar.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/search_field.dart';
import '../../shared/widgets/skeleton.dart';

/// Football news — headlines the server gathers from public RSS feeds (BBC
/// Sport, The Guardian, ESPN, Sky Sports by default). A tap opens the story
/// on the app's own story page, which links on to the original article.
/// Mirrors the website's /news.
class NewsScreen extends StatefulWidget {
  const NewsScreen({super.key});

  @override
  State<NewsScreen> createState() => _NewsScreenState();
}

class _NewsScreenState extends State<NewsScreen> {
  final TextEditingController _search = TextEditingController();
  NewsFeed? _feed;
  bool _loading = true;
  bool _failed = false;
  String? _source;
  String _q = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final feed = await context.read<GoalStreamApi>().news();
      if (!mounted) return;
      setState(() {
        _feed = feed;
        _failed = false;
      });
    } catch (_) {
      if (mounted) setState(() => _failed = true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _open(NewsItem item) => AppNav.openNewsStory(context, item, _feed?.items ?? const []);

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final feed = _feed;
    final needle = _q.trim().toLowerCase();
    final items = (feed?.items ?? const <NewsItem>[])
        .where((n) =>
            (_source == null || n.source == _source) &&
            (needle.isEmpty || n.title.toLowerCase().contains(needle) || n.summary.toLowerCase().contains(needle)))
        .toList();
    // The lead story is the newest with a picture, unless the list is being searched.
    final leadIndex = needle.isEmpty ? items.indexWhere((n) => n.image != null) : -1;
    final lead = leadIndex >= 0 ? items[leadIndex] : null;
    final rest = [
      for (final (i, n) in items.indexed)
        if (i != leadIndex) n
    ];

    return DetailScaffold(
      title: 'Football news',
      subtitle: 'The latest headlines from around the game',
      body: RefreshIndicator.adaptive(
        color: gs.accent,
        backgroundColor: gs.surfaceRaised,
        onRefresh: _load,
        child: CustomScrollView(
          physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
          slivers: [
            if (feed != null && feed.items.isNotEmpty) ...[
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.md),
                  child: ChipBar<String?>(
                    items: [
                      const ChipItem(value: null, label: 'All'),
                      for (final s in feed.sources) ChipItem(value: s, label: s),
                    ],
                    selected: _source,
                    onSelected: (s) => setState(() => _source = s),
                  ),
                ),
              ),
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.md, AppSpacing.screen, AppSpacing.md),
                  child: SearchField(controller: _search, hint: 'Search headlines…', onChanged: (v) => setState(() => _q = v)),
                ),
              ),
            ],
            if (_loading && feed == null)
              const SliverToBoxAdapter(child: _NewsSkeleton())
            else if (_failed && feed == null)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.xl),
                  child: EmptyState(
                    icon: Icons.cloud_off_rounded,
                    title: 'News could not be loaded',
                    message: 'Check your connection and try again.',
                    primaryLabel: 'Try again',
                    onPrimary: _load,
                  ),
                ),
              )
            else if (feed != null && feed.items.isEmpty)
              const SliverToBoxAdapter(
                child: Padding(
                  padding: EdgeInsets.only(top: AppSpacing.xl),
                  child: EmptyState(
                    icon: Icons.newspaper_rounded,
                    title: 'No headlines right now',
                    message: 'Please check back in a few minutes.',
                  ),
                ),
              )
            else if (items.isEmpty)
              SliverToBoxAdapter(
                child: EmptyState(
                  icon: Icons.search_off_rounded,
                  title: 'No headlines match “${_q.trim()}”',
                  primaryLabel: 'Show all news',
                  onPrimary: () => setState(() {
                    _q = '';
                    _search.clear();
                    _source = null;
                  }),
                ),
              )
            else ...[
              if (lead != null) SliverToBoxAdapter(child: _LeadStory(item: lead, onTap: () => _open(lead))),
              SliverList.builder(
                itemCount: rest.length,
                itemBuilder: (_, i) => _StoryRow(item: rest[i], onTap: () => _open(rest[i])),
              ),
            ],
            SliverToBoxAdapter(child: SizedBox(height: AppSpacing.xxl + MediaQuery.paddingOf(context).bottom)),
          ],
        ),
      ),
    );
  }
}

/// "5 min ago", "3 h ago", "2 days ago", or a date for anything older.
String newsAgo(DateTime? d) {
  if (d == null) return '';
  final mins = DateTime.now().difference(d).inMinutes;
  if (mins < 1) return 'just now';
  if (mins < 60) return '$mins min ago';
  final h = mins ~/ 60;
  if (h < 24) return '$h h ago';
  final days = h ~/ 24;
  if (days < 7) return '$days ${days == 1 ? 'day' : 'days'} ago';
  return DateFmt.shortDate(d);
}

class NewsMeta extends StatelessWidget {
  const NewsMeta({super.key, required this.item});
  final NewsItem item;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final when = newsAgo(item.publishedAt);
    return Text.rich(
      TextSpan(children: [
        TextSpan(text: item.source, style: gs.caption.copyWith(color: gs.accentStrong, fontWeight: FontWeight.w800)),
        if (when.isNotEmpty) TextSpan(text: '  ·  $when', style: gs.caption),
      ]),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
    );
  }
}

/// The story's picture, or a quiet placeholder when it has none or it fails.
/// The server sends large pictures (1500–1900px); each is decoded at the
/// size it is shown on this screen, so it stays sharp without wasting memory.
class NewsPicture extends StatelessWidget {
  const NewsPicture({super.key, required this.url});
  final String? url;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final placeholder = Container(
      color: gs.surfaceRaised,
      alignment: Alignment.center,
      child: Icon(Icons.newspaper_rounded, color: gs.textFaint),
    );
    if (url == null) return placeholder;
    return LayoutBuilder(builder: (context, box) {
      final width = box.maxWidth.isFinite ? (box.maxWidth * MediaQuery.devicePixelRatioOf(context)).round() : null;
      return Image.network(
        url!,
        fit: BoxFit.cover,
        cacheWidth: width,
        filterQuality: FilterQuality.high,
        errorBuilder: (_, __, ___) => placeholder,
        frameBuilder: (_, child, frame, sync) => sync
            ? child
            : AnimatedOpacity(opacity: frame == null ? 0 : 1, duration: AppMotion.normal, child: child),
        loadingBuilder: (_, child, progress) => progress == null ? child : placeholder,
      );
    });
  }
}

class _LeadStory extends StatelessWidget {
  const _LeadStory({required this.item, required this.onTap});
  final NewsItem item;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return AppCard(
      margin: const EdgeInsets.fromLTRB(AppSpacing.screen, 0, AppSpacing.screen, AppSpacing.md),
      padding: EdgeInsets.zero,
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ClipRRect(
            borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadii.md)),
            child: AspectRatio(aspectRatio: 16 / 9, child: NewsPicture(url: item.image)),
          ),
          Padding(
            padding: AppSpacing.cardPadding,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                NewsMeta(item: item),
                AppSpacing.gapSm,
                Text(item.title, style: gs.subtitle.copyWith(fontWeight: FontWeight.w800, height: 1.25)),
                if (item.summary.isNotEmpty) ...[
                  AppSpacing.gapSm,
                  Text(item.summary, maxLines: 4, overflow: TextOverflow.ellipsis, style: gs.bodySmall),
                ],
                AppSpacing.gapMd,
                Row(
                  children: [
                    Text('Read story', style: gs.label.copyWith(color: gs.accentStrong, fontSize: 12)),
                    const SizedBox(width: 2),
                    Icon(Icons.chevron_right_rounded, size: 16, color: gs.accentStrong),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _StoryRow extends StatelessWidget {
  const _StoryRow({required this.item, required this.onTap});
  final NewsItem item;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return AppCard(
      margin: const EdgeInsets.fromLTRB(AppSpacing.screen, 0, AppSpacing.screen, AppSpacing.sm),
      padding: const EdgeInsets.all(AppSpacing.md),
      onTap: onTap,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                NewsMeta(item: item),
                const SizedBox(height: 6),
                Text(item.title,
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                    style: gs.bodySmall.copyWith(color: gs.textPrimary, fontWeight: FontWeight.w700, height: 1.3)),
              ],
            ),
          ),
          AppSpacing.gapMd,
          ClipRRect(
            borderRadius: AppRadii.smAll,
            child: SizedBox(width: 96, height: 64, child: NewsPicture(url: item.image)),
          ),
        ],
      ),
    );
  }
}

class _NewsSkeleton extends StatelessWidget {
  const _NewsSkeleton();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.lg, AppSpacing.screen, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const AspectRatio(aspectRatio: 16 / 9, child: Skeleton(height: double.infinity, radius: AppRadii.mdAll)),
          AppSpacing.gapMd,
          const Skeleton(width: 120, height: 10),
          AppSpacing.gapSm,
          const Skeleton(height: 18),
          AppSpacing.gapXl,
          for (var i = 0; i < 5; i++) ...[
            const Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Skeleton(width: 90, height: 10),
                      SizedBox(height: 8),
                      Skeleton(height: 14),
                      SizedBox(height: 6),
                      Skeleton(width: 160, height: 14)
                    ],
                  ),
                ),
                SizedBox(width: AppSpacing.md),
                Skeleton(width: 96, height: 64),
              ],
            ),
            AppSpacing.gapLg,
          ],
        ],
      ),
    );
  }
}

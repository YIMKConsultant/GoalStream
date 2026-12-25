import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/network/goalstream_api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/date_format.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/app_card.dart';
import '../../shared/widgets/chip_bar.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/search_field.dart';
import '../../shared/widgets/skeleton.dart';
import '../news/news_screen.dart' show newsAgo;
import 'highlight_player_screen.dart';
import 'highlight_widgets.dart';

/// Match highlights from the last seven days, gathered by the server from the
/// official league and broadcaster channels on YouTube — grouped by day,
/// newest first, filterable by competition. A tap plays the video right here
/// in the app (HighlightPlayerScreen) — never in the YouTube app — with the
/// rest of the list as "Up next". Mirrors the website's /highlights.
class HighlightsScreen extends StatefulWidget {
  const HighlightsScreen({super.key});

  @override
  State<HighlightsScreen> createState() => _HighlightsScreenState();
}

class _HighlightsScreenState extends State<HighlightsScreen> {
  final TextEditingController _search = TextEditingController();
  HighlightFeed? _feed;
  bool _loading = true;
  bool _failed = false;
  String? _competition;
  String _q = '';

  /// Videos that failed to play this visit, dropped from the list.
  final Set<String> _unplayable = {};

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
      final feed = await context.read<GoalStreamApi>().highlights();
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

  Future<void> _play(List<Highlight> list, int index) async {
    final unplayable = <String>{};
    await HighlightPlayerScreen.open(context, list, index, onUnplayable: unplayable.add);
    if (mounted && unplayable.isNotEmpty) setState(() => _unplayable.addAll(unplayable));
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final feed = _feed;
    final needle = _q.trim().toLowerCase();
    final items = (feed?.items ?? const <Highlight>[])
        .where((h) =>
            !_unplayable.contains(h.id) &&
            (_competition == null || h.competition == _competition) &&
            (needle.isEmpty || h.title.toLowerCase().contains(needle) || h.competition.toLowerCase().contains(needle)))
        .toList();

    // Competitions with the most highlights first; each chip carries its logo.
    final counts = <String, int>{};
    final logos = <String, String>{};
    for (final h in feed?.items ?? const <Highlight>[]) {
      counts[h.competition] = (counts[h.competition] ?? 0) + 1;
      logos[h.competition] = h.logo;
    }
    final competitions = counts.keys.toList()..sort((a, b) => counts[b]!.compareTo(counts[a]!));

    final rows = <Widget>[];
    String? day;
    for (final (i, h) in items.indexed) {
      final label = DateFmt.dayLabel(h.publishedAt);
      if (label != day) {
        day = label;
        rows.add(Padding(
          padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.lg, AppSpacing.screen, AppSpacing.sm),
          child: Text(label.toUpperCase(), style: gs.overline.copyWith(color: gs.textMuted, fontWeight: FontWeight.w800, letterSpacing: 1)),
        ));
      }
      rows.add(_HighlightCard(item: h, onTap: () => _play(items, i)));
    }

    return DetailScaffold(
      title: 'Match highlights',
      subtitle: 'The last seven days, from the official channels',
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
                      for (final c in competitions)
                        ChipItem(value: c, label: c, count: counts[c], leading: CompetitionBadge(logo: logos[c] ?? '', size: 16)),
                    ],
                    selected: _competition,
                    onSelected: (c) => setState(() => _competition = c),
                  ),
                ),
              ),
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.md, AppSpacing.screen, 0),
                  child: SearchField(controller: _search, hint: 'Search teams…', onChanged: (v) => setState(() => _q = v)),
                ),
              ),
            ],
            if (_loading && feed == null)
              const SliverToBoxAdapter(child: _HighlightsSkeleton())
            else if (_failed && feed == null)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.xl),
                  child: EmptyState(
                    icon: Icons.cloud_off_rounded,
                    title: 'Highlights could not be loaded',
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
                    icon: Icons.smart_display_outlined,
                    title: 'No highlights yet',
                    message: 'They appear here shortly after each match ends.',
                  ),
                ),
              )
            else if (items.isEmpty)
              SliverToBoxAdapter(
                child: EmptyState(
                  icon: Icons.search_off_rounded,
                  title: 'No highlights match “${_q.trim()}”',
                  primaryLabel: 'Show all highlights',
                  onPrimary: () => setState(() {
                    _q = '';
                    _search.clear();
                    _competition = null;
                  }),
                ),
              )
            else
              SliverList.list(children: rows),
            SliverToBoxAdapter(child: SizedBox(height: AppSpacing.xxl + MediaQuery.paddingOf(context).bottom)),
          ],
        ),
      ),
    );
  }
}

class _HighlightCard extends StatelessWidget {
  const _HighlightCard({required this.item, required this.onTap});
  final Highlight item;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final when = newsAgo(item.publishedAt);
    return AppCard(
      margin: const EdgeInsets.fromLTRB(AppSpacing.screen, 0, AppSpacing.screen, AppSpacing.md),
      padding: EdgeInsets.zero,
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ClipRRect(
            borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadii.md)),
            child: AspectRatio(
              aspectRatio: 16 / 9,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  HighlightThumbnail(item: item),
                  const DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.bottomCenter,
                        end: Alignment.center,
                        colors: [Color(0x99000000), Colors.transparent],
                      ),
                    ),
                  ),
                  Center(
                    child: Container(
                      width: 52,
                      height: 52,
                      decoration: BoxDecoration(
                        color: Colors.black.withValues(alpha: 0.55),
                        shape: BoxShape.circle,
                        border: Border.all(color: Colors.white38),
                      ),
                      child: const Icon(Icons.play_arrow_rounded, color: Colors.white, size: 32),
                    ),
                  ),
                  Positioned(
                    left: AppSpacing.sm,
                    bottom: AppSpacing.sm,
                    child: Container(
                      padding: const EdgeInsets.fromLTRB(4, 3, 8, 3),
                      decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.6), borderRadius: AppRadii.smAll),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          CompetitionBadge(logo: item.logo),
                          const SizedBox(width: 6),
                          Text(item.competition, style: gs.caption.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          Padding(
            padding: AppSpacing.cardPadding,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(item.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: gs.bodySmall.copyWith(color: gs.textPrimary, fontWeight: FontWeight.w700, height: 1.3)),
                const SizedBox(height: 6),
                Text.rich(
                  TextSpan(children: [
                    TextSpan(text: item.channel, style: gs.caption.copyWith(color: gs.textSecondary, fontWeight: FontWeight.w700)),
                    if (when.isNotEmpty) TextSpan(text: '  ·  $when', style: gs.caption),
                  ]),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _HighlightsSkeleton extends StatelessWidget {
  const _HighlightsSkeleton();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.lg, AppSpacing.screen, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Skeleton(width: 90, height: 10),
          AppSpacing.gapMd,
          for (var i = 0; i < 3; i++) ...[
            const AspectRatio(aspectRatio: 16 / 9, child: Skeleton(height: double.infinity, radius: AppRadii.mdAll)),
            AppSpacing.gapSm,
            const Skeleton(height: 14),
            const SizedBox(height: 6),
            const Skeleton(width: 140, height: 10),
            AppSpacing.gapLg,
          ],
        ],
      ),
    );
  }
}

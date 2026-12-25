import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/date_format.dart';
import '../../core/utils/match_utils.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/ad_slot.dart';
import '../../shared/widgets/chip_bar.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/gs_refresh.dart';
import '../../shared/widgets/league_badge.dart';
import '../../shared/widgets/league_section.dart';
import '../../shared/widgets/screen_title.dart';
import '../../shared/widgets/search_field.dart';
import '../../shared/widgets/skeleton.dart';
import '../feed/feed_controller.dart';

/// Every scheduled fixture in every competition, grouped by day and then by
/// league, with competition chips and a text filter.
class UpcomingScreen extends StatefulWidget {
  const UpcomingScreen({super.key, required this.leagueFilter});

  /// Set by other screens ("Schedule" on a league) to pre-select a league.
  final ValueNotifier<String?> leagueFilter;

  @override
  State<UpcomingScreen> createState() => _UpcomingScreenState();
}

class _UpcomingScreenState extends State<UpcomingScreen> {
  static const _all = '__all__';
  String _league = _all;
  String _query = '';
  final TextEditingController _search = TextEditingController();

  @override
  void initState() {
    super.initState();
    _league = widget.leagueFilter.value ?? _all;
    widget.leagueFilter.addListener(_onExternalFilter);
  }

  @override
  void dispose() {
    widget.leagueFilter.removeListener(_onExternalFilter);
    _search.dispose();
    super.dispose();
  }

  void _onExternalFilter() {
    final v = widget.leagueFilter.value;
    if (v != null) setState(() => _league = v);
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final feed = context.watch<FeedController>();
    final upcoming = feed.upcoming;

    final chips = feed.leagues.where((l) => l.upcomingMatches > 0).toList()
      ..sort((a, b) {
        final byCount = b.upcomingMatches.compareTo(a.upcomingMatches);
        return byCount != 0 ? byCount : a.name.compareTo(b.name);
      });

    var filtered = upcoming;
    if (_league != _all) {
      filtered = filtered.where((m) => m.league.id == _league || m.league.code.toLowerCase() == _league.toLowerCase()).toList();
    }
    if (_query.trim().isNotEmpty) {
      filtered = filtered.where((m) => m.matchesQuery(_query.trim())).toList();
    }
    final days = [
      for (final d in MatchUtils.groupByDay(filtered)) (day: d, groups: MatchUtils.groupByLeague(d.matches)),
    ];
    // An in-list ad after roughly every 8 fixtures, between league blocks.
    final cadence = AdCadence();
    final adAfter = [
      for (final d in days) [for (final g in d.groups) cadence.after(g.value.length)],
    ];
    League? selected;
    for (final l in chips) {
      if (l.id == _league) selected = l;
    }

    return FeedRefresh(
      child: CustomScrollView(
        physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
        slivers: [
          SliverToBoxAdapter(
            child: ScreenTitle(
              lead: 'Upcoming',
              accent: 'fixtures',
              subtitle: feed.loading
                  ? 'Loading the fixture list…'
                  : '${upcoming.length} scheduled ${upcoming.length == 1 ? 'match' : 'matches'} across ${chips.length} competitions',
            ),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.lg, AppSpacing.screen, AppSpacing.md),
              child: SearchField(
                controller: _search,
                hint: 'Filter by team, league or country…',
                onChanged: (v) => setState(() => _query = v),
              ),
            ),
          ),
          if (chips.isNotEmpty)
            SliverToBoxAdapter(
              child: ChipBar<String>(
                selected: _league,
                onSelected: (v) => setState(() => _league = (v == _league && v != _all) ? _all : v),
                items: [
                  ChipItem(
                      value: _all,
                      label: 'All leagues',
                      count: upcoming.length,
                      leading: Icon(Icons.emoji_events_rounded, size: 14, color: gs.accent)),
                  for (final l in chips)
                    ChipItem(
                      value: l.id,
                      label: l.name,
                      count: l.upcomingMatches,
                      leading: LeagueBadge(logo: l.logo, country: l.country, size: LeagueBadgeSize.sm),
                    ),
                ],
              ),
            ),
          if (selected != null) SliverToBoxAdapter(child: _SelectedLeague(league: selected, onClear: () => setState(() => _league = _all))),
          const SliverToBoxAdapter(child: SizedBox(height: AppSpacing.md)),
          if (feed.loading)
            const SliverToBoxAdapter(child: MatchListSkeleton(count: 8))
          else if (days.isEmpty)
            SliverToBoxAdapter(
              child: EmptyState(
                icon: Icons.event_busy_rounded,
                title: upcoming.isEmpty ? 'No upcoming fixtures in the feed' : 'Nothing matches that filter',
                message: upcoming.isEmpty
                    ? 'New fixtures are pushed here as soon as they are scheduled.'
                    : 'Try another competition, or clear the search.',
                primaryLabel: (_league != _all || _query.isNotEmpty) ? 'Show every league' : null,
                onPrimary: () => setState(() {
                  _league = _all;
                  _query = '';
                  _search.clear();
                }),
              ),
            )
          else
            for (final (di, d) in days.indexed) ...[
              SliverPersistentHeader(pinned: true, delegate: _DayHeader(day: d.day, background: gs.background)),
              SliverList.builder(
                itemCount: d.groups.length,
                itemBuilder: (_, i) {
                  final g = d.groups[i];
                  return WithListAd(
                    slot: adAfter[di][i],
                    child: LeagueSection(
                      league: g.key,
                      matches: g.value,
                      note: '${g.value.length} ${g.value.length == 1 ? 'match' : 'matches'}',
                    ),
                  );
                },
              ),
            ],
          const SliverToBoxAdapter(child: SizedBox(height: AppSpacing.bottomSafe)),
        ],
      ),
    );
  }
}

class _SelectedLeague extends StatelessWidget {
  const _SelectedLeague({required this.league, required this.onClear});
  final League league;
  final VoidCallback onClear;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Container(
      margin: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.md, AppSpacing.screen, 0),
      padding: const EdgeInsets.fromLTRB(AppSpacing.md, AppSpacing.md, AppSpacing.xs, AppSpacing.md),
      decoration: BoxDecoration(
        gradient: gs.trailSoft,
        borderRadius: AppRadii.mdAll,
        border: Border.all(color: gs.accent.withValues(alpha: 0.25)),
      ),
      child: Row(
        children: [
          LeagueBadge(logo: league.logo, country: league.country),
          AppSpacing.gapMd,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(league.name, style: gs.subtitle, maxLines: 1, overflow: TextOverflow.ellipsis),
                Text.rich(
                  TextSpan(children: [
                    TextSpan(text: '${league.country} · ${league.upcomingMatches} upcoming'),
                    if (league.liveMatches > 0)
                      TextSpan(text: ' · ${league.liveMatches} live', style: TextStyle(color: gs.liveSoft, fontWeight: FontWeight.w700)),
                  ]),
                  style: gs.caption.copyWith(color: gs.textSecondary),
                ),
              ],
            ),
          ),
          IconButton(
            tooltip: 'League page',
            onPressed: () => AppNav.openLeague(context, league.id),
            icon: const Icon(Icons.open_in_new_rounded, size: AppSizes.iconMd),
          ),
          IconButton(tooltip: 'Show all', onPressed: onClear, icon: const Icon(Icons.close_rounded, size: AppSizes.iconMd)),
        ],
      ),
    );
  }
}

/// Sticky day label ("Tomorrow · 12 matches · from 13:30").
class _DayHeader extends SliverPersistentHeaderDelegate {
  _DayHeader({required this.day, required this.background});

  final DayGroup day;
  final Color background;

  static const double _height = 48;

  @override
  double get minExtent => _height;
  @override
  double get maxExtent => _height;

  @override
  Widget build(BuildContext context, double shrinkOffset, bool overlapsContent) {
    final gs = context.gs;
    final n = day.matches.length;
    return Container(
      color: background.withValues(alpha: 0.96),
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.screen),
      alignment: Alignment.centerLeft,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.baseline,
        textBaseline: TextBaseline.alphabetic,
        children: [
          Text(day.label, style: gs.title),
          AppSpacing.gapMd,
          Flexible(
            child: Text(
              '$n ${n == 1 ? 'match' : 'matches'} · from ${DateFmt.time(day.matches.first.startTime)}',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: gs.caption,
            ),
          ),
        ],
      ),
    );
  }

  @override
  bool shouldRebuild(_DayHeader old) => old.day != day || old.background != background;
}

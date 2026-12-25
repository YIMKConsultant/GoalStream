import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/theme/app_theme.dart';
import '../../core/utils/match_utils.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/fixture_sections.dart';
import '../../shared/widgets/league_badge.dart';
import '../../shared/widgets/skeleton.dart';
import '../feed/feed_controller.dart';

/// One competition: header, then All / Upcoming / Results — swipe between them.
class LeagueDetailScreen extends StatelessWidget {
  const LeagueDetailScreen({super.key, required this.leagueId});

  final String leagueId;

  @override
  Widget build(BuildContext context) {
    final feed = context.watch<FeedController>();
    final meta = feed.leagueById(leagueId);
    final id = meta?.id ?? leagueId;
    final all = feed.matchesForLeague(id);
    final live = MatchUtils.live(all);
    final upcoming = MatchUtils.upcoming(all);
    final results = MatchUtils.finished(all);
    final name = meta?.name ?? (all.isNotEmpty ? all.first.league.name : 'Competition');

    const emptyAll = EmptyState(
      icon: Icons.event_busy_rounded,
      title: 'No matches for this competition',
      message: 'Nothing is in the feed for it right now. Competitions appear as soon as a fixture is scheduled.',
    );

    return DefaultTabController(
      length: 3,
      child: DetailScaffold(
        title: name,
        subtitle: meta?.country,
        body: Column(
          children: [
            _Header(meta: meta, name: name, live: live.length, upcoming: upcoming.length, results: results.length),
            TabBar(
              tabs: [
                Tab(text: 'All  ${all.length}'),
                Tab(text: 'Upcoming  ${upcoming.length}'),
                Tab(text: 'Results  ${results.length}'),
              ],
            ),
            Expanded(
              child: feed.loading
                  ? const Padding(padding: EdgeInsets.only(top: AppSpacing.xl), child: MatchListSkeleton())
                  : TabBarView(
                      children: [
                        FixtureSections(
                          empty: emptyAll,
                          groups: [
                            FixtureGroup(title: 'Live', matches: live, kind: FixtureGroupKind.live),
                            FixtureGroup(title: 'Upcoming games', matches: upcoming, kind: FixtureGroupKind.upcoming),
                            FixtureGroup(title: 'Results', matches: results, kind: FixtureGroupKind.results),
                          ],
                        ),
                        FixtureSections(
                          empty: const EmptyState(
                            icon: Icons.event_busy_rounded,
                            title: 'No upcoming fixtures',
                            message: 'No upcoming fixtures for this competition in the feed.',
                          ),
                          groups: [
                            FixtureGroup(title: 'Live', matches: live, kind: FixtureGroupKind.live),
                            FixtureGroup(title: 'Upcoming games', matches: upcoming, kind: FixtureGroupKind.upcoming),
                          ],
                        ),
                        FixtureSections(
                          empty: const EmptyState(
                            icon: Icons.flag_outlined,
                            title: 'No results yet',
                            message: 'No results yet for this competition in the feed.',
                          ),
                          groups: [FixtureGroup(title: 'Results', matches: results, kind: FixtureGroupKind.results)],
                        ),
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header({required this.meta, required this.name, required this.live, required this.upcoming, required this.results});

  final League? meta;
  final String name;
  final int live;
  final int upcoming;
  final int results;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Padding(
      padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.sm, AppSpacing.screen, AppSpacing.md),
      child: Row(
        children: [
          LeagueBadge(logo: meta?.logo ?? '', country: meta?.country ?? '', size: LeagueBadgeSize.lg),
          AppSpacing.gapLg,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(name, maxLines: 2, overflow: TextOverflow.ellipsis, style: gs.headline.copyWith(fontSize: 20)),
                AppSpacing.gapXs,
                Text.rich(
                  TextSpan(children: [
                    if (meta != null && meta!.country.isNotEmpty) TextSpan(text: '${meta!.country} · '),
                    if (live > 0) TextSpan(text: '$live live · ', style: TextStyle(color: gs.liveSoft, fontWeight: FontWeight.w800)),
                    TextSpan(text: '$upcoming upcoming · $results results'),
                  ]),
                  style: gs.bodySmall.copyWith(color: gs.textMuted),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

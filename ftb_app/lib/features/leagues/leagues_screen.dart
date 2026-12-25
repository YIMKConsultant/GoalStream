import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/ad_slot.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/gs_refresh.dart';
import '../../shared/widgets/screen_title.dart';
import '../../shared/widgets/search_field.dart';
import '../../shared/widgets/skeleton.dart';
import '../feed/feed_controller.dart';
import '../shell/main_shell.dart';
import 'widgets/league_tile.dart';

/// Every competition the feed currently carries a fixture for, busiest first.
class LeaguesScreen extends StatefulWidget {
  const LeaguesScreen({super.key});

  @override
  State<LeaguesScreen> createState() => _LeaguesScreenState();
}

class _LeaguesScreenState extends State<LeaguesScreen> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final feed = context.watch<FeedController>();
    final shell = context.read<ShellNavigator>();
    final leagues = [...feed.leagues]..sort((a, b) {
        final live = b.liveMatches.compareTo(a.liveMatches);
        if (live != 0) return live;
        final up = b.upcomingMatches.compareTo(a.upcomingMatches);
        return up != 0 ? up : a.name.compareTo(b.name);
      });
    final needle = _q.trim().toLowerCase();
    final shown = needle.isEmpty ? leagues : leagues.where((l) => '${l.name} ${l.country} ${l.code}'.toLowerCase().contains(needle)).toList();
    final cadence = AdCadence();
    final adAfter = [for (var i = 0; i < shown.length; i++) cadence.after()];
    final live = leagues.fold<int>(0, (n, l) => n + l.liveMatches);
    final upcoming = leagues.fold<int>(0, (n, l) => n + l.upcomingMatches);

    return FeedRefresh(
      child: CustomScrollView(
        physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
        slivers: [
          SliverToBoxAdapter(
            child: ScreenTitle(
              lead: 'Leagues',
              subtitle: feed.loading ? 'Loading competitions…' : '${leagues.length} competitions with fixtures — $live live, $upcoming upcoming.',
            ),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.lg, AppSpacing.screen, AppSpacing.lg),
              child: SearchField(hint: 'Find a competition…', onChanged: (v) => setState(() => _q = v)),
            ),
          ),
          if (feed.loading)
            const SliverToBoxAdapter(child: MatchListSkeleton(count: 6))
          else if (shown.isEmpty)
            SliverToBoxAdapter(
              child: EmptyState(
                icon: Icons.emoji_events_outlined,
                title: feed.failed
                    ? 'Could not load the competitions'
                    : leagues.isEmpty
                        ? 'No competitions have fixtures'
                        : 'No competition matches that',
                message: feed.failed
                    ? 'The server did not answer. Pull down to try again.'
                    : leagues.isEmpty
                        ? 'The feed is empty right now.'
                        : 'Try a country or a shorter name.',
              ),
            )
          else
            SliverList.builder(
              itemCount: shown.length,
              itemBuilder: (_, i) => WithListAd(
                slot: adAfter[i],
                child: LeagueTile(
                  league: shown[i],
                  onOpen: () => AppNav.openLeague(context, shown[i].id),
                  onFixtures: () => shell.goTo(ShellTab.upcoming, leagueFilter: shown[i].id),
                ),
              ),
            ),
          const SliverToBoxAdapter(child: SizedBox(height: AppSpacing.bottomSafe)),
        ],
      ),
    );
  }
}

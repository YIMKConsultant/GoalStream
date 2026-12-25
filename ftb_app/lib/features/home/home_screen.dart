import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/match_utils.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/ad_slot.dart';
import '../../shared/widgets/count_pill.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/gs_refresh.dart';
import '../../shared/widgets/match_card.dart';
import '../../shared/widgets/match_rows_card.dart';
import '../../shared/widgets/section_header.dart';
import '../../shared/widgets/skeleton.dart';
import '../favorites/favorites_controller.dart';
import '../feed/feed_controller.dart';
import '../live/widgets/live_now_section.dart';
import '../shell/main_shell.dart';
import 'widgets/hero_match.dart';
import 'widgets/quick_links.dart';

/// Home: featured match, shortcuts, live now (playable inline),
/// the next kickoff in each competition, featured matches, recent results.
class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final feed = context.watch<FeedController>();
    final shell = context.read<ShellNavigator>();
    final favCount = context.select<FavoritesController, int>((c) => c.count);

    final live = feed.live;
    final upcoming = feed.upcoming;
    final hero = live.isNotEmpty ? live.first : (upcoming.isNotEmpty ? upcoming.first : null);
    final featured = [...live, ...upcoming].where((m) => m.id != hero?.id).take(2).toList();
    final nextByLeague = MatchUtils.nextPerLeague(upcoming);
    final recent = feed.finished.take(6).toList();

    return FeedRefresh(
      child: CustomScrollView(
        physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
        slivers: [
          const SliverToBoxAdapter(child: SizedBox(height: AppSpacing.md)),

          // Hero
          SliverToBoxAdapter(
            child: feed.loading
                ? const Padding(
                    padding: AppSpacing.screenPadding,
                    child: Skeleton(height: 250, radius: AppRadii.xlAll),
                  )
                : hero != null
                    ? HeroMatch(match: hero)
                    : EmptyState(
                        icon: Icons.event_busy_rounded,
                        title: 'No matches to feature right now',
                        message: 'Nothing is scheduled. Browse a league or check back later.',
                        primaryLabel: 'Browse leagues',
                        onPrimary: () => shell.goTo(ShellTab.leagues),
                      ),
          ),

          // Under the featured match. Collapses to nothing when no campaign runs.
          const SliverToBoxAdapter(
            child: AdSlot(
              placement: AdPlacement.homeTop,
              padding: EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.lg, AppSpacing.screen, 0),
            ),
          ),

          const SliverToBoxAdapter(child: SizedBox(height: AppSpacing.lg)),
          SliverToBoxAdapter(
            child: QuickLinks(links: [
              QuickLink(icon: Icons.shield_outlined, label: 'Teams', caption: '${feed.teams.length} clubs', onTap: () => AppNav.openTeams(context)),
              QuickLink(
                icon: Icons.star_rounded,
                label: 'Favorites',
                caption: favCount == 0 ? 'none yet' : '$favCount saved',
                color: gs.favorite,
                onTap: () => AppNav.openFavorites(context),
              ),
              QuickLink(
                icon: Icons.emoji_events_outlined,
                label: 'Leagues',
                caption: '${feed.leagues.length} total',
                onTap: () => shell.goTo(ShellTab.leagues),
              ),
            ]),
          ),
          const SliverToBoxAdapter(child: SizedBox(height: AppSpacing.sm)),
          SliverToBoxAdapter(
            child: QuickLinks(links: [
              QuickLink(
                icon: Icons.scoreboard_outlined,
                label: 'Live scores',
                caption: live.isEmpty ? 'all of today' : '${live.length} live now',
                color: gs.liveSoft,
                onTap: () => AppNav.openScores(context),
              ),
              QuickLink(icon: Icons.newspaper_rounded, label: 'News', caption: 'latest headlines', onTap: () => AppNav.openNews(context)),
              QuickLink(
                icon: Icons.smart_display_rounded,
                label: 'Highlights',
                caption: 'last 7 days',
                color: gs.danger,
                onTap: () => AppNav.openHighlights(context),
              ),
            ]),
          ),

          // Live now
          SliverToBoxAdapter(child: LiveNowSection(matches: live, onSeeAll: () => shell.goTo(ShellTab.live))),

          // Coming up — next kickoff per competition, as a swipeable rail
          if (feed.loading || nextByLeague.isNotEmpty) ...[
            SliverToBoxAdapter(
              child: SectionHeader(
                title: 'Coming up',
                icon: Icons.calendar_month_rounded,
                iconColor: gs.upcomingSoft,
                trailing: feed.loading ? null : CountPill('${upcoming.length} fixtures', tone: CountPillTone.upcoming),
                actionLabel: 'All',
                onAction: () => shell.goTo(ShellTab.upcoming),
                subtitle: 'The next kickoff in each competition.',
              ),
            ),
            SliverToBoxAdapter(
              child: SizedBox(
                height: 184,
                child: feed.loading
                    ? ListView.separated(
                        scrollDirection: Axis.horizontal,
                        padding: AppSpacing.screenPadding,
                        itemCount: 3,
                        separatorBuilder: (_, __) => AppSpacing.gapMd,
                        itemBuilder: (_, __) => const SizedBox(width: 280, child: MatchCardSkeleton()),
                      )
                    : ListView.separated(
                        scrollDirection: Axis.horizontal,
                        padding: AppSpacing.screenPadding,
                        itemCount: nextByLeague.length,
                        separatorBuilder: (_, __) => AppSpacing.gapMd,
                        itemBuilder: (_, i) => MatchCard(match: nextByLeague[i], width: 280),
                      ),
              ),
            ),
          ],

          // Between "Coming up" and "Featured matches".
          const SliverToBoxAdapter(
            child: AdSlot(
              placement: AdPlacement.homeMid,
              padding: EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.xl, AppSpacing.screen, 0),
            ),
          ),

          // Featured
          SliverToBoxAdapter(child: SectionHeader(title: 'Featured matches', icon: Icons.local_fire_department_rounded, iconColor: gs.warning)),
          if (feed.loading)
            const SliverToBoxAdapter(
              child: Padding(
                padding: AppSpacing.screenPadding,
                child: Column(children: [MatchCardSkeleton(), AppSpacing.gapMd, MatchCardSkeleton()]),
              ),
            )
          else if (featured.isEmpty)
            SliverToBoxAdapter(
              child: EmptyState(
                icon: Icons.sensors_rounded,
                title: 'Nothing else to feature',
                message: 'The fixture list is thin right now — try a league.',
                secondaryLabel: 'Leagues',
                onSecondary: () => shell.goTo(ShellTab.leagues),
              ),
            )
          else
            SliverPadding(
              padding: AppSpacing.screenPadding,
              sliver: SliverList.separated(
                itemCount: featured.length,
                separatorBuilder: (_, __) => AppSpacing.gapMd,
                itemBuilder: (_, i) => MatchCard(match: featured[i]),
              ),
            ),

          // Recent results
          if (recent.isNotEmpty) ...[
            SliverToBoxAdapter(
              child: SectionHeader(title: 'Recent results', icon: Icons.history_rounded, iconColor: gs.textSecondary),
            ),
            SliverToBoxAdapter(child: MatchRowsCard(matches: recent, showLeague: true)),
          ],

          const SliverToBoxAdapter(child: SizedBox(height: AppSpacing.bottomSafe)),
        ],
      ),
    );
  }
}

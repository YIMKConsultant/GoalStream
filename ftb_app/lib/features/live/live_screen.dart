import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/date_format.dart';
import '../../core/utils/match_utils.dart';
import '../../shared/widgets/ad_slot.dart';
import '../../shared/widgets/count_pill.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/gs_refresh.dart';
import '../../shared/widgets/app_card.dart';
import '../../shared/widgets/league_badge.dart';
import '../../shared/widgets/live_dot.dart';
import '../../shared/widgets/status_badge.dart';
import '../../shared/widgets/league_section.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/screen_title.dart';
import '../../shared/widgets/search_field.dart';
import '../../shared/widgets/section_header.dart';
import '../../shared/widgets/skeleton.dart';
import '../feed/feed_controller.dart';
import '../shell/main_shell.dart';
import 'widgets/live_now_section.dart';

/// Live Now. First the viewer picks a competition — every league with a match
/// in play, the most popular first — then sees all of that league's live
/// matches (watchable inline). Below the picker: everything kicking off later
/// today. Mirrors the website's `/live` and `/live?league=…`.
class LiveScreen extends StatefulWidget {
  const LiveScreen({super.key});

  @override
  State<LiveScreen> createState() => _LiveScreenState();
}

class _LiveScreenState extends State<LiveScreen> {
  final TextEditingController _search = TextEditingController();
  String _q = '';

  /// The league picked on the first step; null shows the picker.
  String? _leagueId;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  /// A league search matches the competition's name, country or code.
  bool _inLeague(Fixture m, String needle) =>
      needle.isEmpty || '${m.league.name} ${m.league.country} ${m.league.code}'.toLowerCase().contains(needle);

  void _clear() => setState(() {
        _q = '';
        _search.clear();
      });

  @override
  Widget build(BuildContext context) {
    final leagueId = _leagueId;
    if (leagueId != null) return _leagueView(context, leagueId);
    final gs = context.gs;
    final feed = context.watch<FeedController>();
    final shell = context.read<ShellNavigator>();
    final needle = _q.trim().toLowerCase();
    final allLive = feed.live;
    final allToday = feed.upcoming.where((m) => DateFmt.isToday(m.startTime)).toList();
    // feed.live is already most popular first, so each league's first match is its top one.
    final leagues = MatchUtils.groupByLeague(allLive).where((g) => _inLeague(g.value.first, needle)).toList();
    final today = allToday.where((m) => _inLeague(m, needle)).toList();
    final groups = MatchUtils.groupByLeague(today);
    final nothingOn = !feed.loading && allLive.isEmpty && allToday.isEmpty;
    final noMatch = !feed.loading && !nothingOn && leagues.isEmpty && today.isEmpty;
    // The later fixtures get an ad every 8 rows.
    final cadence = AdCadence();
    final todayAdAfter = [for (final g in groups) cadence.after(g.value.length)];

    return FeedRefresh(
      child: CustomScrollView(
        physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
        slivers: [
          const SliverToBoxAdapter(
            child: ScreenTitle(lead: 'Live', accent: 'Now', subtitle: 'Scores and minutes are pushed as they change.'),
          ),
          if (!nothingOn)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.lg, AppSpacing.screen, 0),
                child: SearchField(controller: _search, hint: 'Search leagues…', onChanged: (v) => setState(() => _q = v)),
              ),
            ),
          if (noMatch)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.only(top: AppSpacing.xl),
                child: EmptyState(
                  icon: Icons.search_off_rounded,
                  title: 'No league matches “${_q.trim()}”',
                  message: 'Nothing live or on today in a league with that name or country.',
                  primaryLabel: 'Show every league',
                  onPrimary: _clear,
                ),
              ),
            ),
          if (feed.loading)
            const SliverToBoxAdapter(
              child: Padding(padding: EdgeInsets.only(top: AppSpacing.xl), child: MatchListSkeleton(count: 5)),
            ),
          if (!feed.loading && leagues.isNotEmpty) ...[
            SliverToBoxAdapter(
              child: SectionHeader(
                title: 'Choose a league',
                leading: const LiveDot(size: 10),
                trailing: CountPill('${allLive.length} live', tone: CountPillTone.live),
                subtitle: 'Most popular first — pick one to see all its live matches.',
              ),
            ),
            SliverList.builder(
              itemCount: leagues.length,
              itemBuilder: (_, i) => _LeagueChoice(
                league: leagues[i].key,
                matches: leagues[i].value,
                onTap: () => setState(() => _leagueId = leagues[i].key.id),
              ),
            ),
          ],
          if (!feed.loading && today.isNotEmpty) ...[
            SliverToBoxAdapter(
              child: SectionHeader(
                title: 'On today',
                icon: Icons.schedule_rounded,
                iconColor: gs.upcomingSoft,
                trailing: CountPill('${today.length} ${today.length == 1 ? 'match' : 'matches'}', tone: CountPillTone.upcoming),
                subtitle: 'Kicking off later — open one and the stream appears around kickoff.',
              ),
            ),
            SliverList.builder(
              itemCount: groups.length,
              itemBuilder: (_, i) => WithListAd(
                slot: todayAdAfter[i],
                child: LeagueSection(
                  league: groups[i].key,
                  matches: groups[i].value,
                  note: 'from ${DateFmt.time(groups[i].value.first.startTime)}',
                ),
              ),
            ),
          ],
          if (nothingOn)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.only(top: AppSpacing.xl),
                child: EmptyState(
                  icon: Icons.tv_off_rounded,
                  title: 'Nothing is live right now',
                  message: 'No match is in play or scheduled for today. Every later fixture, in every league, is on the Upcoming tab.',
                  primaryLabel: 'Upcoming fixtures',
                  onPrimary: () => shell.goTo(ShellTab.upcoming),
                  secondaryLabel: 'Browse leagues',
                  onSecondary: () => shell.goTo(ShellTab.leagues),
                ),
              ),
            ),
          const SliverToBoxAdapter(child: SizedBox(height: AppSpacing.bottomSafe)),
        ],
      ),
    );
  }

  /// Step 2: every live match of one league, most popular first. Back (the
  /// button or the system back gesture) returns to the picker.
  Widget _leagueView(BuildContext context, String leagueId) {
    final gs = context.gs;
    final feed = context.watch<FeedController>();
    final matches = feed.live.where((m) => m.league.id == leagueId).toList();
    final league = matches.firstOrNull?.league ?? feed.matches.where((m) => m.league.id == leagueId).firstOrNull?.league;
    final name = league?.name ?? 'This league';
    void back() => setState(() => _leagueId = null);

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) back();
      },
      child: FeedRefresh(
        child: CustomScrollView(
          physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
          slivers: [
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(AppSpacing.sm, AppSpacing.sm, AppSpacing.screen, 0),
                child: Row(
                  children: [
                    IconButton(onPressed: back, icon: const Icon(Icons.arrow_back_rounded), tooltip: 'All live leagues'),
                    if (league != null) ...[
                      LeagueBadge(logo: league.logo, country: league.country),
                      AppSpacing.gapMd,
                    ],
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: gs.title.copyWith(fontWeight: FontWeight.w800)),
                          if (league != null && league.country.isNotEmpty) Text(league.country, style: gs.caption),
                        ],
                      ),
                    ),
                    if (league != null)
                      IconButton(
                        onPressed: () => AppNav.openLeague(context, leagueId),
                        icon: Icon(Icons.emoji_events_outlined, color: gs.accentStrong),
                        tooltip: 'League page',
                      ),
                  ],
                ),
              ),
            ),
            if (feed.loading)
              const SliverToBoxAdapter(
                child: Padding(padding: EdgeInsets.only(top: AppSpacing.xl), child: MatchListSkeleton(count: 4)),
              )
            else if (matches.isEmpty)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.xl),
                  child: EmptyState(
                    icon: Icons.tv_off_rounded,
                    title: 'No live matches in $name right now',
                    message: 'Its matches may have just finished. Pick another league that is live.',
                    primaryLabel: 'Choose a league',
                    onPrimary: back,
                  ),
                ),
              )
            else
              SliverToBoxAdapter(child: LiveNowSection(key: ValueKey(leagueId), matches: matches, title: 'Live matches')),
            const SliverToBoxAdapter(child: SizedBox(height: AppSpacing.bottomSafe)),
          ],
        ),
      ),
    );
  }
}

/// One competition on the picker: badge, name, live count and its top match.
class _LeagueChoice extends StatelessWidget {
  const _LeagueChoice({required this.league, required this.matches, required this.onTap});

  final MatchLeague league;
  final List<Fixture> matches;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final top = matches.first;
    return AppCard(
      margin: const EdgeInsets.fromLTRB(AppSpacing.screen, 0, AppSpacing.screen, AppSpacing.sm),
      padding: const EdgeInsets.all(AppSpacing.md),
      onTap: onTap,
      child: Row(
        children: [
          LeagueBadge(logo: league.logo, country: league.country),
          AppSpacing.gapMd,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Flexible(
                      child: Text(league.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: gs.label.copyWith(color: gs.textPrimary, fontWeight: FontWeight.w800, fontSize: 14)),
                    ),
                    AppSpacing.gapSm,
                    CountPill('${matches.length} live', tone: CountPillTone.live),
                  ],
                ),
                if (league.country.isNotEmpty) Text(league.country, maxLines: 1, overflow: TextOverflow.ellipsis, style: gs.caption),
                const SizedBox(height: 6),
                Row(
                  children: [
                    StatusBadge(match: top),
                    AppSpacing.gapSm,
                    Expanded(
                      child: Text(
                        '${top.homeTeam.name}  ${top.homeScoreText} – ${top.awayScoreText}  ${top.awayTeam.name}'
                        '${matches.length > 1 ? '   +${matches.length - 1}' : ''}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: gs.bodySmall,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          Icon(Icons.chevron_right_rounded, size: AppSizes.iconSm, color: gs.textFaint),
        ],
      ),
    );
  }
}

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/date_format.dart';
import '../../core/utils/match_utils.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/app_card.dart';
import '../../shared/widgets/chip_bar.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/favorite_button.dart';
import '../../shared/widgets/gs_refresh.dart';
import '../../shared/widgets/league_badge.dart';
import '../../shared/widgets/live_dot.dart';
import '../../shared/widgets/search_field.dart';
import '../../shared/widgets/skeleton.dart';
import '../../shared/widgets/team_crest.dart';
import '../feed/feed_controller.dart';

enum _Filter { all, live, finished, upcoming }

extension on _Filter {
  String get label => switch (this) {
        _Filter.all => 'All',
        _Filter.live => 'Live',
        _Filter.finished => 'Finished',
        _Filter.upcoming => 'Upcoming',
      };

  bool test(Fixture m) => switch (this) {
        _Filter.all => true,
        _Filter.live => m.isLive,
        _Filter.finished => m.isFinished,
        _Filter.upcoming => m.isUpcoming,
      };
}

/// Live scores — every fixture of one day as a compact scoreboard, split by
/// competition. The feed is pushed over the socket, so scores and minutes
/// move on their own. Watching lives on the Live tab; this is for following
/// results at a glance. Mirrors the website's /scores.
class ScoresScreen extends StatefulWidget {
  const ScoresScreen({super.key});

  @override
  State<ScoresScreen> createState() => _ScoresScreenState();
}

class _ScoresScreenState extends State<ScoresScreen> {
  final TextEditingController _search = TextEditingController();
  String _q = '';
  String? _day;
  _Filter _filter = _Filter.all;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  bool _inSearch(Fixture m, String needle) =>
      needle.isEmpty || '${m.homeTeam.name} ${m.awayTeam.name} ${m.league.name} ${m.league.country}'.toLowerCase().contains(needle);

  @override
  Widget build(BuildContext context) {
    final feed = context.watch<FeedController>();
    final needle = _q.trim().toLowerCase();

    // Every day the feed covers, in order (usually yesterday through the next few days).
    final days = <String, String>{};
    for (final m in MatchUtils.sortByKickoff(feed.matches)) {
      days.putIfAbsent(DateFmt.dayKey(m.startTime), () => DateFmt.dayLabel(m.startTime));
    }
    final keys = days.keys.toList()..sort();
    final today = DateFmt.dayKey(DateTime.now());
    // Today when it has fixtures, else the nearest later day, else the last one.
    final selected = _day != null && days.containsKey(_day)
        ? _day
        : days.containsKey(today)
            ? today
            : keys.where((k) => k.compareTo(today) > 0).firstOrNull ?? keys.lastOrNull;

    final ofDay = MatchUtils.sortByKickoff(
      feed.matches.where((m) => DateFmt.dayKey(m.startTime) == selected && _inSearch(m, needle)),
    );
    // Most popular first: live matches, then the busiest / biggest competitions;
    // leagues keep the order of their most popular match.
    final shown = MatchUtils.sortByPopularity(ofDay.where(_filter.test));
    final groups = MatchUtils.groupByLeague(shown);
    final liveTotal = feed.live.length;

    return DetailScaffold(
      title: 'Live scores',
      subtitle: liveTotal > 0 ? '$liveTotal in play · updated as they change' : 'Results and fixtures',
      body: FeedRefresh(
        child: CustomScrollView(
          physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
          slivers: [
            if (keys.isNotEmpty) ...[
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.md),
                  child: ChipBar<String>(
                    items: [for (final k in keys) ChipItem(value: k, label: days[k]!)],
                    selected: selected ?? '',
                    onSelected: (k) => setState(() => _day = k),
                  ),
                ),
              ),
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.sm),
                  child: ChipBar<_Filter>(
                    items: [
                      for (final f in _Filter.values)
                        ChipItem(
                          value: f,
                          label: f.label,
                          count: ofDay.where(f.test).length,
                          leading: f == _Filter.live && ofDay.any((m) => m.isLive) ? const LiveDot(size: 7) : null,
                        ),
                    ],
                    selected: _filter,
                    onSelected: (f) => setState(() => _filter = f),
                  ),
                ),
              ),
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.md, AppSpacing.screen, AppSpacing.md),
                  child: SearchField(controller: _search, hint: 'Team or league…', onChanged: (v) => setState(() => _q = v)),
                ),
              ),
            ],
            if (feed.loading)
              const SliverToBoxAdapter(
                child: Padding(padding: EdgeInsets.only(top: AppSpacing.lg), child: MatchListSkeleton(count: 6)),
              )
            else if (keys.isEmpty)
              const SliverToBoxAdapter(
                child: Padding(
                  padding: EdgeInsets.only(top: AppSpacing.xl),
                  child: EmptyState(
                    icon: Icons.event_busy_rounded,
                    title: 'No fixtures right now',
                    message: 'Scores appear here as soon as matches are scheduled.',
                  ),
                ),
              )
            else if (shown.isEmpty)
              SliverToBoxAdapter(
                child: EmptyState(
                  icon: Icons.search_off_rounded,
                  title: needle.isNotEmpty
                      ? 'Nothing matches “${_q.trim()}”'
                      : 'No ${_filter == _Filter.all ? '' : '${_filter.label.toLowerCase()} '}matches on this day',
                  primaryLabel: 'Show all',
                  onPrimary: () => setState(() {
                    _q = '';
                    _search.clear();
                    _filter = _Filter.all;
                  }),
                ),
              )
            else
              SliverList.builder(
                itemCount: groups.length,
                itemBuilder: (_, i) => _LeagueCard(league: groups[i].key, matches: groups[i].value),
              ),
            SliverToBoxAdapter(child: SizedBox(height: AppSpacing.xxl + MediaQuery.paddingOf(context).bottom)),
          ],
        ),
      ),
    );
  }
}

/// One competition: a tappable heading, then its scoreboard rows.
class _LeagueCard extends StatelessWidget {
  const _LeagueCard({required this.league, required this.matches});

  final MatchLeague league;
  final List<Fixture> matches;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final live = matches.where((m) => m.isLive).length;
    return AppCard(
      margin: const EdgeInsets.fromLTRB(AppSpacing.screen, 0, AppSpacing.screen, AppSpacing.md),
      padding: EdgeInsets.zero,
      child: Column(
        children: [
          InkWell(
            onTap: league.id.isEmpty ? null : () => AppNav.openLeague(context, league.id),
            child: Container(
              color: gs.surfaceRaised.withValues(alpha: 0.5),
              padding: const EdgeInsets.fromLTRB(AppSpacing.md, AppSpacing.sm, AppSpacing.sm, AppSpacing.sm),
              child: Row(
                children: [
                  LeagueBadge(logo: league.logo, country: league.country, size: LeagueBadgeSize.sm),
                  AppSpacing.gapSm,
                  Expanded(
                    child: Text(league.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: gs.label.copyWith(color: gs.textPrimary)),
                  ),
                  if (live > 0) Text('$live live', style: gs.caption.copyWith(color: gs.liveSoft, fontWeight: FontWeight.w800)),
                  Icon(Icons.chevron_right_rounded, size: AppSizes.iconSm, color: gs.textFaint),
                ],
              ),
            ),
          ),
          for (final (i, m) in matches.indexed) ...[
            if (i > 0) Divider(height: 1, thickness: 1, color: gs.border),
            _ScoreRow(match: m),
          ],
        ],
      ),
    );
  }
}

class _ScoreRow extends StatelessWidget {
  const _ScoreRow({required this.match});

  final Fixture match;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final m = match;
    final started = m.isLive || m.isFinished;
    final homeWon = m.homeWon;
    final awayWon = m.awayWon;
    final tabular = const [FontFeature.tabularFigures()];

    final status = switch (m.status) {
      MatchStatus.live => Text(m.minute != null ? "${m.minute}'" : 'LIVE',
          style: gs.caption.copyWith(color: gs.liveSoft, fontWeight: FontWeight.w800, fontFeatures: tabular)),
      MatchStatus.halfTime => Text('HT', style: gs.caption.copyWith(color: gs.halfTime, fontWeight: FontWeight.w800)),
      MatchStatus.finished => Text('FT', style: gs.caption.copyWith(color: gs.textMuted, fontWeight: FontWeight.w700)),
      MatchStatus.upcoming => Text(DateFmt.time(m.startTime), style: gs.caption.copyWith(color: gs.textMuted, fontFeatures: tabular)),
    };

    TextStyle team(bool won) => gs.bodySmall.copyWith(
          color: won ? gs.textPrimary : gs.textSecondary,
          fontWeight: won ? FontWeight.w800 : FontWeight.w600,
        );

    return Material(
      color: m.isLive ? gs.live.withValues(alpha: 0.06) : Colors.transparent,
      child: InkWell(
        onTap: () => AppNav.openMatch(context, m.id),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(AppSpacing.sm, AppSpacing.xs, 0, AppSpacing.xs),
          child: Row(
            children: [
              SizedBox(width: 44, child: Center(child: status)),
              Expanded(
                child: Row(
                  children: [
                    Expanded(
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: [
                          Flexible(
                            child:
                                Text(m.homeTeam.name, maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.right, style: team(homeWon)),
                          ),
                          AppSpacing.gapSm,
                          TeamCrest(team: m.homeTeam, size: AppSizes.crestXs),
                        ],
                      ),
                    ),
                    Container(
                      width: 56,
                      margin: const EdgeInsets.symmetric(horizontal: AppSpacing.sm),
                      padding: const EdgeInsets.symmetric(vertical: 3),
                      decoration: BoxDecoration(
                        color: m.isLive
                            ? gs.live.withValues(alpha: 0.15)
                            : started
                                ? gs.surfaceRaised
                                : null,
                        borderRadius: AppRadii.smAll,
                      ),
                      child: Text(
                        started ? '${m.homeScoreText} - ${m.awayScoreText}' : 'vs',
                        textAlign: TextAlign.center,
                        style: started
                            ? gs.label.copyWith(color: gs.textPrimary, fontWeight: FontWeight.w900, fontFeatures: tabular)
                            : gs.caption.copyWith(color: gs.textFaint),
                      ),
                    ),
                    Expanded(
                      child: Row(
                        children: [
                          TeamCrest(team: m.awayTeam, size: AppSizes.crestXs),
                          AppSpacing.gapSm,
                          Flexible(child: Text(m.awayTeam.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: team(awayWon))),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              FavoriteButton(matchId: m.id, size: AppSizes.iconSm),
            ],
          ),
        ),
      ),
    );
  }
}

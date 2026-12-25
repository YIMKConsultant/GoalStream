import 'package:flutter/material.dart';

import '../../../core/routing/app_nav.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/match_utils.dart';
import '../../../shared/models/models.dart';
import '../../../shared/widgets/count_pill.dart';
import '../../../shared/widgets/league_badge.dart';
import '../../../shared/widgets/live_dot.dart';
import '../../../shared/widgets/section_header.dart';
import 'live_match_tile.dart';

/// "Live now" — every in-play match, each playable inline. One player at a
/// time: opening another closes the first. With [byLeague], the matches are
/// split into one block per competition.
class LiveNowSection extends StatefulWidget {
  const LiveNowSection({super.key, required this.matches, this.title = 'Live now', this.onSeeAll, this.byLeague = false});

  final List<Fixture> matches;
  final String title;
  final VoidCallback? onSeeAll;
  final bool byLeague;

  @override
  State<LiveNowSection> createState() => _LiveNowSectionState();
}

class _LiveNowSectionState extends State<LiveNowSection> {
  String? _openId;

  @override
  Widget build(BuildContext context) {
    if (widget.matches.isEmpty) return const SizedBox.shrink();
    final n = widget.matches.length;
    final groups = MatchUtils.groupByLeague(widget.matches);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SectionHeader(
          title: widget.title,
          leading: const LiveDot(size: 10),
          trailing: CountPill('$n ${n == 1 ? 'match' : 'matches'}', tone: CountPillTone.live),
          actionLabel: widget.onSeeAll == null ? null : 'Live',
          onAction: widget.onSeeAll,
          subtitle: 'In play right now — tap Watch here to play without leaving the page.',
        ),
        if (widget.byLeague)
          for (final g in groups) ...[
            _LeagueHeader(league: g.key, count: g.value.length),
            for (final m in g.value) _tile(m),
          ]
        else
          for (final m in widget.matches) _tile(m),
        const SizedBox(height: AppSpacing.xs),
      ],
    );
  }

  Widget _tile(Fixture m) => LiveMatchTile(
        key: ValueKey(m.id),
        match: m,
        expanded: _openId == m.id,
        onToggle: () => setState(() => _openId = _openId == m.id ? null : m.id),
      );
}

/// Competition heading above its live matches; taps through to the league.
class _LeagueHeader extends StatelessWidget {
  const _LeagueHeader({required this.league, required this.count});

  final MatchLeague league;
  final int count;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return InkWell(
      onTap: league.id.isEmpty ? null : () => AppNav.openLeague(context, league.id),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.sm, AppSpacing.screen, AppSpacing.sm),
        child: Row(
          children: [
            LeagueBadge(logo: league.logo, country: league.country, size: LeagueBadgeSize.sm),
            AppSpacing.gapSm,
            Expanded(
              child: Text.rich(
                TextSpan(children: [
                  TextSpan(text: league.name, style: gs.label.copyWith(color: gs.textPrimary, fontSize: 12)),
                  if (league.country.isNotEmpty) TextSpan(text: '  ${league.country}', style: gs.caption),
                ]),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
            CountPill('$count live', tone: CountPillTone.live),
            Icon(Icons.chevron_right_rounded, size: AppSizes.iconSm, color: gs.textFaint),
          ],
        ),
      ),
    );
  }
}

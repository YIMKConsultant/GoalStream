import 'package:flutter/material.dart';

import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/date_format.dart';
import '../models/match.dart';
import '../models/team.dart';
import 'favorite_button.dart';
import 'live_dot.dart';
import 'team_crest.dart';

/// A compact, one-fixture list row — the mobile way to scan many matches:
/// time/status column, both sides stacked, scores on the right.
class MatchRow extends StatelessWidget {
  const MatchRow({super.key, required this.match, this.showLeague = false, this.showFavorite = true});

  final Fixture match;
  final bool showLeague;
  final bool showFavorite;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return InkWell(
      onTap: () => AppNav.openMatch(context, match.id),
      child: Padding(
        padding: EdgeInsets.fromLTRB(AppSpacing.md, AppSpacing.sm, showFavorite ? 0 : AppSpacing.md, AppSpacing.sm),
        child: Row(
          children: [
            SizedBox(width: 52, child: _StatusColumn(match: match)),
            Container(width: 1, height: 40, color: gs.border),
            AppSpacing.gapMd,
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (showLeague)
                    Padding(
                      padding: const EdgeInsets.only(bottom: AppSpacing.xs),
                      child: Text(match.league.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: gs.caption),
                    ),
                  _SideLine(team: match.homeTeam, score: match.isUpcoming ? null : match.homeScoreText, winner: _winner(true)),
                  AppSpacing.gapXs,
                  _SideLine(team: match.awayTeam, score: match.isUpcoming ? null : match.awayScoreText, winner: _winner(false)),
                ],
              ),
            ),
            if (match.hasStreams)
              Padding(
                padding: const EdgeInsets.only(left: AppSpacing.sm),
                child: Icon(Icons.play_circle_fill_rounded, size: AppSizes.iconMd, color: gs.accent),
              ),
            if (showFavorite) FavoriteButton(matchId: match.id, size: AppSizes.iconMd),
          ],
        ),
      ),
    );
  }

  bool _winner(bool home) {
    return home ? match.homeWon : match.awayWon;
  }
}

class _StatusColumn extends StatelessWidget {
  const _StatusColumn({required this.match});
  final Fixture match;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    switch (match.status) {
      case MatchStatus.live:
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            LiveDot(color: gs.live),
            AppSpacing.gapXs,
            Text(match.minute != null ? "${match.minute}'" : 'LIVE', style: gs.label.copyWith(color: gs.liveSoft)),
          ],
        );
      case MatchStatus.halfTime:
        return Text('HT', textAlign: TextAlign.center, style: gs.label.copyWith(color: gs.halfTime));
      case MatchStatus.finished:
        return Text('FT', textAlign: TextAlign.center, style: gs.label.copyWith(color: gs.textMuted));
      case MatchStatus.upcoming:
        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(DateFmt.time(match.startTime), style: gs.numeric),
            if (!DateFmt.isToday(match.startTime)) Text(DateFmt.shortDate(match.startTime), style: gs.caption),
          ],
        );
    }
  }
}

class _SideLine extends StatelessWidget {
  const _SideLine({required this.team, required this.score, required this.winner});

  final Crested team;

  /// "2", or "–" without a confirmed score; null before kickoff.
  final String? score;
  final bool winner;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final nameStyle = gs.body.copyWith(
      fontSize: 13,
      fontWeight: winner ? FontWeight.w700 : FontWeight.w500,
      color: winner || score == null ? gs.textPrimary : gs.textSecondary,
    );
    return Row(
      children: [
        TeamCrest(team: team, size: AppSizes.crestXs),
        AppSpacing.gapSm,
        Expanded(child: Text(team.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: nameStyle)),
        if (score != null) Text(score!, style: gs.numeric.copyWith(fontSize: 14, fontWeight: FontWeight.w800)),
      ],
    );
  }
}

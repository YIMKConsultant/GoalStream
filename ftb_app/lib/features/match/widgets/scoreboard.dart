import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/utils/date_format.dart';
import '../../../shared/models/models.dart';
import '../../../shared/widgets/app_card.dart';
import '../../../shared/widgets/team_crest.dart';
import '../../../shared/widgets/shrink_to_fit.dart';

/// Crests, names and the score (or kickoff countdown), plus the venue.
class Scoreboard extends StatelessWidget {
  const Scoreboard({super.key, required this.match});

  final Fixture match;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return AppCard(
      margin: AppSpacing.screenPadding,
      padding: const EdgeInsets.fromLTRB(AppSpacing.md, AppSpacing.xl, AppSpacing.md, AppSpacing.lg),
      child: Column(
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: _Side(team: match.homeTeam)),
              // Scales down rather than pushing the team names off a narrow screen.
              ShrinkToFit(maxWidth: 132, child: _Centre(match: match)),
              Expanded(child: _Side(team: match.awayTeam)),
            ],
          ),
          if (match.hasVenue) ...[
            AppSpacing.gapLg,
            Divider(color: gs.border, height: 1),
            AppSpacing.gapMd,
            _Meta(icon: Icons.place_outlined, text: match.venue),
          ],
        ],
      ),
    );
  }
}

class _Side extends StatelessWidget {
  const _Side({required this.team});
  final MatchTeam team;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Column(
      children: [
        TeamCrest(team: team, size: AppSizes.crestXl - 8),
        AppSpacing.gapSm,
        Text(
          team.name,
          textAlign: TextAlign.center,
          maxLines: 3,
          overflow: TextOverflow.ellipsis,
          style: gs.subtitle.copyWith(fontSize: 14, height: 1.2),
        ),
      ],
    );
  }
}

class _Centre extends StatelessWidget {
  const _Centre({required this.match});
  final Fixture match;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final Widget main;
    final String label;
    final Color color;
    if (match.isUpcoming) {
      main = Text(DateFmt.time(match.startTime), style: gs.score.copyWith(fontSize: 27));
      label = DateFmt.timeUntil(match.startTime) ?? 'Upcoming';
      color = gs.upcomingSoft;
    } else {
      main = Text.rich(
        TextSpan(children: [
          TextSpan(text: match.homeScoreText),
          TextSpan(text: ' : ', style: TextStyle(color: gs.textFaint)),
          TextSpan(text: match.awayScoreText),
        ]),
        style: gs.score,
      );
      switch (match.status) {
        case MatchStatus.halfTime:
          label = 'HALF TIME';
          color = gs.halfTime;
        case MatchStatus.live:
          label = match.minute != null ? "${match.minute}' LIVE" : 'LIVE';
          color = gs.liveSoft;
        default:
          label = 'FULL TIME';
          color = gs.textMuted;
      }
    }
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm, vertical: AppSpacing.md),
      child: Column(
        children: [
          main,
          AppSpacing.gapSm,
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (match.isUpcoming) ...[Icon(Icons.schedule_rounded, size: 13, color: color), const SizedBox(width: 4)],
              Text(label, style: gs.label.copyWith(color: color)),
            ],
          ),
        ],
      ),
    );
  }
}

class _Meta extends StatelessWidget {
  const _Meta({required this.icon, required this.text});
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 14, color: gs.textMuted),
        const SizedBox(width: 6),
        Flexible(child: Text(text, style: gs.caption)),
      ],
    );
  }
}

import 'package:flutter/material.dart';

import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/date_format.dart';
import '../models/match.dart';
import '../models/team.dart';
import 'app_card.dart';
import 'favorite_button.dart';
import 'status_badge.dart';
import 'team_crest.dart';
import 'shrink_to_fit.dart';

/// The fixture card: competition + status on top, the two sides with the
/// score (or kickoff) between them. Tap to open the match.
class MatchCard extends StatelessWidget {
  const MatchCard({super.key, required this.match, this.width});

  final Fixture match;

  /// Fixed width when used in a horizontal rail.
  final double? width;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final card = AppCard(
      onTap: () => AppNav.openMatch(context, match.id),
      padding: const EdgeInsets.fromLTRB(AppSpacing.lg, AppSpacing.sm, AppSpacing.xs, AppSpacing.lg),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  match.league.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: gs.caption,
                ),
              ),
              if (match.hasStreams) ...[
                Icon(Icons.play_circle_fill_rounded, size: AppSizes.iconSm, color: gs.accent),
                AppSpacing.gapXs,
              ],
              StatusBadge(match: match),
              FavoriteButton(matchId: match.id, size: AppSizes.iconMd),
            ],
          ),
          AppSpacing.gapXs,
          Padding(
            padding: const EdgeInsets.only(right: AppSpacing.md),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                Expanded(child: _Side(team: match.homeTeam)),
                ShrinkToFit(maxWidth: 96, child: _Centre(match: match)),
                Expanded(child: _Side(team: match.awayTeam)),
              ],
            ),
          ),
        ],
      ),
    );
    return width == null ? card : SizedBox(width: width, child: card);
  }
}

class _Side extends StatelessWidget {
  const _Side({required this.team});
  final Crested team;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        TeamCrest(team: team, size: AppSizes.crestMd),
        AppSpacing.gapSm,
        Text(
          team.name,
          maxLines: 2,
          textAlign: TextAlign.center,
          overflow: TextOverflow.ellipsis,
          style: context.gs.bodySmall.copyWith(color: context.gs.textPrimary, fontWeight: FontWeight.w600),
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
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm),
      child: match.isUpcoming
          ? Column(
              children: [
                Text(DateFmt.time(match.startTime), style: gs.scoreSmall.copyWith(fontSize: 15)),
                AppSpacing.gapXs,
                Text(DateFmt.shortDate(match.startTime), style: gs.caption),
              ],
            )
          : Text.rich(
              TextSpan(children: [
                TextSpan(text: match.homeScoreText),
                TextSpan(text: ' : ', style: TextStyle(color: gs.textFaint)),
                TextSpan(text: match.awayScoreText),
              ]),
              style: gs.scoreSmall.copyWith(fontSize: 25),
            ),
    );
  }
}

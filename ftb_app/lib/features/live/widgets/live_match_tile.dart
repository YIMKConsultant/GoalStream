import 'package:flutter/material.dart';

import '../../../core/routing/app_nav.dart';
import '../../../core/theme/app_theme.dart';
import '../../../shared/models/models.dart';
import '../../../shared/widgets/app_card.dart';
import '../../../shared/widgets/favorite_button.dart';
import '../../../shared/widgets/status_badge.dart';
import '../../../shared/widgets/team_crest.dart';
import '../../match/widgets/watch_section.dart';
import '../../../shared/widgets/shrink_to_fit.dart';

/// An in-play match that can be watched without leaving the list: tap
/// "Watch here" and the player unfolds inside the card.
class LiveMatchTile extends StatelessWidget {
  const LiveMatchTile({super.key, required this.match, required this.expanded, required this.onToggle});

  final Fixture match;
  final bool expanded;
  final VoidCallback onToggle;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return AppCard(
      highlighted: expanded,
      margin: const EdgeInsets.fromLTRB(AppSpacing.screen, 0, AppSpacing.screen, AppSpacing.md),
      padding: const EdgeInsets.fromLTRB(AppSpacing.md, AppSpacing.md, AppSpacing.xs, AppSpacing.sm),
      onTap: () => AppNav.openMatch(context, match.id),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(right: AppSpacing.sm),
            child: Row(
              children: [
                StatusBadge(match: match),
                AppSpacing.gapSm,
                Expanded(child: Text(match.league.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: gs.caption)),
              ],
            ),
          ),
          AppSpacing.gapMd,
          Padding(
            padding: const EdgeInsets.only(right: AppSpacing.sm),
            child: Row(
              children: [
                Expanded(child: _Team(team: match.homeTeam)),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
                  child: ShrinkToFit(maxWidth: 88, child: Text('${match.homeScoreText} : ${match.awayScoreText}', style: gs.scoreSmall)),
                ),
                Expanded(child: _Team(team: match.awayTeam, alignEnd: true)),
              ],
            ),
          ),
          AppSpacing.gapSm,
          Row(
            children: [
              FavoriteButton(matchId: match.id),
              const Spacer(),
              // Shrinks with a large system text size instead of overflowing the row.
              Flexible(
                flex: 4,
                child: ShrinkToFit(
                  maxWidth: 240,
                  alignment: Alignment.centerRight,
                  child: Padding(
                    padding: const EdgeInsets.only(right: AppSpacing.xs),
                    child: expanded
                        ? OutlinedButton.icon(
                            onPressed: onToggle,
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size(0, 40),
                              foregroundColor: gs.accentStrong,
                              side: BorderSide(color: gs.accent),
                            ),
                            icon: const Icon(Icons.close_rounded, size: AppSizes.iconSm),
                            label: const Text('Close'),
                          )
                        : OutlinedButton.icon(
                            onPressed: onToggle,
                            style: OutlinedButton.styleFrom(minimumSize: const Size(0, 40)),
                            icon: const Icon(Icons.play_arrow_rounded, size: AppSizes.iconMd),
                            label: const Text('Watch here'),
                          ),
                  ),
                ),
              ),
            ],
          ),
          AnimatedSize(
            duration: AppMotion.normal,
            curve: AppMotion.curve,
            child: expanded
                ? Padding(
                    padding: const EdgeInsets.only(top: AppSpacing.sm, right: AppSpacing.sm, bottom: AppSpacing.xs),
                    child: WatchSection(match: match, showHeading: false),
                  )
                : const SizedBox(width: double.infinity),
          ),
        ],
      ),
    );
  }
}

class _Team extends StatelessWidget {
  const _Team({required this.team, this.alignEnd = false});
  final Crested team;
  final bool alignEnd;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final children = [
      TeamCrest(team: team, size: AppSizes.crestSm),
      AppSpacing.gapSm,
      Flexible(
        child: Text(
          team.name,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          textAlign: alignEnd ? TextAlign.right : TextAlign.left,
          style: gs.bodySmall.copyWith(color: gs.textPrimary, fontWeight: FontWeight.w700),
        ),
      ),
    ];
    return Row(
      mainAxisAlignment: alignEnd ? MainAxisAlignment.end : MainAxisAlignment.start,
      children: alignEnd ? children.reversed.toList() : children,
    );
  }
}

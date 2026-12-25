import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';
import '../../../shared/models/models.dart';
import '../../../shared/widgets/app_card.dart';
import '../../../shared/widgets/league_badge.dart';
import '../../../shared/widgets/live_dot.dart';

/// One competition in the Leagues list: badge, name, country, live and
/// upcoming counts, and a shortcut to its fixtures.
class LeagueTile extends StatelessWidget {
  const LeagueTile({super.key, required this.league, required this.onOpen, required this.onFixtures});

  final League league;
  final VoidCallback onOpen;
  final VoidCallback onFixtures;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final hasUpcoming = league.upcomingMatches > 0;
    return AppCard(
      onTap: onOpen,
      margin: const EdgeInsets.fromLTRB(AppSpacing.screen, 0, AppSpacing.screen, AppSpacing.sm),
      padding: const EdgeInsets.fromLTRB(AppSpacing.md, AppSpacing.md, AppSpacing.sm, AppSpacing.md),
      child: Row(
        children: [
          LeagueBadge(logo: league.logo, country: league.country),
          AppSpacing.gapMd,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(league.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: gs.subtitle.copyWith(height: 1.2)),
                const SizedBox(height: AppSpacing.xxs),
                Wrap(
                  spacing: 6,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    if (league.country.isNotEmpty) Text(league.country, style: gs.caption),
                    if (league.liveMatches > 0) ...[
                      LiveDot(size: 6, color: gs.liveSoft),
                      Text('${league.liveMatches} live', style: gs.caption.copyWith(color: gs.liveSoft, fontWeight: FontWeight.w800)),
                    ],
                    if (hasUpcoming) Text('· ${league.upcomingMatches} upcoming', style: gs.caption),
                  ],
                ),
              ],
            ),
          ),
          AppSpacing.gapSm,
          FilledButton.icon(
            onPressed: hasUpcoming ? onFixtures : onOpen,
            style: FilledButton.styleFrom(
              minimumSize: const Size(0, 38),
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
              textStyle: gs.label,
            ),
            icon: const Icon(Icons.calendar_month_rounded, size: 14),
            label: Text(hasUpcoming ? 'Fixtures' : 'Open'),
          ),
        ],
      ),
    );
  }
}

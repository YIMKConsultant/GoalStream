import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';
import '../../../shared/models/models.dart';
import '../../../shared/widgets/live_dot.dart';
import '../../../shared/widgets/team_crest.dart';

/// One club in a list: crest, name, competition, fixture count, live marker.
class TeamTile extends StatelessWidget {
  const TeamTile({super.key, required this.team, required this.live, required this.onTap});

  final Team team;
  final bool live;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.screen, vertical: AppSpacing.md),
        child: Row(
          children: [
            TeamCrest(team: team, size: AppSizes.crestMd - 4),
            AppSpacing.gapMd,
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(team.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: gs.subtitle.copyWith(fontSize: 14)),
                  const SizedBox(height: AppSpacing.xxs),
                  Text(
                    '${team.leagueName} · ${team.matchCount} ${team.matchCount == 1 ? 'fixture' : 'fixtures'}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: gs.caption,
                  ),
                ],
              ),
            ),
            if (live) ...[
              LiveDot(size: 7, color: gs.liveSoft),
              const SizedBox(width: 4),
              Text('LIVE', style: gs.overline.copyWith(color: gs.liveSoft)),
              AppSpacing.gapSm,
            ],
            Icon(Icons.chevron_right_rounded, color: gs.textFaint),
          ],
        ),
      ),
    );
  }
}

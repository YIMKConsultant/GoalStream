import 'package:flutter/material.dart';

import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../models/models.dart';
import 'league_badge.dart';
import 'match_row.dart';

/// One competition's block in a fixture list: a tappable header (badge,
/// name, country, trailing note) and its matches as compact rows.
class LeagueSection extends StatelessWidget {
  const LeagueSection({super.key, required this.league, required this.matches, this.note});

  final MatchLeague league;
  final List<Fixture> matches;

  /// Right-aligned note in the header ("3 matches", "from 19:30").
  final String? note;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Container(
      margin: const EdgeInsets.fromLTRB(AppSpacing.screen, 0, AppSpacing.screen, AppSpacing.md),
      decoration: BoxDecoration(color: gs.surface, borderRadius: AppRadii.mdAll, border: Border.all(color: gs.border)),
      clipBehavior: Clip.antiAlias,
      child: Material(
        type: MaterialType.transparency,
        child: Column(
          children: [
            InkWell(
              onTap: league.id.isEmpty ? null : () => AppNav.openLeague(context, league.id),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(AppSpacing.md, AppSpacing.md, AppSpacing.md, AppSpacing.sm),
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
                    if (note != null) Text(note!, style: gs.caption),
                    Icon(Icons.chevron_right_rounded, size: AppSizes.iconSm, color: gs.textFaint),
                  ],
                ),
              ),
            ),
            Divider(height: 1, color: gs.border),
            for (var i = 0; i < matches.length; i++) ...[
              if (i > 0) Divider(height: 1, indent: 64, color: gs.border),
              MatchRow(match: matches[i]),
            ],
          ],
        ),
      ),
    );
  }
}

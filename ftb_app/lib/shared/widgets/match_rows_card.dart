import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../models/match.dart';
import 'match_row.dart';

/// A card holding a list of [MatchRow]s separated by hairlines.
class MatchRowsCard extends StatelessWidget {
  const MatchRowsCard({super.key, required this.matches, this.showLeague = false});

  final List<Fixture> matches;
  final bool showLeague;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Container(
      margin: AppSpacing.screenPadding,
      decoration: BoxDecoration(color: gs.surface, borderRadius: AppRadii.mdAll, border: Border.all(color: gs.border)),
      clipBehavior: Clip.antiAlias,
      child: Material(
        type: MaterialType.transparency,
        child: Column(
          children: [
            for (var i = 0; i < matches.length; i++) ...[
              if (i > 0) Divider(height: 1, indent: 64, color: gs.border),
              MatchRow(match: matches[i], showLeague: showLeague),
            ],
          ],
        ),
      ),
    );
  }
}

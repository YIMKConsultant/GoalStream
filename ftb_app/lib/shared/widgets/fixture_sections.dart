import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../models/match.dart';
import 'count_pill.dart';
import 'gs_refresh.dart';
import 'live_dot.dart';
import 'match_rows_card.dart';
import 'section_header.dart';

class FixtureGroup {
  const FixtureGroup({required this.title, required this.matches, this.kind = FixtureGroupKind.plain});
  final String title;
  final List<Fixture> matches;
  final FixtureGroupKind kind;
}

enum FixtureGroupKind { live, upcoming, results, plain }

/// A scrollable list of fixture groups (Live / Upcoming / Results), each a
/// header plus a card of rows. Empty groups are skipped; [empty] shows when
/// all of them are.
class FixtureSections extends StatelessWidget {
  const FixtureSections({super.key, required this.groups, required this.empty, this.header, this.showLeague = false});

  final List<FixtureGroup> groups;
  final Widget empty;
  final Widget? header;
  final bool showLeague;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final visible = groups.where((g) => g.matches.isNotEmpty).toList();
    return FeedRefresh(
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
        padding: const EdgeInsets.only(bottom: AppSpacing.huge),
        children: [
          if (header != null) header!,
          if (visible.isEmpty) ...[
            AppSpacing.gapXl,
            empty,
          ],
          for (final g in visible) ...[
            SectionHeader(
              title: g.title,
              padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.xl, AppSpacing.screen, AppSpacing.md),
              leading: g.kind == FixtureGroupKind.live ? const LiveDot(size: 9) : null,
              icon: switch (g.kind) {
                FixtureGroupKind.upcoming => Icons.calendar_month_rounded,
                FixtureGroupKind.results => Icons.flag_rounded,
                _ => null,
              },
              iconColor: g.kind == FixtureGroupKind.upcoming ? gs.upcomingSoft : gs.textSecondary,
              trailing: CountPill(
                '${g.matches.length}',
                tone: switch (g.kind) {
                  FixtureGroupKind.live => CountPillTone.live,
                  FixtureGroupKind.upcoming => CountPillTone.upcoming,
                  _ => CountPillTone.neutral,
                },
              ),
            ),
            MatchRowsCard(matches: g.matches, showLeague: showLeague),
          ],
        ],
      ),
    );
  }
}

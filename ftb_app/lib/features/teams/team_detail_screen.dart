import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/match_utils.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/app_card.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/fixture_sections.dart';
import '../../shared/widgets/team_crest.dart';
import '../feed/feed_controller.dart';

/// One club and its fixtures (the feed carries nothing else about a club).
class TeamDetailScreen extends StatelessWidget {
  const TeamDetailScreen({super.key, required this.teamId});

  final String teamId;

  @override
  Widget build(BuildContext context) {
    final feed = context.watch<FeedController>();
    final team = feed.teamById(teamId);
    final matches = feed.matchesForTeam(teamId);

    if (team == null) {
      return DetailScaffold(
        title: 'Team',
        body: feed.loading
            ? const Center(child: CircularProgressIndicator())
            : const Center(
                child: EmptyState(
                  icon: Icons.shield_outlined,
                  title: 'Club not found',
                  message: 'It has no fixture in the feed right now.',
                ),
              ),
      );
    }

    return DetailScaffold(
      title: team.name,
      subtitle: team.leagueName,
      body: FixtureSections(
        showLeague: true,
        header: _TeamHeader(team: team),
        empty: EmptyState(
          icon: Icons.event_busy_rounded,
          title: 'No fixtures right now',
          message: 'No fixtures in the feed for ${team.name} right now.',
        ),
        groups: [
          FixtureGroup(title: 'Live', matches: MatchUtils.live(matches), kind: FixtureGroupKind.live),
          FixtureGroup(title: 'Fixtures', matches: MatchUtils.upcoming(matches), kind: FixtureGroupKind.upcoming),
          FixtureGroup(title: 'Results', matches: MatchUtils.finished(matches), kind: FixtureGroupKind.results),
        ],
      ),
    );
  }
}

class _TeamHeader extends StatelessWidget {
  const _TeamHeader({required this.team});
  final Team team;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return AppCard(
      margin: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.sm, AppSpacing.screen, 0),
      padding: const EdgeInsets.all(AppSpacing.lg),
      child: Row(
        children: [
          TeamCrest(team: team, size: AppSizes.crestLg + 8),
          AppSpacing.gapLg,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(team.name, style: gs.title, maxLines: 2, overflow: TextOverflow.ellipsis),
                AppSpacing.gapXs,
                Text(
                  [team.leagueName, team.country].where((s) => s.isNotEmpty).join(' · '),
                  style: gs.bodySmall.copyWith(color: gs.textMuted),
                ),
              ],
            ),
          ),
          if (team.leagueId.isNotEmpty)
            IconButton(
              tooltip: 'League',
              onPressed: () => AppNav.openLeague(context, team.leagueId),
              icon: Icon(Icons.emoji_events_outlined, color: gs.accent),
            ),
        ],
      ),
    );
  }
}

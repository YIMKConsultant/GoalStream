import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/gs_refresh.dart';
import '../../shared/widgets/search_field.dart';
import '../../shared/widgets/skeleton.dart';
import '../feed/feed_controller.dart';
import 'widgets/team_tile.dart';

/// Every club with a fixture in the feed. Pick one to see its matches.
class TeamsScreen extends StatefulWidget {
  const TeamsScreen({super.key});

  @override
  State<TeamsScreen> createState() => _TeamsScreenState();
}

class _TeamsScreenState extends State<TeamsScreen> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final feed = context.watch<FeedController>();
    final liveIds = feed.liveTeamIds;
    final needle = _q.trim().toLowerCase();
    final teams = [...feed.teams]..sort((a, b) => a.name.compareTo(b.name));
    final shown =
        needle.isEmpty ? teams : teams.where((t) => '${t.name} ${t.shortName} ${t.leagueName} ${t.country}'.toLowerCase().contains(needle)).toList();

    return DetailScaffold(
      title: 'Teams',
      subtitle: feed.loading ? 'Loading clubs…' : '${teams.length} clubs with a fixture in the feed',
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.sm, AppSpacing.screen, AppSpacing.md),
            child: SearchField(hint: 'Find a club…', onChanged: (v) => setState(() => _q = v)),
          ),
          Expanded(
            child: feed.loading
                ? const MatchListSkeleton(count: 8)
                : shown.isEmpty
                    ? ListView(children: [
                        AppSpacing.gapXl,
                        EmptyState(
                          icon: Icons.shield_outlined,
                          title: teams.isEmpty ? 'No clubs in the feed' : 'No club matches that',
                          message: teams.isEmpty ? 'Clubs appear as soon as fixtures load.' : 'Try a shorter name.',
                        ),
                      ])
                    : FeedRefresh(
                        child: ListView.separated(
                          physics: const AlwaysScrollableScrollPhysics(),
                          padding: const EdgeInsets.only(bottom: AppSpacing.huge),
                          itemCount: shown.length,
                          separatorBuilder: (_, __) => Divider(height: 1, indent: 72, color: gs.border),
                          itemBuilder: (_, i) => TeamTile(
                            team: shown[i],
                            live: liveIds.contains(shown[i].id),
                            onTap: () => AppNav.openTeam(context, shown[i].id),
                          ),
                        ),
                      ),
          ),
        ],
      ),
    );
  }
}

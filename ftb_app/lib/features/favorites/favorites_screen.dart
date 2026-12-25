import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/theme/app_theme.dart';
import '../../core/utils/match_utils.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/fixture_sections.dart';
import '../../shared/widgets/skeleton.dart';
import '../feed/feed_controller.dart';
import 'favorites_controller.dart';

/// Matches the user starred, kept on this device.
class FavoritesScreen extends StatelessWidget {
  const FavoritesScreen({super.key});

  Future<void> _confirmClear(BuildContext context) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Clear all favorites?'),
        content: const Text('Every starred match will be removed from this device.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            style: TextButton.styleFrom(foregroundColor: ctx.gs.danger),
            child: const Text('Clear all'),
          ),
        ],
      ),
    );
    if (ok == true && context.mounted) context.read<FavoritesController>().clear();
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final feed = context.watch<FeedController>();
    final favs = context.watch<FavoritesController>();
    final saved = feed.matches.where((m) => favs.isFavorite(m.id)).toList();
    final gone = favs.count - saved.length;

    return DetailScaffold(
      title: 'Favorites',
      subtitle: favs.count == 0 ? 'Kept on this device' : '${favs.count} starred${gone > 0 ? ' · $gone left the feed' : ''}',
      actions: [
        if (favs.count > 0)
          IconButton(
            tooltip: 'Clear all',
            onPressed: () => _confirmClear(context),
            icon: Icon(Icons.delete_sweep_outlined, color: gs.danger),
          ),
      ],
      body: feed.loading
          ? const Padding(padding: EdgeInsets.only(top: AppSpacing.lg), child: MatchListSkeleton(count: 4))
          : FixtureSections(
              showLeague: true,
              empty: EmptyState(
                icon: Icons.star_outline_rounded,
                title: 'No favourites yet',
                message: 'Tap the star on any match and it will be kept here — handy for following a fixture through kickoff.',
                primaryLabel: 'Back to matches',
                onPrimary: () => Navigator.of(context).maybePop(),
              ),
              groups: [
                FixtureGroup(title: 'Live', matches: MatchUtils.live(saved), kind: FixtureGroupKind.live),
                FixtureGroup(title: 'Upcoming', matches: MatchUtils.upcoming(saved), kind: FixtureGroupKind.upcoming),
                FixtureGroup(title: 'Results', matches: MatchUtils.finished(saved), kind: FixtureGroupKind.results),
              ],
            ),
    );
  }
}

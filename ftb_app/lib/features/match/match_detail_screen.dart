import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/network/goalstream_api.dart';
import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/date_format.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/ad_slot.dart';
import '../../shared/widgets/detail_scaffold.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/favorite_button.dart';
import '../../shared/widgets/skeleton.dart';
import '../feed/feed_controller.dart';
import 'widgets/scoreboard.dart';
import 'widgets/watch_section.dart';

/// One match: scoreboard and the stream player with its server picker.
///
/// The live feed is the source of truth for score and minute; a direct fetch
/// covers a match that has not arrived in the feed yet (e.g. a shared link).
class MatchDetailScreen extends StatefulWidget {
  const MatchDetailScreen({super.key, required this.matchId});

  final String matchId;

  @override
  State<MatchDetailScreen> createState() => _MatchDetailScreenState();
}

class _MatchDetailScreenState extends State<MatchDetailScreen> {
  Fixture? _fetched;
  bool _fetching = true;

  @override
  void initState() {
    super.initState();
    context.read<GoalStreamApi>().match(widget.matchId).then((m) {
      if (mounted) setState(() => _fetched = m);
    }).catchError((_) {
      // Not found / offline — the feed copy (if any) is shown instead.
    }).whenComplete(() {
      if (mounted) setState(() => _fetching = false);
    });
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final fromFeed = context.select<FeedController, Fixture?>((f) => f.matchById(widget.matchId));
    final match = fromFeed ?? _fetched;

    if (match == null) {
      return DetailScaffold(
        title: _fetching ? 'Loading match…' : 'Match',
        body: _fetching
            ? ListView(
                padding: AppSpacing.screenPadding,
                children: const [
                  AppSpacing.gapLg,
                  Skeleton(height: 180, radius: AppRadii.mdAll),
                  AppSpacing.gapXl,
                  AspectRatio(aspectRatio: 16 / 9, child: Skeleton(radius: AppRadii.mdAll)),
                ],
              )
            : Center(
                child: EmptyState(
                  icon: Icons.search_off_rounded,
                  title: 'Match not found',
                  message: "It may have dropped out of the feed's window, or the link is stale.",
                  primaryLabel: 'Go back',
                  onPrimary: () => Navigator.of(context).maybePop(),
                ),
              ),
      );
    }

    return DetailScaffold(
      title: match.league.name,
      subtitle: DateFmt.dateTime(match.startTime),
      actions: [
        FavoriteButton(matchId: match.id, size: AppSizes.iconLg),
      ],
      // A Column (not a lazy list) so the player is never disposed while
      // scrolled out of view — the stream keeps running.
      body: SingleChildScrollView(
        padding: const EdgeInsets.only(top: AppSpacing.sm, bottom: AppSpacing.huge),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Scoreboard(match: match),
            AppSpacing.gapXxl,
            WatchSection(match: match, edgeToEdge: true),
            // Below the Watch section — never inside the player or over it.
            const AdSlot(
              placement: AdPlacement.matchBelowPlayer,
              padding: EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.xxl, AppSpacing.screen, 0),
            ),
            AppSpacing.gapXxl,
            Padding(
              padding: AppSpacing.screenPadding,
              child: OutlinedButton.icon(
                onPressed: match.league.id.isEmpty ? null : () => AppNav.openLeague(context, match.league.id),
                icon: Icon(Icons.emoji_events_outlined, size: AppSizes.iconMd, color: gs.accent),
                label: Text('More from ${match.league.name}', maxLines: 1, overflow: TextOverflow.ellipsis),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

import 'package:flutter/material.dart';

import '../../../core/routing/app_nav.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/date_format.dart';
import '../../../shared/models/models.dart';
import '../../../shared/widgets/primary_button.dart';
import '../../../shared/widgets/team_crest.dart';
import '../../../shared/widgets/shrink_to_fit.dart';

/// The featured match at the top of Home: the biggest match on right now, or
/// the next to kick off.
class HeroMatch extends StatelessWidget {
  const HeroMatch({super.key, required this.match});

  final Fixture match;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final live = match.isLive;
    final statusText = live
        ? (match.status == MatchStatus.halfTime ? 'HALF TIME' : "LIVE${match.minute != null ? " · ${match.minute}'" : ''}")
        : match.isFinished
            ? 'FULL TIME'
            : 'KICKS OFF ${(DateFmt.timeUntil(match.startTime) ?? '').toUpperCase()}';
    final statusColor = live
        ? (match.status == MatchStatus.halfTime ? gs.halfTime : gs.live)
        : match.isFinished
            ? gs.borderStrong
            : gs.upcoming;

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.screen),
      child: Container(
        decoration: BoxDecoration(
          color: gs.surface,
          borderRadius: AppRadii.xlAll,
          border: Border.all(color: gs.accent.withValues(alpha: 0.25)),
        ),
        clipBehavior: Clip.antiAlias,
        child: Stack(
          children: [
            Positioned.fill(child: DecoratedBox(decoration: BoxDecoration(gradient: gs.trailSoft))),
            Positioned(
              right: -60,
              top: -60,
              child: Container(
                width: 180,
                height: 180,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  boxShadow: [BoxShadow(color: gs.accent.withValues(alpha: 0.12), blurRadius: 80, spreadRadius: 20)],
                ),
              ),
            ),
            Material(
              type: MaterialType.transparency,
              child: InkWell(
                onTap: () => AppNav.openMatch(context, match.id),
                child: Padding(
                  padding: const EdgeInsets.all(AppSpacing.xl),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: AppSpacing.sm,
                        runSpacing: AppSpacing.xs,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm + 2, vertical: AppSpacing.xs),
                            decoration: BoxDecoration(color: statusColor, borderRadius: AppRadii.pillAll),
                            child: Text(
                              statusText,
                              style: gs.overline.copyWith(color: match.status == MatchStatus.halfTime ? gs.onAccent : gs.textPrimary),
                            ),
                          ),
                          Text(match.league.name, style: gs.caption.copyWith(color: gs.textSecondary)),
                        ],
                      ),
                      AppSpacing.gapXl,
                      Row(
                        children: [
                          Expanded(child: _HeroSide(team: match.homeTeam)),
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm),
                            child: ShrinkToFit(maxWidth: 124, child: _HeroCentre(match: match)),
                          ),
                          Expanded(child: _HeroSide(team: match.awayTeam)),
                        ],
                      ),
                      AppSpacing.gapXl,
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              match.hasVenue
                                  ? match.venue
                                  : live
                                      ? 'Streams are live for this fixture'
                                      : 'Streams appear around kickoff',
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: gs.bodySmall.copyWith(color: gs.textMuted),
                            ),
                          ),
                          AppSpacing.gapMd,
                          // Shrinks with a large system text size instead of overflowing.
                          Flexible(
                            child: ShrinkToFit(
                              maxWidth: 200,
                              alignment: Alignment.centerRight,
                              child: PrimaryButton(
                                compact: true,
                                icon: Icons.play_arrow_rounded,
                                label: live ? 'Watch now' : 'Open match',
                                onPressed: () => AppNav.openMatch(context, match.id),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _HeroSide extends StatelessWidget {
  const _HeroSide({required this.team});
  final Crested team;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Column(
      children: [
        TeamCrest(team: team, size: AppSizes.crestLg),
        AppSpacing.gapSm,
        Text(
          team.name,
          textAlign: TextAlign.center,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: gs.subtitle.copyWith(fontWeight: FontWeight.w800, height: 1.15),
        ),
      ],
    );
  }
}

class _HeroCentre extends StatelessWidget {
  const _HeroCentre({required this.match});
  final Fixture match;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    if (match.isUpcoming) {
      return Column(
        children: [
          Text(DateFmt.time(match.startTime), style: gs.score.copyWith(fontSize: 28)),
          AppSpacing.gapXs,
          Text(DateFmt.shortDate(match.startTime), style: gs.caption.copyWith(color: gs.textSecondary)),
        ],
      );
    }
    return Text.rich(
      TextSpan(children: [
        TextSpan(text: match.homeScoreText),
        TextSpan(text: ':', style: TextStyle(color: gs.textFaint)),
        TextSpan(text: match.awayScoreText),
      ]),
      style: gs.score,
    );
  }
}

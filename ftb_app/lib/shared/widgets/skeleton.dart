import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';

/// Shimmering placeholder block shown while the feed loads.
class Skeleton extends StatefulWidget {
  const Skeleton({super.key, this.width, this.height = 14, this.radius = AppRadii.smAll, this.circle = false});

  final double? width;
  final double height;
  final BorderRadius radius;
  final bool circle;

  @override
  State<Skeleton> createState() => _SkeletonState();
}

class _SkeletonState extends State<Skeleton> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1600))..repeat();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return AnimatedBuilder(
      animation: _c,
      builder: (context, _) {
        final t = _c.value * 3 - 1; // -1 → 2 sweep
        return Container(
          width: widget.width,
          height: widget.height,
          decoration: BoxDecoration(
            shape: widget.circle ? BoxShape.circle : BoxShape.rectangle,
            borderRadius: widget.circle ? null : widget.radius,
            gradient: LinearGradient(
              begin: Alignment(t - 1, 0),
              end: Alignment(t + 1, 0),
              colors: [gs.overlay, gs.borderStrong, gs.overlay],
            ),
          ),
        );
      },
    );
  }
}

/// Placeholder in the shape of a [MatchCard].
class MatchCardSkeleton extends StatelessWidget {
  const MatchCardSkeleton({super.key});

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Container(
      padding: AppSpacing.cardPadding,
      decoration: BoxDecoration(color: gs.surface, borderRadius: AppRadii.mdAll, border: Border.all(color: gs.border)),
      child: const Column(
        children: [
          Row(children: [Skeleton(width: 110, height: 10), Spacer(), Skeleton(width: 54, height: 16, radius: AppRadii.pillAll)]),
          AppSpacing.gapLg,
          Row(
            children: [
              Expanded(child: Column(children: [Skeleton(width: 44, height: 44, circle: true), AppSpacing.gapSm, Skeleton(width: 70, height: 12)])),
              Skeleton(width: 48, height: 24),
              Expanded(child: Column(children: [Skeleton(width: 44, height: 44, circle: true), AppSpacing.gapSm, Skeleton(width: 70, height: 12)])),
            ],
          ),
        ],
      ),
    );
  }
}

/// Placeholder list of [MatchRow]s.
class MatchListSkeleton extends StatelessWidget {
  const MatchListSkeleton({super.key, this.count = 6});
  final int count;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Container(
      margin: AppSpacing.screenPadding,
      decoration: BoxDecoration(color: gs.surface, borderRadius: AppRadii.mdAll, border: Border.all(color: gs.border)),
      child: Column(
        children: [
          for (var i = 0; i < count; i++) ...[
            if (i > 0) Divider(color: gs.border, height: 1),
            const Padding(
              padding: EdgeInsets.all(AppSpacing.md),
              child: Row(
                children: [
                  Skeleton(width: 38, height: 14),
                  AppSpacing.gapLg,
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [Skeleton(width: 150, height: 12), AppSpacing.gapSm, Skeleton(width: 120, height: 12)],
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

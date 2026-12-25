import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/theme/app_theme.dart';
import '../../features/feed/feed_controller.dart';

/// Pull-to-refresh bound to the live feed: asks the server for a fresh
/// snapshot and settles when it arrives.
class FeedRefresh extends StatelessWidget {
  const FeedRefresh({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return RefreshIndicator.adaptive(
      color: gs.accent,
      backgroundColor: gs.surfaceRaised,
      onRefresh: () => context.read<FeedController>().refresh(),
      child: child,
    );
  }
}

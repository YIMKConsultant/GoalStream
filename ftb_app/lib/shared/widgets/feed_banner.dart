import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/theme/app_theme.dart';
import '../../features/feed/feed_controller.dart';

/// Shown above the content only when fixtures cannot load at all: the server
/// is unreachable, the connection dropped, or the server has no fixtures to
/// serve. Messages stay user-friendly — no server details are shown.
/// An upstream hiccup is not announced — the last good feed keeps showing.
class FeedBanner extends StatelessWidget {
  const FeedBanner({super.key});

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final feed = context.watch<FeedController>();
    String? message;
    if (feed.failed) {
      message = "Can't connect right now. Check your internet — reconnecting…";
    } else if (!feed.loading && !feed.connected && feed.matches.isNotEmpty) {
      message = 'Connection dropped — showing the last update while it reconnects.';
    } else if (feed.status != null && !feed.status!.hasRapidApiKey) {
      message = 'Matches are temporarily unavailable. Please check back soon.';
    }

    return AnimatedSize(
      duration: AppMotion.normal,
      curve: AppMotion.curve,
      child: message == null
          ? const SizedBox(width: double.infinity)
          : Container(
              width: double.infinity,
              margin: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.sm, AppSpacing.screen, 0),
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg, vertical: AppSpacing.md),
              decoration: BoxDecoration(
                color: gs.warning.withValues(alpha: 0.1),
                borderRadius: AppRadii.mdAll,
                border: Border.all(color: gs.warning.withValues(alpha: 0.25)),
              ),
              child: Row(
                children: [
                  Icon(Icons.wifi_off_rounded, size: AppSizes.iconMd, color: gs.warning),
                  AppSpacing.gapMd,
                  Expanded(child: Text(message, style: gs.bodySmall.copyWith(color: gs.warning.withValues(alpha: 0.9)))),
                ],
              ),
            ),
    );
  }
}

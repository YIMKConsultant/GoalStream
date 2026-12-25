import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../../core/utils/match_utils.dart';

enum LeagueBadgeSize { sm, md, lg }

/// A competition's badge. Its own logo sits on a white tile (league logos are
/// drawn for light backgrounds, and many vanish on dark navy); a country flag
/// sits in the accent-tinted tile. A globe stands in for international
/// competitions and a trophy for the rest when there is no image or it fails.
/// Mirrors the website's LeagueBadge.
class LeagueBadge extends StatelessWidget {
  const LeagueBadge({super.key, required this.logo, required this.country, this.size = LeagueBadgeSize.md});

  final String logo;
  final String country;
  final LeagueBadgeSize size;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final (box, radius, flagW, flagH, icon, pad) = switch (size) {
      LeagueBadgeSize.sm => (24.0, 6.0, 16.0, 12.0, 13.0, 3.0),
      LeagueBadgeSize.md => (44.0, 12.0, 28.0, 20.0, 20.0, 6.0),
      LeagueBadgeSize.lg => (56.0, 16.0, 36.0, 27.0, 26.0, 8.0),
    };
    final dpr = MediaQuery.devicePixelRatioOf(context);
    final isFlag = logo.contains('flagcdn.com');
    final fallbackIcon = Icon(
      MatchUtils.isInternational(country) ? Icons.public_rounded : Icons.emoji_events_rounded,
      size: icon,
      color: gs.accent,
    );
    final tinted = BoxDecoration(
      color: gs.accentSoft,
      borderRadius: BorderRadius.circular(radius),
      border: Border.all(color: gs.accent.withValues(alpha: 0.3)),
    );

    if (logo.isNotEmpty && !isFlag) {
      final inner = box - pad * 2;
      // The icon tile shows while the logo loads, and stays if it fails.
      return SizedBox.square(
        dimension: box,
        child: Stack(
          fit: StackFit.expand,
          children: [
            Container(alignment: Alignment.center, decoration: tinted, child: fallbackIcon),
            Image.network(
              logo,
              width: inner,
              height: inner,
              fit: BoxFit.contain,
              filterQuality: FilterQuality.high,
              cacheWidth: (inner * dpr).round(),
              errorBuilder: (_, __, ___) => const SizedBox.shrink(),
              frameBuilder: (_, child, frame, sync) => frame == null && !sync
                  ? const SizedBox.shrink()
                  : Container(
                      padding: EdgeInsets.all(pad),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(radius),
                        boxShadow: const [BoxShadow(color: Color(0x33000000), blurRadius: 3, offset: Offset(0, 1))],
                      ),
                      child: child,
                    ),
            ),
          ],
        ),
      );
    }

    return Container(
      width: box,
      height: box,
      alignment: Alignment.center,
      decoration: tinted,
      child: isFlag
          ? ClipRRect(
              borderRadius: BorderRadius.circular(2),
              child: Image.network(
                logo,
                width: flagW,
                height: flagH,
                fit: BoxFit.cover,
                filterQuality: FilterQuality.high,
                errorBuilder: (_, __, ___) => fallbackIcon,
              ),
            )
          : fallbackIcon,
    );
  }
}

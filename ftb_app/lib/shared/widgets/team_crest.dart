import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../models/team.dart';

/// A club crest that falls back to an initials disc when the image is
/// missing or fails to load.
class TeamCrest extends StatelessWidget {
  const TeamCrest({super.key, required this.team, this.size = AppSizes.crestMd});

  final Crested team;
  final double size;

  @override
  Widget build(BuildContext context) {
    final fallback = _Initials(text: team.shortName, size: size);
    if (team.logo.isEmpty) return fallback;
    return SizedBox.square(
      dimension: size,
      child: Image.network(
        team.logo,
        width: size,
        height: size,
        fit: BoxFit.contain,
        filterQuality: FilterQuality.high,
        // Decoded at the size it is drawn on this screen: sharp, and no bigger than needed.
        cacheWidth: (size * MediaQuery.devicePixelRatioOf(context)).ceil(),
        errorBuilder: (_, __, ___) => fallback,
        frameBuilder: (context, child, frame, sync) => AnimatedOpacity(
          opacity: sync || frame != null ? 1 : 0,
          duration: AppMotion.fast,
          child: child,
        ),
      ),
    );
  }
}

class _Initials extends StatelessWidget {
  const _Initials({required this.text, required this.size});

  final String text;
  final double size;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: gs.overlay,
        border: Border.all(color: gs.borderStrong),
      ),
      child: Padding(
        padding: EdgeInsets.all(size * 0.12),
        child: FittedBox(
          child: Text(text, style: gs.overline.copyWith(color: gs.textMuted)),
        ),
      ),
    );
  }
}

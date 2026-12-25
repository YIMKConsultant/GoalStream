import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import 'gradient_text.dart';

/// Big screen heading with an accented second word, e.g. "Live **Now**" —
/// the web's `wordmark-accent` treatment.
class ScreenTitle extends StatelessWidget {
  const ScreenTitle({super.key, required this.lead, this.accent, this.subtitle, this.trailing});

  final String lead;
  final String? accent;
  final String? subtitle;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Padding(
      padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.sm, AppSpacing.screen, 0),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  crossAxisAlignment: WrapCrossAlignment.end,
                  children: [
                    Text(accent == null ? lead : '$lead ', style: gs.headline.copyWith(fontSize: 25)),
                    if (accent != null) GradientText(accent!, style: gs.headline.copyWith(fontSize: 25)),
                  ],
                ),
                if (subtitle != null) ...[
                  AppSpacing.gapXs,
                  Text(subtitle!, style: gs.bodySmall.copyWith(color: gs.textMuted)),
                ],
              ],
            ),
          ),
          if (trailing != null) trailing!,
        ],
      ),
    );
  }
}

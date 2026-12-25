import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';

enum CountPillTone { live, upcoming, favorite, accent, neutral }

/// A small rounded count ("12 matches", "3").
class CountPill extends StatelessWidget {
  const CountPill(this.text, {super.key, this.tone = CountPillTone.neutral, this.solid = false});

  final String text;
  final CountPillTone tone;

  /// Solid fill (nav badges) instead of a tinted one.
  final bool solid;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final base = switch (tone) {
      CountPillTone.live => gs.live,
      CountPillTone.upcoming => gs.upcoming,
      CountPillTone.favorite => gs.favorite,
      CountPillTone.accent => gs.accent,
      CountPillTone.neutral => gs.textMuted,
    };
    final fg = solid
        ? (tone == CountPillTone.favorite || tone == CountPillTone.accent ? gs.onAccent : gs.textPrimary)
        : switch (tone) {
            CountPillTone.live => gs.liveSoft,
            CountPillTone.upcoming => gs.upcomingSoft,
            CountPillTone.neutral => gs.textSecondary,
            _ => base,
          };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm, vertical: AppSpacing.xxs),
      decoration: BoxDecoration(
        color: solid ? base : base.withValues(alpha: 0.18),
        borderRadius: AppRadii.pillAll,
      ),
      child: Text(text, style: gs.overline.copyWith(color: fg, fontFeatures: const [FontFeature.tabularFigures()])),
    );
  }
}

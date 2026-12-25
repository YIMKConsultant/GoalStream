import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../models/match.dart';
import 'live_dot.dart';

/// The status pill: LIVE (with minute), HT, FT or UPCOMING.
class StatusBadge extends StatelessWidget {
  const StatusBadge({super.key, required this.match, this.long = false});

  final Fixture match;

  /// "LIVE · 63'" / "HALF TIME" / "FULL TIME" instead of the short forms.
  final bool long;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final (text, bg, fg) = switch (match.status) {
      MatchStatus.live => (
          long ? (match.minute != null ? "LIVE · ${match.minute}'" : 'LIVE') : (match.minute != null ? "${match.minute}'" : 'LIVE'),
          gs.live,
          gs.textPrimary,
        ),
      MatchStatus.halfTime => (long ? 'HALF TIME' : 'HT', gs.halfTime, gs.onAccent),
      MatchStatus.finished => (long ? 'FULL TIME' : 'FT', gs.borderStrong, gs.textPrimary),
      MatchStatus.upcoming => ('UPCOMING', gs.upcoming, gs.textPrimary),
    };
    return Pulse(
      enabled: match.status == MatchStatus.live,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm, vertical: 3),
        decoration: BoxDecoration(color: bg, borderRadius: AppRadii.pillAll),
        child: Text(text, style: gs.overline.copyWith(color: fg)),
      ),
    );
  }
}

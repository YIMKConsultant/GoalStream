import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../../shared/models/models.dart';

/// "Waiting for support" / "Replied" / "Resolved" / "Closed" as a small pill.
class TicketStatusPill extends StatelessWidget {
  const TicketStatusPill({super.key, required this.ticket});

  final Ticket ticket;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final color = switch (ticket.status) {
      'open' => gs.warning,
      'answered' => gs.accentStrong,
      'resolved' => gs.success,
      _ => gs.textMuted,
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.14),
        borderRadius: AppRadii.pillAll,
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Text(ticket.statusLabel, style: gs.caption.copyWith(color: color, fontWeight: FontWeight.w800)),
    );
  }
}

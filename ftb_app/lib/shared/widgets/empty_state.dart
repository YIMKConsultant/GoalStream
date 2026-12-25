import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import 'app_card.dart';

/// "Nothing here" card with an icon, a message, and up to two actions.
class EmptyState extends StatelessWidget {
  const EmptyState({
    super.key,
    required this.icon,
    required this.title,
    this.message,
    this.primaryLabel,
    this.onPrimary,
    this.secondaryLabel,
    this.onSecondary,
    this.margin = const EdgeInsets.symmetric(horizontal: AppSpacing.screen),
  });

  final IconData icon;
  final String title;
  final String? message;
  final String? primaryLabel;
  final VoidCallback? onPrimary;
  final String? secondaryLabel;
  final VoidCallback? onSecondary;
  final EdgeInsetsGeometry margin;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return AppCard(
      margin: margin,
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.xl, vertical: AppSpacing.xxxl),
      child: SizedBox(
        width: double.infinity,
        child: Column(
          children: [
            Icon(icon, size: 36, color: gs.textFaint),
            AppSpacing.gapMd,
            Text(title, textAlign: TextAlign.center, style: gs.subtitle.copyWith(color: gs.textSecondary)),
            if (message != null) ...[
              AppSpacing.gapSm,
              Text(message!, textAlign: TextAlign.center, style: gs.bodySmall.copyWith(color: gs.textMuted)),
            ],
            if (primaryLabel != null || secondaryLabel != null) ...[
              AppSpacing.gapXl,
              Wrap(
                alignment: WrapAlignment.center,
                spacing: AppSpacing.sm,
                runSpacing: AppSpacing.sm,
                children: [
                  if (primaryLabel != null) FilledButton(onPressed: onPrimary, child: Text(primaryLabel!)),
                  if (secondaryLabel != null) OutlinedButton(onPressed: onSecondary, child: Text(secondaryLabel!)),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

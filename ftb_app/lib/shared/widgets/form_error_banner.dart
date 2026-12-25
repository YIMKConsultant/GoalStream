import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';

/// Inline error message for forms (wrong password, username taken…).
class FormErrorBanner extends StatelessWidget {
  const FormErrorBanner({super.key, required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.all(AppSpacing.md),
        decoration: BoxDecoration(
          color: gs.danger.withValues(alpha: 0.12),
          borderRadius: AppRadii.smAll,
          border: Border.all(color: gs.danger.withValues(alpha: 0.35)),
        ),
        child: Row(
          children: [
            Icon(Icons.error_outline_rounded, size: AppSizes.iconMd, color: gs.danger),
            AppSpacing.gapSm,
            Expanded(child: Text(message, style: gs.bodySmall.copyWith(color: gs.danger))),
          ],
        ),
      ),
    );
  }
}

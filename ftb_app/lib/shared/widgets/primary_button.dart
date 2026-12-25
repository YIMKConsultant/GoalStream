import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';

/// The logo's speed trail as the primary action (the web's `.btn-primary`).
class PrimaryButton extends StatelessWidget {
  const PrimaryButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.loading = false,
    this.expand = false,
    this.compact = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final bool loading;
  final bool expand;

  /// Smaller height for use inside cards.
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final enabled = onPressed != null && !loading;
    final height = compact ? 40.0 : AppSizes.buttonHeight;
    final content = loading
        ? SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2.4, color: gs.onAccent))
        : Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[Icon(icon, size: AppSizes.iconMd, color: gs.onAccent), AppSpacing.gapSm],
              Flexible(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: (compact ? gs.label.copyWith(fontSize: 13) : gs.subtitle).copyWith(color: gs.onAccent, fontWeight: FontWeight.w800),
                ),
              ),
            ],
          );

    return Semantics(
      button: true,
      enabled: enabled,
      label: label,
      child: AnimatedOpacity(
        duration: AppMotion.fast,
        opacity: enabled || loading ? 1 : 0.4,
        child: Container(
          height: height,
          width: expand ? double.infinity : null,
          decoration: BoxDecoration(
            gradient: gs.trail,
            borderRadius: AppRadii.smAll,
            boxShadow: enabled ? gs.brandGlow : null,
          ),
          child: Material(
            type: MaterialType.transparency,
            child: InkWell(
              onTap: enabled ? onPressed : null,
              borderRadius: AppRadii.smAll,
              child: Padding(
                padding: EdgeInsets.symmetric(horizontal: compact ? AppSpacing.lg : AppSpacing.xl),
                child: Center(widthFactor: 1, child: ExcludeSemantics(child: content)),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

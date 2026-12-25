import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';

/// The base surface for cards: dark fill, hairline border, rounded corners,
/// optional tap with ripple. [highlighted] draws the accent border + glow the
/// web uses for an active card.
class AppCard extends StatelessWidget {
  const AppCard({
    super.key,
    required this.child,
    this.onTap,
    this.onLongPress,
    this.padding = AppSpacing.cardPadding,
    this.highlighted = false,
    this.gradient,
    this.borderColor,
    this.radius = AppRadii.mdAll,
    this.margin,
  });

  final Widget child;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;
  final EdgeInsetsGeometry padding;
  final bool highlighted;
  final Gradient? gradient;
  final Color? borderColor;
  final BorderRadius radius;
  final EdgeInsetsGeometry? margin;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final border = borderColor ?? (highlighted ? gs.accent.withValues(alpha: 0.6) : gs.border);
    return Container(
      margin: margin,
      decoration: BoxDecoration(
        color: gradient == null ? gs.surface : null,
        gradient: gradient,
        borderRadius: radius,
        border: Border.all(color: border),
        boxShadow: highlighted ? gs.brandGlow : null,
      ),
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(
          onTap: onTap,
          onLongPress: onLongPress,
          borderRadius: radius,
          splashColor: gs.accentSoft,
          highlightColor: gs.overlay,
          child: Padding(padding: padding, child: child),
        ),
      ),
    );
  }
}

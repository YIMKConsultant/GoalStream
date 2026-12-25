import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';

/// A section title row: icon, title, optional count pill, optional action
/// ("See all →"), and an optional one-line description underneath.
class SectionHeader extends StatelessWidget {
  const SectionHeader({
    super.key,
    required this.title,
    this.icon,
    this.iconColor,
    this.leading,
    this.trailing,
    this.actionLabel,
    this.onAction,
    this.subtitle,
    this.padding = const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.xxl, AppSpacing.sm, AppSpacing.md),
  });

  final String title;
  final IconData? icon;
  final Color? iconColor;

  /// Custom leading widget (e.g. a [LiveDot]) instead of [icon].
  final Widget? leading;

  /// Usually a [CountPill].
  final Widget? trailing;
  final String? actionLabel;
  final VoidCallback? onAction;
  final String? subtitle;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Padding(
      padding: padding,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              if (leading != null) ...[leading!, AppSpacing.gapSm],
              if (leading == null && icon != null) ...[
                Icon(icon, size: AppSizes.iconMd, color: iconColor ?? gs.accent),
                AppSpacing.gapSm,
              ],
              Flexible(child: Text(title, style: gs.title, maxLines: 1, overflow: TextOverflow.ellipsis)),
              if (trailing != null) ...[AppSpacing.gapSm, trailing!],
              const Spacer(),
              if (actionLabel != null && onAction != null)
                TextButton(
                  onPressed: onAction,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(actionLabel!),
                      const SizedBox(width: AppSpacing.xxs),
                      const Icon(Icons.chevron_right_rounded, size: AppSizes.iconMd),
                    ],
                  ),
                ),
            ],
          ),
          if (subtitle != null)
            Padding(
              padding: const EdgeInsets.only(top: AppSpacing.xxs, right: AppSpacing.sm),
              child: Text(subtitle!, style: gs.bodySmall.copyWith(color: gs.textMuted)),
            ),
        ],
      ),
    );
  }
}

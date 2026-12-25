import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';

class SettingsItem {
  const SettingsItem({required this.icon, required this.label, this.value, this.onTap, this.color, this.iconColor, this.trailing});
  final IconData icon;
  final String label;
  final String? value;
  final VoidCallback? onTap;

  /// Text + icon colour (e.g. danger for "Sign out").
  final Color? color;
  final Color? iconColor;

  /// Replaces the chevron (e.g. a Switch).
  final Widget? trailing;
}

/// A grouped card of settings-style rows (iOS-like inset list).
class SettingsGroup extends StatelessWidget {
  const SettingsGroup({super.key, required this.items});

  final List<SettingsItem> items;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Container(
      margin: AppSpacing.screenPadding,
      decoration: BoxDecoration(color: gs.surface, borderRadius: AppRadii.mdAll, border: Border.all(color: gs.border)),
      clipBehavior: Clip.antiAlias,
      child: Material(
        type: MaterialType.transparency,
        child: Column(
          children: [
            for (var i = 0; i < items.length; i++) ...[
              if (i > 0) Divider(height: 1, indent: 56, color: gs.border),
              _Row(item: items[i]),
            ],
          ],
        ),
      ),
    );
  }
}

class _Row extends StatelessWidget {
  const _Row({required this.item});
  final SettingsItem item;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final fg = item.color ?? gs.textPrimary;
    return InkWell(
      onTap: item.onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: AppSizes.touchTarget + 4),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg, vertical: AppSpacing.sm),
          child: Row(
            children: [
              Icon(item.icon, size: AppSizes.iconMd, color: item.iconColor ?? item.color ?? gs.textSecondary),
              AppSpacing.gapLg,
              Expanded(child: Text(item.label, style: gs.body.copyWith(color: fg, fontWeight: FontWeight.w600))),
              if (item.value != null)
                Flexible(
                  child: Text(
                    item.value!,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.right,
                    style: gs.bodySmall.copyWith(color: gs.textMuted),
                  ),
                ),
              if (item.trailing != null)
                item.trailing!
              else if (item.onTap != null) ...[
                AppSpacing.gapXs,
                Icon(Icons.chevron_right_rounded, color: gs.textFaint),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/theme/app_theme.dart';

class ChipItem<T> {
  const ChipItem({required this.value, required this.label, this.leading, this.count});
  final T value;
  final String label;
  final Widget? leading;
  final int? count;
}

/// A horizontally scrolling row of selectable chips (league filter, tabs).
class ChipBar<T> extends StatelessWidget {
  const ChipBar({
    super.key,
    required this.items,
    required this.selected,
    required this.onSelected,
    this.padding = const EdgeInsets.symmetric(horizontal: AppSpacing.screen),
  });

  final List<ChipItem<T>> items;
  final T selected;
  final ValueChanged<T> onSelected;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 44,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: padding,
        itemCount: items.length,
        separatorBuilder: (_, __) => AppSpacing.gapSm,
        itemBuilder: (context, i) {
          final item = items[i];
          return GsChip(
            label: item.label,
            leading: item.leading,
            count: item.count,
            selected: item.value == selected,
            onTap: () {
              HapticFeedback.selectionClick();
              onSelected(item.value);
            },
          );
        },
      ),
    );
  }
}

/// One selectable chip, styled like the web's filter pills.
class GsChip extends StatelessWidget {
  const GsChip({super.key, required this.label, required this.selected, required this.onTap, this.leading, this.count});

  final String label;
  final bool selected;
  final VoidCallback onTap;
  final Widget? leading;
  final int? count;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final fg = selected ? gs.accentStrong : gs.textSecondary;
    return AnimatedContainer(
      duration: AppMotion.fast,
      decoration: BoxDecoration(
        color: selected ? gs.accentSoft : gs.surface,
        borderRadius: AppRadii.smAll,
        border: Border.all(color: selected ? gs.accent.withValues(alpha: 0.4) : gs.borderStrong),
      ),
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(
          onTap: onTap,
          borderRadius: AppRadii.smAll,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (leading != null) ...[leading!, const SizedBox(width: 6)],
                Text(label, style: gs.label.copyWith(fontSize: 12, color: fg)),
                if (count != null) ...[
                  const SizedBox(width: 6),
                  Text('$count', style: gs.caption.copyWith(color: fg.withValues(alpha: 0.7), fontFeatures: const [FontFeature.tabularFigures()])),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

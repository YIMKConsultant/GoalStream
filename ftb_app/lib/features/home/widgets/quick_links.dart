import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';
import '../../../shared/widgets/app_card.dart';

class QuickLink {
  const QuickLink({required this.icon, required this.label, required this.onTap, this.color, this.caption});
  final IconData icon;
  final String label;
  final String? caption;
  final Color? color;
  final VoidCallback onTap;
}

/// A row of shortcut tiles (Teams, Favorites, Search…).
class QuickLinks extends StatelessWidget {
  const QuickLinks({super.key, required this.links});

  final List<QuickLink> links;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Padding(
      padding: AppSpacing.screenPadding,
      child: Row(
        children: [
          for (var i = 0; i < links.length; i++) ...[
            if (i > 0) AppSpacing.gapSm,
            Expanded(
              child: AppCard(
                onTap: links[i].onTap,
                padding: const EdgeInsets.symmetric(vertical: AppSpacing.md, horizontal: AppSpacing.sm),
                child: Column(
                  children: [
                    Icon(links[i].icon, color: links[i].color ?? gs.accent, size: AppSizes.iconLg),
                    AppSpacing.gapXs,
                    Text(links[i].label, maxLines: 1, overflow: TextOverflow.ellipsis, style: gs.label.copyWith(color: gs.textPrimary)),
                    if (links[i].caption != null) Text(links[i].caption!, maxLines: 1, overflow: TextOverflow.ellipsis, style: gs.caption),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

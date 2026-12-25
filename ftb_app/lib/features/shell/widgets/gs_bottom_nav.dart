import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';

class NavTab {
  const NavTab({required this.label, required this.icon, required this.activeIcon, this.badge, this.badgeIsLive = false});
  final String label;
  final IconData icon;
  final IconData activeIcon;

  /// Count shown on the icon (hidden when null or 0).
  final int? badge;
  final bool badgeIsLive;
}

/// The bottom tab bar.
class GsBottomNav extends StatelessWidget {
  const GsBottomNav({super.key, required this.tabs, required this.index, required this.onSelect});

  final List<NavTab> tabs;
  final int index;
  final ValueChanged<int> onSelect;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: gs.surface,
        border: Border(top: BorderSide(color: gs.border)),
      ),
      child: NavigationBarTheme(
        data: NavigationBarThemeData(
          height: AppSizes.navBarHeight,
          backgroundColor: gs.surface,
          surfaceTintColor: Colors.transparent,
          indicatorColor: gs.accentSoft,
          indicatorShape: const RoundedRectangleBorder(borderRadius: AppRadii.mdAll),
          labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
          labelTextStyle: WidgetStateProperty.resolveWith(
            (s) => gs.caption.copyWith(
              fontWeight: FontWeight.w700,
              color: s.contains(WidgetState.selected) ? gs.accentStrong : gs.textMuted,
            ),
          ),
          iconTheme: WidgetStateProperty.resolveWith(
            (s) => IconThemeData(
              size: AppSizes.iconLg,
              color: s.contains(WidgetState.selected) ? gs.accentStrong : gs.textMuted,
            ),
          ),
        ),
        child: NavigationBar(
          selectedIndex: index,
          onDestinationSelected: onSelect,
          elevation: 0,
          destinations: [
            for (final t in tabs)
              NavigationDestination(
                label: t.label,
                tooltip: t.label,
                icon: _badged(context, t, Icon(t.icon)),
                selectedIcon: _badged(context, t, Icon(t.activeIcon)),
              ),
          ],
        ),
      ),
    );
  }

  Widget _badged(BuildContext context, NavTab t, Widget icon) {
    final n = t.badge ?? 0;
    if (n <= 0) return icon;
    final gs = context.gs;
    return Badge(
      label: Text(n > 99 ? '99+' : '$n'),
      backgroundColor: t.badgeIsLive ? gs.live : gs.accent,
      textColor: t.badgeIsLive ? gs.textPrimary : gs.onAccent,
      textStyle: gs.overline,
      child: icon,
    );
  }
}

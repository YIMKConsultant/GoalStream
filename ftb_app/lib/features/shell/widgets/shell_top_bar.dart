import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../core/routing/app_nav.dart';
import '../../../core/theme/app_theme.dart';
import '../../../shared/widgets/app_logo.dart';
import '../../favorites/favorites_controller.dart';

/// The branded bar above the tabs: logo, live scores, news, search, favourites.
class ShellTopBar extends StatelessWidget {
  const ShellTopBar({super.key, required this.onLogoTap});

  final VoidCallback onLogoTap;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final favCount = context.select<FavoritesController, int>((c) => c.count);
    return SizedBox(
      height: AppSizes.appBarHeight,
      child: Padding(
        padding: const EdgeInsets.only(left: AppSpacing.screen, right: AppSpacing.xs),
        child: Row(
          children: [
            Semantics(
              button: true,
              label: 'GoalStream home',
              child: GestureDetector(onTap: onLogoTap, child: const AppLogo(height: AppSizes.logoMarkSm)),
            ),
            const Spacer(),
            IconButton(
              tooltip: 'Live scores',
              onPressed: () => AppNav.openScores(context),
              icon: Icon(Icons.scoreboard_outlined, color: gs.textPrimary),
            ),
            IconButton(
              tooltip: 'News',
              onPressed: () => AppNav.openNews(context),
              icon: Icon(Icons.newspaper_rounded, color: gs.textPrimary),
            ),
            IconButton(
              tooltip: 'Search',
              onPressed: () => AppNav.openSearch(context),
              icon: Icon(Icons.search_rounded, color: gs.textPrimary),
            ),
            IconButton(
              tooltip: 'Favorites',
              onPressed: () => AppNav.openFavorites(context),
              icon: Badge(
                isLabelVisible: favCount > 0,
                label: Text('$favCount'),
                backgroundColor: gs.favorite,
                textColor: gs.onAccent,
                textStyle: gs.overline,
                child: Icon(Icons.star_outline_rounded, color: gs.textPrimary),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

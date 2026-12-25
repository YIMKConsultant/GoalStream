import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../core/theme/app_theme.dart';
import '../../features/favorites/favorites_controller.dart';
import '../../features/feed/feed_controller.dart';
import '../models/models.dart';

/// The favourite star. Safe inside a tappable card: it handles its own tap.
class FavoriteButton extends StatelessWidget {
  const FavoriteButton({super.key, required this.matchId, this.size = AppSizes.iconMd, this.filledBackground = false});

  final String matchId;
  final double size;

  /// Draw a subtle tile behind the icon (match page header).
  final bool filledBackground;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final fav = context.select<FavoritesController, bool>((c) => c.isFavorite(matchId));
    return IconButton(
      tooltip: fav ? 'Remove from favorites' : 'Add to favorites',
      isSelected: fav,
      style: filledBackground
          ? IconButton.styleFrom(backgroundColor: gs.overlay, shape: const RoundedRectangleBorder(borderRadius: AppRadii.smAll))
          : null,
      onPressed: () {
        HapticFeedback.selectionClick();
        Fixture? match;
        for (final m in context.read<FeedController>().matches) {
          if (m.id == matchId) {
            match = m;
            break;
          }
        }
        final added = context.read<FavoritesController>().toggle(matchId, match: match);
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(SnackBar(
            content: Text(added ? 'Added to favorites' : 'Removed from favorites'),
            duration: const Duration(milliseconds: 1400),
          ));
      },
      icon: AnimatedSwitcher(
        duration: AppMotion.fast,
        transitionBuilder: (child, anim) => ScaleTransition(scale: anim, child: child),
        child: Icon(
          fav ? Icons.star_rounded : Icons.star_outline_rounded,
          key: ValueKey(fav),
          size: size,
          color: fav ? gs.favorite : gs.textMuted,
        ),
      ),
    );
  }
}

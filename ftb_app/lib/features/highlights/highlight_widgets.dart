import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../../shared/models/models.dart';

/// A highlight's large thumbnail, or the smaller one when a video has no
/// large one.
class HighlightThumbnail extends StatelessWidget {
  const HighlightThumbnail({super.key, required this.item});
  final Highlight item;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final placeholder =
        Container(color: gs.surfaceRaised, alignment: Alignment.center, child: Icon(Icons.smart_display_outlined, color: gs.textFaint));
    return LayoutBuilder(builder: (context, box) {
      final width = box.maxWidth.isFinite ? (box.maxWidth * MediaQuery.devicePixelRatioOf(context)).round() : null;
      Widget image(String url, Widget Function() onError) => Image.network(
            url,
            fit: BoxFit.cover,
            cacheWidth: width,
            filterQuality: FilterQuality.high,
            loadingBuilder: (_, child, progress) => progress == null ? child : placeholder,
            errorBuilder: (_, __, ___) => onError(),
          );
      return image(item.thumbnail, () => image(item.thumbnailFallback, () => placeholder));
    });
  }
}

/// A competition's logo on a small white tile (league logos are drawn for
/// light backgrounds); a trophy when it has none or the image fails — as on
/// the website.
class CompetitionBadge extends StatelessWidget {
  const CompetitionBadge({super.key, required this.logo, this.size = 18});
  final String logo;
  final double size;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final trophy = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: gs.accentSoft, borderRadius: BorderRadius.circular(size * 0.22)),
      child: Icon(Icons.emoji_events_rounded, size: size * 0.7, color: gs.accent),
    );
    if (logo.isEmpty) return trophy;
    return Image.network(
      logo,
      fit: BoxFit.contain,
      filterQuality: FilterQuality.high,
      frameBuilder: (_, child, __, ___) => Container(
        width: size,
        height: size,
        padding: EdgeInsets.all(size * 0.08),
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(size * 0.22)),
        child: child,
      ),
      errorBuilder: (_, __, ___) => trophy,
    );
  }
}

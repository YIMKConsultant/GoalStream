import 'package:flutter/material.dart';

import '../../core/branding/brand_assets.dart';
import '../../core/theme/app_theme.dart';
import 'gradient_text.dart';

/// "Goal" in white, "Stream" running through the logo's trail gradient —
/// set as text so it stays sharp at any size.
class Wordmark extends StatelessWidget {
  const Wordmark({super.key, this.fontSize = 22});

  final double fontSize;

  @override
  Widget build(BuildContext context) {
    final style = context.gs.headline.copyWith(fontSize: fontSize, fontWeight: FontWeight.w900, height: 1);
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(BrandAssets.wordmarkLead, style: style),
        GradientText(BrandAssets.wordmarkAccent, style: style),
      ],
    );
  }
}

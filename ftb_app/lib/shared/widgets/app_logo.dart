import 'package:flutter/material.dart';

import '../../core/branding/brand_assets.dart';
import '../../core/theme/app_theme.dart';
import 'wordmark.dart';

enum AppLogoVariant {
  /// Just the mark (ball + trail + goal).
  mark,

  /// Mark followed by the text wordmark, in one row — app bars.
  horizontal,

  /// The stacked lockup artwork with tagline — splash, sign-in.
  stacked,
}

/// The GoalStream logo, in every form the app needs. Always use this widget
/// instead of loading the image directly, so a logo swap is one file change
/// (see [BrandAssets]).
class AppLogo extends StatelessWidget {
  const AppLogo({
    super.key,
    this.variant = AppLogoVariant.horizontal,
    this.height = AppSizes.logoMarkSm,
  });

  const AppLogo.mark({super.key, this.height = AppSizes.logoMarkMd}) : variant = AppLogoVariant.mark;

  const AppLogo.stacked({super.key, this.height = 160}) : variant = AppLogoVariant.stacked;

  final AppLogoVariant variant;

  /// Height of the artwork. For [AppLogoVariant.horizontal] the wordmark is
  /// sized relative to it.
  final double height;

  @override
  Widget build(BuildContext context) {
    switch (variant) {
      case AppLogoVariant.mark:
        return _image(BrandAssets.mark);
      case AppLogoVariant.stacked:
        return _image(BrandAssets.lockup);
      case AppLogoVariant.horizontal:
        return Semantics(
          label: BrandAssets.appName,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              ExcludeSemantics(child: _image(BrandAssets.mark)),
              SizedBox(width: height * 0.3),
              ExcludeSemantics(child: Wordmark(fontSize: height * 0.72)),
            ],
          ),
        );
    }
  }

  Widget _image(String asset) => Image.asset(
        asset,
        height: height,
        fit: BoxFit.contain,
        filterQuality: FilterQuality.medium,
        semanticLabel: variant == AppLogoVariant.horizontal ? null : BrandAssets.appName,
      );
}

import 'package:flutter/material.dart';

import 'app_colors.dart';

/// Type scale. The web app uses the platform system font (system-ui), so the
/// mobile app does too: Roboto on Android, SF Pro on iOS. Set [fontFamily]
/// to a bundled font's family name to change it everywhere.
abstract final class AppTypography {
  static const String? fontFamily = null;

  static const List<FontFeature> _tabular = [FontFeature.tabularFigures()];

  static const TextStyle display = TextStyle(
    fontFamily: fontFamily,
    fontSize: 28,
    height: 1.1,
    fontWeight: FontWeight.w900,
    letterSpacing: -0.6,
    color: AppColors.textPrimary,
  );

  static const TextStyle headline = TextStyle(
    fontFamily: fontFamily,
    fontSize: 21,
    height: 1.15,
    fontWeight: FontWeight.w800,
    letterSpacing: -0.3,
    color: AppColors.textPrimary,
  );

  static const TextStyle title = TextStyle(
    fontFamily: fontFamily,
    fontSize: 16,
    height: 1.25,
    fontWeight: FontWeight.w700,
    color: AppColors.textPrimary,
  );

  static const TextStyle subtitle = TextStyle(
    fontFamily: fontFamily,
    fontSize: 15,
    height: 1.3,
    fontWeight: FontWeight.w700,
    color: AppColors.textPrimary,
  );

  static const TextStyle body = TextStyle(
    fontFamily: fontFamily,
    fontSize: 14,
    height: 1.4,
    fontWeight: FontWeight.w400,
    color: AppColors.textPrimary,
  );

  static const TextStyle bodySmall = TextStyle(
    fontFamily: fontFamily,
    fontSize: 12,
    height: 1.35,
    fontWeight: FontWeight.w500,
    color: AppColors.textSecondary,
  );

  static const TextStyle label = TextStyle(
    fontFamily: fontFamily,
    fontSize: 11,
    height: 1.2,
    fontWeight: FontWeight.w700,
    letterSpacing: 0.2,
    color: AppColors.textSecondary,
  );

  static const TextStyle caption = TextStyle(
    fontFamily: fontFamily,
    fontSize: 10.5,
    height: 1.25,
    fontWeight: FontWeight.w500,
    color: AppColors.textMuted,
  );

  static const TextStyle overline = TextStyle(
    fontFamily: fontFamily,
    fontSize: 9.5,
    height: 1.2,
    fontWeight: FontWeight.w800,
    letterSpacing: 0.6,
    color: AppColors.textPrimary,
  );

  /// Big scoreboard digits.
  static const TextStyle score = TextStyle(
    fontFamily: fontFamily,
    fontSize: 34,
    height: 1,
    fontWeight: FontWeight.w900,
    letterSpacing: -1,
    color: AppColors.textPrimary,
    fontFeatures: _tabular,
  );

  /// Card-sized score / kickoff time.
  static const TextStyle scoreSmall = TextStyle(
    fontFamily: fontFamily,
    fontSize: 21,
    height: 1,
    fontWeight: FontWeight.w900,
    color: AppColors.textPrimary,
    fontFeatures: _tabular,
  );

  static const TextStyle numeric = TextStyle(
    fontFamily: fontFamily,
    fontSize: 12,
    fontWeight: FontWeight.w700,
    color: AppColors.textPrimary,
    fontFeatures: _tabular,
  );

  static TextTheme get textTheme => const TextTheme(
        displayLarge: display,
        displayMedium: display,
        displaySmall: headline,
        headlineLarge: headline,
        headlineMedium: headline,
        headlineSmall: title,
        titleLarge: title,
        titleMedium: subtitle,
        titleSmall: label,
        bodyLarge: body,
        bodyMedium: body,
        bodySmall: bodySmall,
        labelLarge: subtitle,
        labelMedium: label,
        labelSmall: caption,
      );
}

import 'package:flutter/cupertino.dart' show CupertinoPageTransitionsBuilder;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'app_colors.dart';
import 'app_spacing.dart';
import 'app_typography.dart';
import 'gs_theme.dart';

export 'app_colors.dart';
export 'app_spacing.dart';
export 'app_typography.dart';
export 'gs_theme.dart';

/// The one place the app's [ThemeData] is built.
///
/// Material components (buttons, inputs, sheets, snack bars, tabs…) are styled
/// here from the GoalStream tokens, so screens use stock widgets and still
/// look branded. Custom widgets read [GsTheme] via `context.gs`.
abstract final class AppTheme {
  static const GsTheme tokens = GsTheme.dark;

  static SystemUiOverlayStyle get systemOverlay => const SystemUiOverlayStyle(
        statusBarColor: Colors.transparent,
        statusBarIconBrightness: Brightness.light,
        statusBarBrightness: Brightness.dark,
        systemNavigationBarColor: AppColors.pitch800,
        systemNavigationBarIconBrightness: Brightness.light,
      );

  static ThemeData get dark {
    const t = tokens;
    final scheme = ColorScheme.fromSeed(
      seedColor: t.accent,
      brightness: Brightness.dark,
    ).copyWith(
      primary: t.accent,
      onPrimary: t.onAccent,
      secondary: t.success,
      onSecondary: t.onAccent,
      tertiary: t.upcoming,
      error: t.danger,
      onError: t.onAccent,
      surface: t.surface,
      onSurface: t.textPrimary,
      onSurfaceVariant: t.textSecondary,
      outline: t.borderStrong,
      outlineVariant: t.border,
      surfaceContainerLowest: t.surfaceSunken,
      surfaceContainerLow: t.background,
      surfaceContainer: t.surface,
      surfaceContainerHigh: t.surfaceRaised,
      surfaceContainerHighest: t.surfaceRaised,
    );

    const buttonShape = RoundedRectangleBorder(borderRadius: AppRadii.smAll);
    const buttonSize = Size(AppSizes.touchTarget, AppSizes.buttonHeight);

    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      colorScheme: scheme,
      fontFamily: AppTypography.fontFamily,
      textTheme: AppTypography.textTheme,
      scaffoldBackgroundColor: t.background,
      canvasColor: t.background,
      materialTapTargetSize: MaterialTapTargetSize.padded,
      visualDensity: VisualDensity.standard,
      extensions: const [t],
      pageTransitionsTheme: const PageTransitionsTheme(
        builders: {
          TargetPlatform.android: ZoomPageTransitionsBuilder(),
          TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
        },
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: t.background,
        surfaceTintColor: Colors.transparent,
        foregroundColor: t.textPrimary,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        titleTextStyle: t.title,
        systemOverlayStyle: systemOverlay,
        iconTheme: IconThemeData(color: t.textPrimary, size: AppSizes.iconLg),
      ),
      iconTheme: IconThemeData(color: t.textSecondary, size: AppSizes.iconMd),
      dividerTheme: DividerThemeData(color: t.border, thickness: 1, space: 1),
      cardTheme: CardThemeData(
        color: t.surface,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: AppRadii.mdAll,
          side: BorderSide(color: t.border),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: t.accent,
          foregroundColor: t.onAccent,
          disabledBackgroundColor: t.overlay,
          minimumSize: buttonSize,
          shape: buttonShape,
          textStyle: t.subtitle,
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.xl),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: t.textPrimary,
          side: BorderSide(color: t.borderStrong),
          minimumSize: buttonSize,
          shape: buttonShape,
          textStyle: t.subtitle,
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.xl),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: t.accentStrong,
          minimumSize: const Size(AppSizes.touchTarget, AppSizes.touchTarget),
          textStyle: t.label.copyWith(fontSize: 13),
          shape: buttonShape,
        ),
      ),
      iconButtonTheme: IconButtonThemeData(
        style: IconButton.styleFrom(
          foregroundColor: t.textSecondary,
          minimumSize: const Size(AppSizes.touchTarget, AppSizes.touchTarget),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: t.surface,
        hintStyle: t.body.copyWith(color: t.textFaint),
        labelStyle: t.label,
        floatingLabelStyle: t.label.copyWith(color: t.accentStrong),
        prefixIconColor: t.textMuted,
        suffixIconColor: t.textMuted,
        contentPadding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg, vertical: AppSpacing.md + 2),
        border: OutlineInputBorder(borderRadius: AppRadii.mdAll, borderSide: BorderSide(color: t.borderStrong)),
        enabledBorder: OutlineInputBorder(borderRadius: AppRadii.mdAll, borderSide: BorderSide(color: t.borderStrong)),
        focusedBorder: OutlineInputBorder(borderRadius: AppRadii.mdAll, borderSide: BorderSide(color: t.accent, width: 1.4)),
        errorBorder: OutlineInputBorder(borderRadius: AppRadii.mdAll, borderSide: BorderSide(color: t.danger)),
        focusedErrorBorder: OutlineInputBorder(borderRadius: AppRadii.mdAll, borderSide: BorderSide(color: t.danger, width: 1.4)),
        errorStyle: t.caption.copyWith(color: t.danger),
      ),
      textSelectionTheme: TextSelectionThemeData(
        cursorColor: t.accent,
        selectionColor: t.accentSoft,
        selectionHandleColor: t.accent,
      ),
      progressIndicatorTheme: ProgressIndicatorThemeData(color: t.accent, linearTrackColor: t.overlay),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: t.surfaceRaised,
        contentTextStyle: t.body,
        actionTextColor: t.accentStrong,
        shape: RoundedRectangleBorder(
          borderRadius: AppRadii.mdAll,
          side: BorderSide(color: t.borderStrong),
        ),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: t.surface,
        surfaceTintColor: Colors.transparent,
        showDragHandle: true,
        dragHandleColor: t.textFaint,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadii.xl)),
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: t.surface,
        surfaceTintColor: Colors.transparent,
        titleTextStyle: t.title,
        contentTextStyle: t.bodySmall,
        shape: const RoundedRectangleBorder(borderRadius: AppRadii.lgAll),
      ),
      tabBarTheme: TabBarThemeData(
        labelColor: t.accentStrong,
        unselectedLabelColor: t.textMuted,
        labelStyle: t.label.copyWith(fontSize: 13),
        unselectedLabelStyle: t.label.copyWith(fontSize: 13),
        indicatorColor: t.accent,
        indicatorSize: TabBarIndicatorSize.label,
        dividerColor: t.border,
        overlayColor: WidgetStatePropertyAll(t.overlay),
      ),
      listTileTheme: ListTileThemeData(
        iconColor: t.textSecondary,
        textColor: t.textPrimary,
        titleTextStyle: t.subtitle,
        subtitleTextStyle: t.bodySmall,
        minVerticalPadding: AppSpacing.md,
        contentPadding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? t.onAccent : t.textMuted),
        trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? t.accent : t.overlay),
      ),
    );
  }
}

import 'package:flutter/material.dart';

import 'app_colors.dart';
import 'app_typography.dart';

/// GoalStream design tokens as a [ThemeExtension], so every widget reads them
/// from the theme (`context.gs`) rather than from constants — swap the
/// instance in `app_theme.dart` and the whole app follows.
@immutable
class GsTheme extends ThemeExtension<GsTheme> {
  const GsTheme({
    required this.background,
    required this.surface,
    required this.surfaceRaised,
    required this.surfaceSunken,
    required this.border,
    required this.borderStrong,
    required this.overlay,
    required this.textPrimary,
    required this.textSecondary,
    required this.textMuted,
    required this.textFaint,
    required this.accent,
    required this.accentStrong,
    required this.accentSoft,
    required this.onAccent,
    required this.live,
    required this.liveSoft,
    required this.halfTime,
    required this.upcoming,
    required this.upcomingSoft,
    required this.favorite,
    required this.success,
    required this.danger,
    required this.warning,
    required this.homeSide,
    required this.awaySide,
    required this.trail,
    required this.trailSoft,
    required this.brandGlow,
    required this.onVideo,
    required this.videoScrim,
    required this.display,
    required this.headline,
    required this.title,
    required this.subtitle,
    required this.body,
    required this.bodySmall,
    required this.label,
    required this.caption,
    required this.overline,
    required this.score,
    required this.scoreSmall,
    required this.numeric,
  });

  // Surfaces
  final Color background;
  final Color surface;
  final Color surfaceRaised;
  final Color surfaceSunken;
  final Color border;
  final Color borderStrong;
  final Color overlay;

  // Text
  final Color textPrimary;
  final Color textSecondary;
  final Color textMuted;
  final Color textFaint;

  // Accent
  final Color accent;
  final Color accentStrong;
  final Color accentSoft;
  final Color onAccent;

  // Status
  final Color live;
  final Color liveSoft;
  final Color halfTime;
  final Color upcoming;
  final Color upcomingSoft;
  final Color favorite;
  final Color success;
  final Color danger;
  final Color warning;

  // Home / away accents (stat bars, H2H)
  final Color homeSide;
  final Color awaySide;

  // Gradients & effects
  final Gradient trail;
  final Gradient trailSoft;
  final List<BoxShadow> brandGlow;

  // Video player overlay
  final Color onVideo;
  final Color videoScrim;

  // Typography
  final TextStyle display;
  final TextStyle headline;
  final TextStyle title;
  final TextStyle subtitle;
  final TextStyle body;
  final TextStyle bodySmall;
  final TextStyle label;
  final TextStyle caption;
  final TextStyle overline;
  final TextStyle score;
  final TextStyle scoreSmall;
  final TextStyle numeric;

  /// The GoalStream dark identity (the only theme the web app has).
  static const GsTheme dark = GsTheme(
    background: AppColors.pitch900,
    surface: AppColors.pitch800,
    surfaceRaised: AppColors.pitch700,
    surfaceSunken: AppColors.ink950,
    border: AppColors.border,
    borderStrong: AppColors.borderStrong,
    overlay: AppColors.overlay,
    textPrimary: AppColors.textPrimary,
    textSecondary: AppColors.textSecondary,
    textMuted: AppColors.textMuted,
    textFaint: AppColors.textFaint,
    accent: AppColors.brand400,
    accentStrong: AppColors.brand300,
    accentSoft: Color(0x2622C8E8), // brand400 @ 15%
    onAccent: AppColors.ink950,
    live: AppColors.live,
    liveSoft: AppColors.liveSoft,
    halfTime: AppColors.halfTime,
    upcoming: AppColors.upcoming,
    upcomingSoft: AppColors.upcomingSoft,
    favorite: AppColors.favorite,
    success: AppColors.success,
    danger: AppColors.danger,
    warning: AppColors.warning,
    homeSide: AppColors.goalLime,
    awaySide: AppColors.goalBlue,
    trail: AppColors.trail,
    trailSoft: AppColors.trailSoft,
    brandGlow: [BoxShadow(color: Color(0x4722C8E8), blurRadius: 18)],
    onVideo: AppColors.white,
    videoScrim: Color(0xFF000000),
    display: AppTypography.display,
    headline: AppTypography.headline,
    title: AppTypography.title,
    subtitle: AppTypography.subtitle,
    body: AppTypography.body,
    bodySmall: AppTypography.bodySmall,
    label: AppTypography.label,
    caption: AppTypography.caption,
    overline: AppTypography.overline,
    score: AppTypography.score,
    scoreSmall: AppTypography.scoreSmall,
    numeric: AppTypography.numeric,
  );

  @override
  GsTheme copyWith({
    Color? background,
    Color? surface,
    Color? surfaceRaised,
    Color? accent,
    Color? accentStrong,
    Color? live,
    Gradient? trail,
  }) {
    return GsTheme(
      background: background ?? this.background,
      surface: surface ?? this.surface,
      surfaceRaised: surfaceRaised ?? this.surfaceRaised,
      surfaceSunken: surfaceSunken,
      border: border,
      borderStrong: borderStrong,
      overlay: overlay,
      textPrimary: textPrimary,
      textSecondary: textSecondary,
      textMuted: textMuted,
      textFaint: textFaint,
      accent: accent ?? this.accent,
      accentStrong: accentStrong ?? this.accentStrong,
      accentSoft: accentSoft,
      onAccent: onAccent,
      live: live ?? this.live,
      liveSoft: liveSoft,
      halfTime: halfTime,
      upcoming: upcoming,
      upcomingSoft: upcomingSoft,
      favorite: favorite,
      success: success,
      danger: danger,
      warning: warning,
      homeSide: homeSide,
      awaySide: awaySide,
      trail: trail ?? this.trail,
      trailSoft: trailSoft,
      brandGlow: brandGlow,
      onVideo: onVideo,
      videoScrim: videoScrim,
      display: display,
      headline: headline,
      title: title,
      subtitle: subtitle,
      body: body,
      bodySmall: bodySmall,
      label: label,
      caption: caption,
      overline: overline,
      score: score,
      scoreSmall: scoreSmall,
      numeric: numeric,
    );
  }

  @override
  GsTheme lerp(ThemeExtension<GsTheme>? other, double t) {
    if (other is! GsTheme) return this;
    Color c(Color a, Color b) => Color.lerp(a, b, t)!;
    TextStyle s(TextStyle a, TextStyle b) => TextStyle.lerp(a, b, t)!;
    return GsTheme(
      background: c(background, other.background),
      surface: c(surface, other.surface),
      surfaceRaised: c(surfaceRaised, other.surfaceRaised),
      surfaceSunken: c(surfaceSunken, other.surfaceSunken),
      border: c(border, other.border),
      borderStrong: c(borderStrong, other.borderStrong),
      overlay: c(overlay, other.overlay),
      textPrimary: c(textPrimary, other.textPrimary),
      textSecondary: c(textSecondary, other.textSecondary),
      textMuted: c(textMuted, other.textMuted),
      textFaint: c(textFaint, other.textFaint),
      accent: c(accent, other.accent),
      accentStrong: c(accentStrong, other.accentStrong),
      accentSoft: c(accentSoft, other.accentSoft),
      onAccent: c(onAccent, other.onAccent),
      live: c(live, other.live),
      liveSoft: c(liveSoft, other.liveSoft),
      halfTime: c(halfTime, other.halfTime),
      upcoming: c(upcoming, other.upcoming),
      upcomingSoft: c(upcomingSoft, other.upcomingSoft),
      favorite: c(favorite, other.favorite),
      success: c(success, other.success),
      danger: c(danger, other.danger),
      warning: c(warning, other.warning),
      homeSide: c(homeSide, other.homeSide),
      awaySide: c(awaySide, other.awaySide),
      trail: Gradient.lerp(trail, other.trail, t) ?? other.trail,
      trailSoft: Gradient.lerp(trailSoft, other.trailSoft, t) ?? other.trailSoft,
      brandGlow: BoxShadow.lerpList(brandGlow, other.brandGlow, t) ?? other.brandGlow,
      onVideo: c(onVideo, other.onVideo),
      videoScrim: c(videoScrim, other.videoScrim),
      display: s(display, other.display),
      headline: s(headline, other.headline),
      title: s(title, other.title),
      subtitle: s(subtitle, other.subtitle),
      body: s(body, other.body),
      bodySmall: s(bodySmall, other.bodySmall),
      label: s(label, other.label),
      caption: s(caption, other.caption),
      overline: s(overline, other.overline),
      score: s(score, other.score),
      scoreSmall: s(scoreSmall, other.scoreSmall),
      numeric: s(numeric, other.numeric),
    );
  }
}

/// `context.gs.accent`, `context.gs.title`, …
extension GsThemeContext on BuildContext {
  GsTheme get gs => Theme.of(this).extension<GsTheme>() ?? GsTheme.dark;
}

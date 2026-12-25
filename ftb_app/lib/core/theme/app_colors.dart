import 'package:flutter/material.dart';

/// GoalStream palette — the same values as the web app's `index.css`, which
/// were sampled from the logo: the deep navy of the goal frame and the
/// lime → cyan → blue speed trail.
///
/// Widgets never use these directly; they read `context.gs` (see
/// [GsTheme]) or the Material [ThemeData] built from them. Change a value
/// here and it changes everywhere.
abstract final class AppColors {
  // ── Surfaces ────────────────────────────────────────────────────────────
  static const Color ink950 = Color(0xFF060D18);
  static const Color pitch900 = Color(0xFF0A1524); // page background
  static const Color pitch800 = Color(0xFF0E1C2E); // cards, bars
  static const Color pitch700 = Color(0xFF13263C); // raised surfaces
  static const Color ink700 = Color(0xFF1B3350);
  static const Color ink600 = Color(0xFF26456B);

  // ── Brand accent scale ──────────────────────────────────────────────────
  static const Color brand50 = Color(0xFFECFDFF);
  static const Color brand100 = Color(0xFFCDF6FE);
  static const Color brand200 = Color(0xFFA2EDFB);
  static const Color brand300 = Color(0xFF67DFF4);
  static const Color brand400 = Color(0xFF22C8E8);
  static const Color brand500 = Color(0xFF0FA9CE);
  static const Color brand600 = Color(0xFF0C87A8);
  static const Color brand700 = Color(0xFF116A86);
  static const Color brand800 = Color(0xFF15566E);
  static const Color brand900 = Color(0xFF15475C);

  // ── The logo's speed trail ──────────────────────────────────────────────
  static const Color goalGreen = Color(0xFF7CE016);
  static const Color goalLime = Color(0xFF93EA3A);
  static const Color goalCyan = Color(0xFF17C8E0);
  static const Color goalBlue = Color(0xFF0F7DF0);
  static const Color goalNavy = Color(0xFF0A1A2F);

  // ── Status ──────────────────────────────────────────────────────────────
  static const Color live = Color(0xFFDC2626);
  static const Color liveSoft = Color(0xFFF87171);
  static const Color halfTime = Color(0xFFFBBF24);
  static const Color upcoming = goalBlue;
  static const Color upcomingSoft = Color(0xFF60A5FA);
  static const Color favorite = Color(0xFFFCD34D);
  static const Color success = goalLime;
  static const Color danger = Color(0xFFF87171);
  static const Color warning = Color(0xFFFCD34D);

  // ── Text & lines on dark surfaces ───────────────────────────────────────
  static const Color white = Color(0xFFFFFFFF);
  static const Color textPrimary = Color(0xFFFFFFFF);
  static const Color textSecondary = Color(0xA6FFFFFF); // 65%
  static const Color textMuted = Color(0x66FFFFFF); // 40%
  static const Color textFaint = Color(0x40FFFFFF); // 25%
  static const Color border = Color(0x0FFFFFFF); // 6%
  static const Color borderStrong = Color(0x1FFFFFFF); // 12%
  static const Color overlay = Color(0x0DFFFFFF); // 5% hover/pressed fill
  static const Color scrim = Color(0xA6000000);

  // ── Gradients ───────────────────────────────────────────────────────────
  static const LinearGradient trail = LinearGradient(
    colors: [goalGreen, goalCyan, goalBlue],
    stops: [0, 0.52, 1],
  );

  static const LinearGradient trailSoft = LinearGradient(
    colors: [Color(0x297CE016), Color(0x2917C8E0), Color(0x290F7DF0)],
    stops: [0, 0.52, 1],
  );
}

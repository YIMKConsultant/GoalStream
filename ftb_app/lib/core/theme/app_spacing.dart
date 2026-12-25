import 'package:flutter/widgets.dart';

/// Spacing scale (logical pixels). Use these instead of literal numbers.
abstract final class AppSpacing {
  static const double xxs = 2;
  static const double xs = 4;
  static const double sm = 8;
  static const double md = 10;
  static const double lg = 14;
  static const double xl = 18;
  static const double xxl = 20;
  static const double xxxl = 28;
  static const double huge = 40;

  /// Horizontal padding of every screen.
  static const double screen = lg;

  static const EdgeInsets screenPadding = EdgeInsets.symmetric(horizontal: screen);
  static const EdgeInsets cardPadding = EdgeInsets.all(lg);

  /// Room at the bottom of a scrolling tab so the last item clears the nav bar.
  static const double bottomSafe = 88;

  static const SizedBox gapXs = SizedBox(width: xs, height: xs);
  static const SizedBox gapSm = SizedBox(width: sm, height: sm);
  static const SizedBox gapMd = SizedBox(width: md, height: md);
  static const SizedBox gapLg = SizedBox(width: lg, height: lg);
  static const SizedBox gapXl = SizedBox(width: xl, height: xl);
  static const SizedBox gapXxl = SizedBox(width: xxl, height: xxl);
  static const SizedBox gapXxxl = SizedBox(width: xxxl, height: xxxl);
}

/// Corner radii.
abstract final class AppRadii {
  static const double sm = 8; // buttons, inputs, chips
  static const double md = 12; // cards
  static const double lg = 16; // sheets, large cards
  static const double xl = 20; // hero
  static const double pill = 999;

  static const BorderRadius smAll = BorderRadius.all(Radius.circular(sm));
  static const BorderRadius mdAll = BorderRadius.all(Radius.circular(md));
  static const BorderRadius lgAll = BorderRadius.all(Radius.circular(lg));
  static const BorderRadius xlAll = BorderRadius.all(Radius.circular(xl));
  static const BorderRadius pillAll = BorderRadius.all(Radius.circular(pill));
}

/// Component sizes.
abstract final class AppSizes {
  /// Minimum touch target (Material + Apple HIG).
  static const double touchTarget = 48;
  static const double buttonHeight = 44;
  static const double inputHeight = 48;
  static const double appBarHeight = 52;
  static const double navBarHeight = 62;

  static const double crestXs = 18;
  static const double crestSm = 24;
  static const double crestMd = 40;
  static const double crestLg = 50;
  static const double crestXl = 64;

  static const double iconSm = 15;
  static const double iconMd = 18;
  static const double iconLg = 22;

  static const double logoMarkSm = 26;
  static const double logoMarkMd = 36;
}

/// Animation durations & curves.
abstract final class AppMotion {
  static const Duration fast = Duration(milliseconds: 150);
  static const Duration normal = Duration(milliseconds: 250);
  static const Duration slow = Duration(milliseconds: 400);
  static const Curve curve = Curves.easeOutCubic;
}

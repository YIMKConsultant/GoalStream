import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/config/app_config.dart';
import '../../core/services/link_service.dart';
import '../../core/theme/app_theme.dart';
import '../../features/ads/ads_controller.dart';
import '../models/models.dart';

/// One ad slot. Shows one of the campaigns running in [placement] —
/// banner 320×50 or rectangle 300×250 — or nothing at all when none is
/// running, so an empty slot leaves no gap. With several campaigns it
/// switches between them at random, weighted by priority (see
/// [AdsController.rotateEvery]); each new ad is its own impression.
///
/// [index] picks the n-th ad when a placement repeats down a list (see
/// [AdCadence]): every slot shows a different campaign, and slots beyond the
/// number of running campaigns stay empty — an ad never repeats in one list. A tap opens the advertiser in the browser, through our server,
/// which counts the click. An impression is reported once the ad has been at
/// least half on screen for a second.
///
/// Never put one inside the player, its overlays or the full-screen player,
/// nor on the sign-in, sign-up or payment screens.
class AdSlot extends StatelessWidget {
  const AdSlot({super.key, required this.placement, this.index = 0, this.rotate = false, this.padding = AppSpacing.screenPadding});

  final String placement;
  final int index;

  /// For a slot in every item of a list (each live match card): campaigns
  /// take turns by [index] and may repeat, so every item shows one.
  final bool rotate;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final ads = context.watch<AdsController>();
    final ad = rotate ? ads.adRotating(placement, index) : ads.adAt(placement, index);
    if (ad == null) {
      final slot = ads.slot(placement);
      if (!AppConfig.adPlaceholders || slot == null) return const SizedBox.shrink();
      return Padding(padding: padding, child: _Placeholder(placement: placement, width: slot.width, height: slot.height));
    }
    return Padding(padding: padding, child: _AdBanner(key: ValueKey('ad-$placement-${ad.id}'), ad: ad, placement: placement));
  }
}

class _AdBanner extends StatefulWidget {
  const _AdBanner({super.key, required this.ad, required this.placement});

  final Ad ad;
  final String placement;

  @override
  State<_AdBanner> createState() => _AdBannerState();
}

class _AdBannerState extends State<_AdBanner> {
  ScrollPosition? _scroll;
  Timer? _timer;
  bool _counted = false;
  bool _broken = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final position = Scrollable.maybeOf(context)?.position;
    if (position != _scroll) {
      _scroll?.removeListener(_check);
      _scroll = position?..addListener(_check);
    }
    WidgetsBinding.instance.addPostFrameCallback((_) => _check());
    // Fetch the slot's other banners now, so a rotation never shows an empty box.
    for (final other in context.read<AdsController>().adsFor(widget.placement)) {
      if (other.id != widget.ad.id) unawaited(precacheImage(NetworkImage(other.imageUrl), context, onError: (_, __) {}));
    }
  }

  @override
  void dispose() {
    _scroll?.removeListener(_check);
    _timer?.cancel();
    super.dispose();
  }

  /// At least half of the banner inside the screen (and inside its scroll view).
  bool get _halfVisible {
    if (!mounted) return false;
    final box = context.findRenderObject();
    if (box is! RenderBox || !box.hasSize || !box.attached || box.size.height == 0) return false;
    final rect = box.localToGlobal(Offset.zero) & box.size;
    var view = Offset.zero & MediaQuery.sizeOf(context);
    final scrollBox = _scroll?.context.notificationContext?.findRenderObject();
    if (scrollBox is RenderBox && scrollBox.attached) {
      view = view.intersect(scrollBox.localToGlobal(Offset.zero) & scrollBox.size);
    }
    final seen = rect.intersect(view);
    if (seen.width <= 0 || seen.height <= 0) return false;
    return seen.width * seen.height >= rect.width * rect.height / 2;
  }

  void _check() {
    if (_counted || _broken || !mounted) return;
    // The route behind a pushed screen is not visible either.
    final onTop = ModalRoute.of(context)?.isCurrent ?? true;
    if (onTop && _halfVisible) {
      _timer ??= Timer(const Duration(seconds: 1), () {
        _timer = null;
        if (!mounted || _counted || !(ModalRoute.of(context)?.isCurrent ?? true) || !_halfVisible) return;
        _counted = true;
        _scroll?.removeListener(_check);
        context.read<AdsController>().reportImpression(widget.ad.id, widget.placement);
      });
    } else {
      _timer?.cancel();
      _timer = null;
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_broken) return const SizedBox.shrink();
    final gs = context.gs;
    final ad = widget.ad;
    // heightFactor 1: as tall as the banner, even where the parent offers the
    // whole screen (a Scaffold's bottomNavigationBar).
    return Center(
      heightFactor: 1,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: ad.width.toDouble()),
        child: Semantics(
          link: true,
          label: 'Advertisement: ${ad.label}',
          excludeSemantics: true,
          child: Material(
            color: gs.surface,
            borderRadius: AppRadii.mdAll,
            clipBehavior: Clip.antiAlias,
            child: InkWell(
              onTap: () => LinkService.openExternal(ad.clickUrl),
              child: AspectRatio(
                aspectRatio: ad.width / ad.height,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    Image.network(
                      ad.imageUrl,
                      fit: BoxFit.cover,
                      gaplessPlayback: true,
                      errorBuilder: (_, __, ___) {
                        // A banner that cannot load hides its slot instead of showing a hole.
                        WidgetsBinding.instance.addPostFrameCallback((_) {
                          if (mounted) setState(() => _broken = true);
                        });
                        return const SizedBox.shrink();
                      },
                    ),
                    // "Ad" on the banner's corner, rather than a line under it.
                    const Positioned(top: 4, left: 4, child: _AdBadge()),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _AdBadge extends StatelessWidget {
  const _AdBadge();

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.6), borderRadius: BorderRadius.circular(3)),
      child: const Padding(
        padding: EdgeInsets.symmetric(horizontal: 4, vertical: 1),
        child: Text(
          'AD',
          style: TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.w700, letterSpacing: 0.8, height: 1.2),
        ),
      ),
    );
  }
}

class _Placeholder extends StatelessWidget {
  const _Placeholder({required this.placement, required this.width, required this.height});

  final String placement;
  final int width;
  final int height;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Center(
      heightFactor: 1,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: width.toDouble()),
        child: AspectRatio(
          aspectRatio: width / height,
          child: DecoratedBox(
            decoration: BoxDecoration(borderRadius: AppRadii.mdAll, border: Border.all(color: gs.border)),
            child: Center(child: Text('ad · $placement · $width×$height', style: gs.caption.copyWith(color: gs.textFaint))),
          ),
        ),
      ),
    );
  }
}

/// The every-screen banner ([AdPlacement.pageBanner]), pinned to the bottom
/// of a screen: above the tab bar in the shell, or at the foot of a pushed
/// screen. Takes no space at all when no campaign is running. [screenKey]
/// should change with the screen shown, so each screen view is its own
/// impression. With [safeArea], it clears the phone's system bar itself.
class PageBannerAd extends StatelessWidget {
  const PageBannerAd({super.key, this.screenKey, this.safeArea = false});

  final Object? screenKey;
  final bool safeArea;

  @override
  Widget build(BuildContext context) {
    final ads = context.watch<AdsController>();
    if (ads.adAt(AdPlacement.pageBanner, 0) == null && !(AppConfig.adPlaceholders && ads.slot(AdPlacement.pageBanner) != null)) {
      return const SizedBox.shrink();
    }
    final gs = context.gs;
    final banner = AdSlot(
      key: ValueKey(screenKey),
      placement: AdPlacement.pageBanner,
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.screen, vertical: AppSpacing.sm),
    );
    return DecoratedBox(
      decoration: BoxDecoration(color: gs.background, border: Border(top: BorderSide(color: gs.border))),
      child: safeArea ? SafeArea(top: false, child: banner) : banner,
    );
  }
}

/// Where the in-list ads go: after every [every] rows. Feed it each item in
/// order (with how many rows it holds — a league block holds several); it
/// answers the slot index to show after that item, or null. Build a fresh
/// one per build so the positions stay put as the list re-renders; each
/// slot index maps to a different campaign ([AdSlot.index]).
class AdCadence {
  AdCadence({this.every = 8});

  final int every;
  int _rows = 0;
  int _slots = 0;

  int? after([int rows = 1]) {
    _rows += rows;
    if (_rows < every) return null;
    _rows = 0;
    return _slots++;
  }
}

/// [child] followed by an in-list ad when [slot] is set.
///
/// Always the same shape (a Column with [child] first), so when the feed
/// shifts which rows carry an ad, [child] keeps its state.
class WithListAd extends StatelessWidget {
  const WithListAd({super.key, required this.child, required this.slot});

  final Widget child;
  final int? slot;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        child,
        if (slot != null)
          AdSlot(
            placement: AdPlacement.listInline,
            index: slot!,
            padding: const EdgeInsets.fromLTRB(AppSpacing.screen, AppSpacing.xs, AppSpacing.screen, AppSpacing.md),
          ),
      ],
    );
  }
}

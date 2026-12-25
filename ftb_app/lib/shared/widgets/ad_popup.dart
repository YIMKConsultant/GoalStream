import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/services/link_service.dart';
import '../../core/theme/app_theme.dart';
import '../../features/ads/ads_controller.dart';
import '../../features/ads/ad_deck.dart';
import '../models/models.dart';

/// Shows the pop-up ad ([AdPlacement.popup], 320×480) over the tabs now and
/// then. Takes no space. Lives in the main shell only, so it never opens over
/// a pushed screen (the match screen and its player) or another dialog: it
/// opens only while the shell is the top route and the app is on screen.
///
/// One per phone every [AdConfig.popupEvery] (Admin → Settings), counted
/// from when the last one was closed, kept across launches. It waits a few seconds into a tab, appears only once
/// its image has loaded, and can be closed after [AdConfig.popupCloseAfter].
/// The server sends no pop-up to ad-free roles, and an open pop-up closes by
/// itself when its campaign stops being offered. Campaigns take turns from a
/// shuffled deck ([AdDeck]), so the same one does not show twice in a row.
class AdPopupHost extends StatefulWidget {
  const AdPopupHost({super.key, this.screenKey});

  /// Changes with the tab shown; each new tab waits a moment before a pop-up.
  final Object? screenKey;

  @override
  State<AdPopupHost> createState() => _AdPopupHostState();
}

class _AdPopupHostState extends State<AdPopupHost> {
  static const _settle = Duration(seconds: 4);
  static const _retryAtMost = Duration(seconds: 30);

  /// When something was in the way: try again soon, but not sooner than the interval would.
  Duration get _retry {
    final every = _ads?.popupEvery ?? _retryAtMost;
    return every < _retryAtMost ? every : _retryAtMost;
  }

  AdsController? _ads;
  Timer? _timer;
  bool _open = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final ads = context.read<AdsController>();
    if (ads != _ads) {
      _ads?.removeListener(_schedule);
      _ads = ads..addListener(_schedule);
      _schedule();
    }
  }

  @override
  void didUpdateWidget(AdPopupHost old) {
    super.didUpdateWidget(old);
    if (old.screenKey != widget.screenKey) _schedule();
  }

  @override
  void dispose() {
    _ads?.removeListener(_schedule);
    _timer?.cancel();
    super.dispose();
  }

  void _schedule([Duration? atLeast]) {
    atLeast ??= _settle;
    _timer?.cancel();
    _timer = null;
    if (_open || !mounted) return;
    final due = _ads?.popupDueIn;
    if (due == null) return;
    _timer = Timer(due > atLeast ? due : atLeast, _tryShow);
  }

  Future<void> _tryShow() async {
    _timer = null;
    final ads = _ads;
    if (!mounted || _open || ads == null) return;
    final onTop = ModalRoute.of(context)?.isCurrent ?? true;
    final foreground = WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed;
    if (!onTop || !foreground) return _schedule(_retry);
    if (ads.popupDueIn != Duration.zero) return _schedule();
    final ad = ads.pickPopup();
    if (ad == null) return;

    _open = true;
    var failed = false;
    await precacheImage(NetworkImage(ad.imageUrl), context, onError: (_, __) => failed = true);
    if (failed) {
      // A banner that will not load waits its turn like a shown one, rather than being retried every few seconds.
      ads.markPopupShown();
      _open = false;
      return _schedule();
    }
    // Something opened on top while the image loaded: try again a little later.
    if (!mounted || !(ModalRoute.of(context)?.isCurrent ?? true)) {
      _open = false;
      return _schedule(_retry);
    }
    ads.markPopupShown();
    await showGeneralDialog<void>(
      context: context,
      barrierLabel: 'Advertisement',
      barrierColor: Colors.black.withValues(alpha: 0.7),
      transitionDuration: const Duration(milliseconds: 180),
      pageBuilder: (_, __, ___) => _PopupAd(ad: ad, closeAfter: ads.popupCloseAfter),
      transitionBuilder: (_, animation, __, child) => FadeTransition(
        opacity: animation,
        child: ScaleTransition(scale: Tween(begin: 0.95, end: 1.0).animate(animation), child: child),
      ),
    );
    // The wait for the next one starts now that this one is closed.
    ads.markPopupShown();
    _open = false;
    _schedule();
  }

  @override
  Widget build(BuildContext context) => const SizedBox.shrink();
}

class _PopupAd extends StatefulWidget {
  const _PopupAd({required this.ad, required this.closeAfter});

  final Ad ad;
  final Duration closeAfter;

  @override
  State<_PopupAd> createState() => _PopupAdState();
}

class _PopupAdState extends State<_PopupAd> {
  late int _left = widget.closeAfter.inSeconds;
  Timer? _countdown;
  Timer? _impression;
  AdsController? _ads;

  @override
  void initState() {
    super.initState();
    _ads = context.read<AdsController>()..addListener(_stillOffered);
    if (_left > 0) {
      _countdown = Timer.periodic(const Duration(seconds: 1), (t) {
        setState(() => _left--);
        if (_left <= 0) t.cancel();
      });
    }
    // Counted once it has been on screen for a second.
    _impression = Timer(const Duration(seconds: 1), () {
      if (mounted) context.read<AdsController>().reportImpression(widget.ad.id, AdPlacement.popup);
    });
  }

  /// Ended, ads switched off, or the viewer is now ad-free: take it down.
  void _stillOffered() {
    final offered = _ads!.adsFor(AdPlacement.popup).any((a) => a.id == widget.ad.id);
    if (!offered && mounted && (ModalRoute.of(context)?.isCurrent ?? false)) Navigator.of(context).pop();
  }

  @override
  void dispose() {
    _ads?.removeListener(_stillOffered);
    _countdown?.cancel();
    _impression?.cancel();
    super.dispose();
  }

  void _close() => Navigator.of(context).pop();

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final ad = widget.ad;
    final size = MediaQuery.sizeOf(context);
    // As large as the ad, but always clear of the screen edges.
    final width = [ad.width.toDouble(), size.width - 48, (size.height - 120) * ad.width / ad.height].reduce((a, b) => a < b ? a : b);

    return PopScope(
      // Back closes it only once the countdown is over.
      canPop: _left <= 0,
      child: Center(
        child: SizedBox(
          width: width,
          child: AspectRatio(
            aspectRatio: ad.width / ad.height,
            child: Stack(
              clipBehavior: Clip.none,
              fit: StackFit.expand,
              children: [
                Semantics(
                  link: true,
                  label: 'Advertisement: ${ad.label}',
                  excludeSemantics: true,
                  child: Material(
                    color: gs.surface,
                    borderRadius: AppRadii.mdAll,
                    clipBehavior: Clip.antiAlias,
                    child: InkWell(
                      onTap: () {
                        _close();
                        LinkService.openExternal(ad.clickUrl);
                      },
                      child: Stack(
                        fit: StackFit.expand,
                        children: [
                          Image.network(ad.imageUrl, fit: BoxFit.cover, gaplessPlayback: true),
                          const Positioned(top: 6, left: 6, child: _PopupBadge()),
                        ],
                      ),
                    ),
                  ),
                ),
                Positioned(
                  top: -14,
                  right: -14,
                  child: _left > 0
                      ? _Circle(
                          child: Semantics(
                            liveRegion: true,
                            label: 'You can close this ad in $_left seconds',
                            excludeSemantics: true,
                            child: Text('$_left', style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700)),
                          ),
                        )
                      : _Circle(
                          onTap: _close,
                          child: const Icon(Icons.close_rounded, size: 18, color: Colors.white, semanticLabel: 'Close ad'),
                        ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Circle extends StatelessWidget {
  const _Circle({required this.child, this.onTap});

  final Widget child;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.black.withValues(alpha: 0.85),
      shape: const CircleBorder(side: BorderSide(color: Colors.white24)),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: SizedBox(width: 36, height: 36, child: Center(child: child)),
      ),
    );
  }
}

class _PopupBadge extends StatelessWidget {
  const _PopupBadge();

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

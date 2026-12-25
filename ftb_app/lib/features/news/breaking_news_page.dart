import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/theme/app_theme.dart';
import '../../shared/models/models.dart';
import '../../shared/widgets/primary_button.dart';
import 'news_screen.dart';

/// The breaking-news bar, full screen: one headline at a time over its
/// picture, moving on every few seconds. Swipe to step through, the pause
/// button holds it, and "Read story" closes this and opens the story (the
/// page returns the chosen item to whoever opened it).
///
/// Like the video player's full screen, the system bars are hidden and the
/// phone may turn sideways — in landscape the picture fills the screen; in
/// portrait it sits whole over a blurred copy of itself. Leaving restores the
/// normal portrait app. With animations turned off it only moves by hand.
class BreakingNewsPage extends StatefulWidget {
  const BreakingNewsPage({super.key, required this.items});

  final List<NewsItem> items;

  /// Opens the page; resolves to the story the reader chose to read, if any.
  static Future<NewsItem?> open(BuildContext context, List<NewsItem> items) {
    return Navigator.of(context).push(PageRouteBuilder<NewsItem>(
      transitionDuration: AppMotion.normal,
      reverseTransitionDuration: AppMotion.fast,
      pageBuilder: (_, __, ___) => BreakingNewsPage(items: items),
      transitionsBuilder: (_, anim, __, child) => FadeTransition(opacity: anim, child: child),
    ));
  }

  @override
  State<BreakingNewsPage> createState() => _BreakingNewsPageState();
}

class _BreakingNewsPageState extends State<BreakingNewsPage> with SingleTickerProviderStateMixin {
  static const _slide = Duration(seconds: 8);

  // Pages run on from a high start so the reader can swipe back from the first headline too.
  late final int _base = widget.items.length * 1000;
  late final PageController _pages = PageController(initialPage: _base);
  late final AnimationController _progress = AnimationController(vsync: this, duration: _slide)
    ..addStatusListener((s) {
      if (s == AnimationStatus.completed && _pages.hasClients) {
        _pages.nextPage(duration: AppMotion.normal * 2, curve: AppMotion.curve);
      }
    });
  int _page = 0;
  bool _paused = false;
  bool _auto = true;
  bool _started = false;

  int get _index => (_page - _base) % widget.items.length;

  @override
  void initState() {
    super.initState();
    _page = _base;
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    SystemChrome.setPreferredOrientations(DeviceOrientation.values);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _auto = !MediaQuery.disableAnimationsOf(context);
    if (!_started) {
      _started = true;
      if (_auto) _progress.forward();
    }
  }

  @override
  void dispose() {
    // Back to the normal app: portrait, system bars visible.
    SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    _progress.dispose();
    _pages.dispose();
    super.dispose();
  }

  void _onPage(int page) {
    setState(() => _page = page);
    if (_auto && !_paused) _progress.forward(from: 0);
  }

  void _togglePause() {
    setState(() => _paused = !_paused);
    if (_paused) {
      _progress.stop();
    } else {
      _progress.forward();
    }
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final items = widget.items;
    final top = MediaQuery.paddingOf(context).top;

    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        children: [
          PageView.builder(
            controller: _pages,
            onPageChanged: _onPage,
            itemBuilder: (_, i) {
              final item = items[(i - _base) % items.length];
              return _Slide(item: item, onRead: () => Navigator.of(context).pop(item));
            },
          ),
          // Time to the next headline.
          if (_auto)
            Positioned(
              top: 0,
              left: 0,
              right: 0,
              child: AnimatedBuilder(
                animation: _progress,
                builder: (_, __) => LinearProgressIndicator(
                  value: _progress.value,
                  minHeight: 3,
                  color: gs.live,
                  backgroundColor: Colors.white.withValues(alpha: 0.12),
                ),
              ),
            ),
          Positioned(
            top: top + AppSpacing.md,
            left: AppSpacing.screen,
            right: AppSpacing.xs,
            child: Row(
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(color: gs.live, borderRadius: AppRadii.smAll),
                  child: Text('BREAKING NEWS',
                      style: gs.overline.copyWith(color: Colors.white, fontWeight: FontWeight.w900, letterSpacing: 1)),
                ),
                AppSpacing.gapMd,
                Text('${_index + 1} / ${items.length}', style: gs.caption.copyWith(color: Colors.white70)),
                const Spacer(),
                if (_auto)
                  IconButton(
                    tooltip: _paused ? 'Play' : 'Pause',
                    onPressed: _togglePause,
                    icon: Icon(_paused ? Icons.play_arrow_rounded : Icons.pause_rounded, color: Colors.white),
                  ),
                IconButton(
                  tooltip: 'Exit full screen',
                  onPressed: () => Navigator.of(context).maybePop(),
                  icon: const Icon(Icons.fullscreen_exit_rounded, color: Colors.white, size: 28),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Slide extends StatelessWidget {
  const _Slide({required this.item, required this.onRead});
  final NewsItem item;
  final VoidCallback onRead;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final landscape = MediaQuery.orientationOf(context) == Orientation.landscape;
    final padding = MediaQuery.paddingOf(context);
    final when = newsAgo(item.publishedAt);

    final text = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text.rich(TextSpan(children: [
          TextSpan(text: item.source, style: gs.caption.copyWith(color: gs.accentStrong, fontWeight: FontWeight.w800)),
          if (when.isNotEmpty) TextSpan(text: '  ·  $when', style: gs.caption.copyWith(color: Colors.white70)),
        ])),
        AppSpacing.gapSm,
        Text(
          item.title,
          maxLines: landscape ? 3 : 5,
          overflow: TextOverflow.ellipsis,
          style: gs.headline.copyWith(
            color: Colors.white,
            fontWeight: FontWeight.w800,
            height: 1.2,
            shadows: const [Shadow(blurRadius: 16, color: Colors.black54)],
          ),
        ),
        AppSpacing.gapLg,
        PrimaryButton(label: 'Read story', icon: Icons.chevron_right_rounded, onPressed: onRead),
      ],
    );

    return Stack(
      fit: StackFit.expand,
      children: [
        if (landscape)
          NewsPicture(url: item.image)
        else ...[
          // The whole picture, over a blurred, darkened copy filling the screen.
          ImageFiltered(
            imageFilter: ImageFilter.blur(sigmaX: 28, sigmaY: 28),
            child: NewsPicture(url: item.image),
          ),
          ColoredBox(color: Colors.black.withValues(alpha: 0.45)),
          Align(
            alignment: const Alignment(0, -0.35),
            child: AspectRatio(aspectRatio: 16 / 9, child: NewsPicture(url: item.image)),
          ),
        ],
        const DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.bottomCenter,
              end: Alignment.topCenter,
              colors: [Colors.black, Color(0xAA000000), Colors.transparent],
              stops: [0, 0.4, 0.75],
            ),
          ),
        ),
        Positioned(
          left: AppSpacing.screen + padding.left,
          right: AppSpacing.screen + padding.right,
          bottom: AppSpacing.xxl + padding.bottom,
          child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 720), child: text),
        ),
      ],
    );
  }
}

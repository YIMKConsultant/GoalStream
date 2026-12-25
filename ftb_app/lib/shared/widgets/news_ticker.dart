import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:provider/provider.dart';

import '../../core/network/goalstream_api.dart';
import '../../core/routing/app_nav.dart';
import '../../core/theme/app_theme.dart';
import '../../features/news/breaking_news_page.dart';
import '../models/models.dart';

/// The breaking-news bar under the top bar: the newest headlines scrolling
/// right to left; a tap opens the story. Touching it stops the scroll so it
/// can be swiped by hand; with animations turned off it only moves by hand.
/// The button at its end opens the headlines full screen ([BreakingNewsPage]).
/// Takes no space until there are headlines. Mirrors the website's ticker.
///
/// It sits under the top bar of the home tabs and of every inner screen; the
/// headlines are shared between them, so a newly opened screen shows them at
/// once and only refreshes them when they are getting old.
class NewsTicker extends StatefulWidget {
  const NewsTicker({super.key});

  /// The bar's height, for places that must reserve its space up front.
  static const height = 34.0;

  @override
  State<NewsTicker> createState() => _NewsTickerState();
}

class _NewsTickerState extends State<NewsTicker> with SingleTickerProviderStateMixin {
  static const _count = 15;
  static const _refreshEvery = Duration(minutes: 5);
  static const _pxPerSecond = 45.0;

  // Shared by every bar in the app.
  static List<NewsItem> _shared = const [];
  static DateTime? _sharedAt;

  final ScrollController _scroll = ScrollController();
  late final Ticker _ticker;
  Timer? _refresh;
  List<NewsItem> _items = _shared;
  Duration _last = Duration.zero;
  bool _held = false;
  bool _opening = false;

  @override
  void initState() {
    super.initState();
    // Created here, not on first use: dispose() must never be the first use.
    _ticker = createTicker(_onTick);
    if (_items.isNotEmpty) _ticker.start();
    final at = _sharedAt;
    if (at == null || DateTime.now().difference(at) > _refreshEvery ~/ 2) _load();
    _refresh = Timer.periodic(_refreshEvery, (_) => _load());
  }

  @override
  void dispose() {
    _refresh?.cancel();
    _ticker.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final feed = await context.read<GoalStreamApi>().news(limit: _count, brief: true);
      _shared = feed.items;
      _sharedAt = DateTime.now();
      if (!mounted) return;
      setState(() => _items = feed.items);
      if (_items.isNotEmpty && !_ticker.isActive) _ticker.start();
    } catch (_) {
      // Keep the last headlines.
    }
  }

  void _onTick(Duration elapsed) {
    final dt = elapsed - _last;
    _last = elapsed;
    if (_held || !_scroll.hasClients || MediaQuery.disableAnimationsOf(context)) return;
    _scroll.jumpTo(_scroll.offset + _pxPerSecond * dt.inMicroseconds / Duration.microsecondsPerSecond);
  }

  /// The ticker's list has no story text, so the full story is fetched first.
  Future<void> _open(NewsItem item) async {
    if (_opening) return;
    _opening = true;
    var all = _items;
    var story = item;
    try {
      all = (await context.read<GoalStreamApi>().news()).items;
      story = all.firstWhere((n) => n.id == item.id, orElse: () => item);
    } catch (_) {
      // Open what we have: the headline and the link to the original.
    } finally {
      _opening = false;
    }
    if (mounted) AppNav.openNewsStory(context, story, all);
  }

  Future<void> _openFullscreen() async {
    final chosen = await BreakingNewsPage.open(context, _items);
    if (chosen != null && mounted) await _open(chosen);
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    if (_items.isEmpty) return const SizedBox.shrink();

    return Container(
      height: NewsTicker.height,
      decoration: BoxDecoration(
        color: gs.surface,
        border: Border(top: BorderSide(color: gs.border), bottom: BorderSide(color: gs.border)),
      ),
      child: Row(
        children: [
          Semantics(
            button: true,
            label: 'Breaking news — all news',
            child: GestureDetector(
              onTap: () => AppNav.openNews(context),
              child: ClipPath(
                clipper: const _ArrowClipper(),
                child: Container(
                  color: gs.live,
                  padding: const EdgeInsets.only(left: AppSpacing.screen, right: AppSpacing.lg),
                  alignment: Alignment.center,
                  child: Row(
                    children: [
                      const _PulseDot(),
                      const SizedBox(width: 6),
                      Text('BREAKING', style: gs.overline.copyWith(color: Colors.white, fontWeight: FontWeight.w900, letterSpacing: 1)),
                    ],
                  ),
                ),
              ),
            ),
          ),
          Expanded(
            child: ShaderMask(
              shaderCallback: (rect) => const LinearGradient(
                colors: [Colors.transparent, Colors.black, Colors.black, Colors.transparent],
                stops: [0, 0.04, 0.94, 1],
              ).createShader(rect),
              blendMode: BlendMode.dstIn,
              child: Listener(
                onPointerDown: (_) => _held = true,
                onPointerUp: (_) => _held = false,
                onPointerCancel: (_) => _held = false,
                child: ListView.builder(
                  controller: _scroll,
                  scrollDirection: Axis.horizontal,
                  physics: const ClampingScrollPhysics(),
                  // No end: the headlines repeat for as long as the bar scrolls.
                  itemBuilder: (_, i) {
                    final item = _items[i % _items.length];
                    return _Headline(item: item, onTap: () => _open(item));
                  },
                ),
              ),
            ),
          ),
          Semantics(
            button: true,
            label: 'Breaking news full screen',
            child: InkWell(
              onTap: _openFullscreen,
              child: Container(
                width: 40,
                alignment: Alignment.center,
                decoration: BoxDecoration(border: Border(left: BorderSide(color: gs.border))),
                child: Icon(Icons.fullscreen_rounded, size: AppSizes.iconMd + 2, color: gs.textSecondary),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Headline extends StatelessWidget {
  const _Headline({required this.item, required this.onTap});
  final NewsItem item;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
        child: Row(
          children: [
            Text(item.source.toUpperCase(), style: gs.overline.copyWith(color: gs.accentStrong, fontWeight: FontWeight.w800)),
            const SizedBox(width: 8),
            Text(item.title, style: gs.bodySmall.copyWith(color: gs.textPrimary, fontWeight: FontWeight.w600)),
            const SizedBox(width: AppSpacing.lg),
            Container(width: 4, height: 4, decoration: BoxDecoration(color: gs.textFaint, shape: BoxShape.circle)),
          ],
        ),
      ),
    );
  }
}

/// The label's pointed right edge, which the headlines slide out from under.
class _ArrowClipper extends CustomClipper<Path> {
  const _ArrowClipper();

  @override
  Path getClip(Size size) => Path()
    ..lineTo(size.width - 10, 0)
    ..lineTo(size.width, size.height / 2)
    ..lineTo(size.width - 10, size.height)
    ..lineTo(0, size.height)
    ..close();

  @override
  bool shouldReclip(_ArrowClipper oldClipper) => false;
}

class _PulseDot extends StatefulWidget {
  const _PulseDot();

  @override
  State<_PulseDot> createState() => _PulseDotState();
}

class _PulseDotState extends State<_PulseDot> with SingleTickerProviderStateMixin {
  late final AnimationController _pulse = AnimationController(vsync: this, duration: const Duration(milliseconds: 1100))
    ..repeat(reverse: true);

  @override
  void dispose() {
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FadeTransition(
      opacity: Tween(begin: 0.35, end: 1.0).animate(_pulse),
      child: Container(width: 6, height: 6, decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle)),
    );
  }
}

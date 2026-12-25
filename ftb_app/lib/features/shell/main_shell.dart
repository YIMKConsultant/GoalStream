import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../core/routing/app_routes.dart';
import '../../core/services/presence_tracker.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/ad_popup.dart';
import '../../shared/widgets/ad_slot.dart';
import '../../shared/widgets/feed_banner.dart';
import '../../shared/widgets/news_ticker.dart';
import '../feed/feed_controller.dart';
import '../home/home_screen.dart';
import '../leagues/leagues_screen.dart';
import '../live/live_screen.dart';
import '../profile/me_screen.dart';
import '../upcoming/upcoming_screen.dart';
import 'widgets/gs_bottom_nav.dart';
import 'widgets/shell_top_bar.dart';

enum ShellTab { home, live, upcoming, leagues, me }

/// Lets any screen inside the shell switch tabs ("All upcoming →").
class ShellNavigator {
  ShellNavigator(this._goTo);
  final void Function(ShellTab tab, {String? leagueFilter}) _goTo;

  void goTo(ShellTab tab, {String? leagueFilter}) => _goTo(tab, leagueFilter: leagueFilter);
}

/// The app's home: branded top bar, the breaking-news ticker, five tabs you
/// can swipe between, and the bottom navigation bar.
class MainShell extends StatefulWidget {
  const MainShell({super.key});

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  final PageController _pages = PageController();
  final ValueNotifier<String?> _upcomingLeague = ValueNotifier<String?>(null);
  late final ShellNavigator _navigator = ShellNavigator(_goTo);
  int _index = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _reportTab());
  }

  @override
  void dispose() {
    _pages.dispose();
    _upcomingLeague.dispose();
    super.dispose();
  }

  void _reportTab() {
    if (!mounted) return;
    context.read<PresenceTracker>().setTab(AppRoutes.tabPaths[_index]);
  }

  void _goTo(ShellTab tab, {String? leagueFilter}) {
    if (tab == ShellTab.upcoming) {
      // Reset first so choosing the same league twice still notifies.
      _upcomingLeague.value = null;
      _upcomingLeague.value = leagueFilter;
    }
    _select(tab.index, animate: true);
  }

  void _select(int i, {bool animate = true}) {
    if (i == _index) return;
    HapticFeedback.selectionClick();
    final distance = (i - _index).abs();
    setState(() => _index = i);
    if (animate && distance == 1) {
      _pages.animateToPage(i, duration: AppMotion.normal, curve: AppMotion.curve);
    } else {
      _pages.jumpToPage(i);
    }
    _reportTab();
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final liveCount = context.select<FeedController, int>((f) => f.live.length);

    return Provider<ShellNavigator>.value(
      value: _navigator,
      child: PopScope(
        // Android back on another tab returns to Home before leaving the app.
        canPop: _index == 0,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop) _select(0);
        },
        child: Scaffold(
          backgroundColor: gs.background,
          body: SafeArea(
            bottom: false,
            child: Column(
              children: [
                ShellTopBar(onLogoTap: () => _select(0)),
                const NewsTicker(),
                const FeedBanner(),
                Expanded(
                  child: PageView(
                    controller: _pages,
                    onPageChanged: (i) {
                      if (i == _index) return;
                      setState(() => _index = i);
                      _reportTab();
                    },
                    children: [
                      const _KeepAlive(child: HomeScreen()),
                      const _KeepAlive(child: LiveScreen()),
                      _KeepAlive(child: UpcomingScreen(leagueFilter: _upcomingLeague)),
                      const _KeepAlive(child: LeaguesScreen()),
                      const _KeepAlive(child: MeScreen()),
                    ],
                  ),
                ),
                // The every-screen banner, above the tab bar (nothing when no campaign runs).
                PageBannerAd(screenKey: _index),
                // The pop-up ad, now and then (takes no space).
                AdPopupHost(screenKey: _index),
              ],
            ),
          ),
          bottomNavigationBar: GsBottomNav(
            index: _index,
            onSelect: _select,
            tabs: [
              const NavTab(label: 'Home', icon: Icons.home_outlined, activeIcon: Icons.home_rounded),
              NavTab(
                label: 'Live',
                icon: Icons.live_tv_outlined,
                activeIcon: Icons.live_tv_rounded,
                badge: liveCount,
                badgeIsLive: true,
              ),
              const NavTab(label: 'Upcoming', icon: Icons.calendar_month_outlined, activeIcon: Icons.calendar_month_rounded),
              const NavTab(label: 'Leagues', icon: Icons.emoji_events_outlined, activeIcon: Icons.emoji_events_rounded),
              const NavTab(label: 'Me', icon: Icons.person_outline_rounded, activeIcon: Icons.person_rounded),
            ],
          ),
        ),
      ),
    );
  }
}

/// Keeps a tab's scroll position and state while swiping between tabs.
class _KeepAlive extends StatefulWidget {
  const _KeepAlive({required this.child});
  final Widget child;

  @override
  State<_KeepAlive> createState() => _KeepAliveState();
}

class _KeepAliveState extends State<_KeepAlive> with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;

  @override
  Widget build(BuildContext context) {
    super.build(context);
    return widget.child;
  }
}

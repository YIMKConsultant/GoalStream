import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'core/branding/brand_assets.dart';
import 'core/network/api_client.dart';
import 'core/network/goalstream_api.dart';
import 'core/routing/app_router.dart';
import 'core/services/local_store.dart';
import 'core/services/presence_tracker.dart';
import 'core/theme/app_theme.dart';
import 'core/update/app_updater.dart';
import 'features/ads/ads_controller.dart';
import 'features/auth/auth_controller.dart';
import 'features/favorites/favorites_controller.dart';
import 'features/feed/feed_controller.dart';
import 'features/maintenance/maintenance_controller.dart';
import 'features/maintenance/maintenance_screen.dart';
import 'features/shell/main_shell.dart';
import 'features/splash/splash_screen.dart';
import 'features/watch/watch_controller.dart';

/// The root navigator — the in-app update prompt opens over whatever screen is showing.
final GlobalKey<NavigatorState> appNavigatorKey = GlobalKey<NavigatorState>();

/// Wires the app together: services, state, theme and navigation.
class GoalStreamApp extends StatefulWidget {
  const GoalStreamApp({super.key, required this.store});

  final LocalStore store;

  @override
  State<GoalStreamApp> createState() => _GoalStreamAppState();
}

class _GoalStreamAppState extends State<GoalStreamApp> {
  late final ApiClient _client = ApiClient();
  late final GoalStreamApi _api = GoalStreamApi(_client);
  late final AuthController _auth = AuthController(_api, widget.store);
  late final FavoritesController _favorites = FavoritesController(widget.store, _api, _auth);
  late final WatchController _watch = WatchController(_api, _auth);
  late final MaintenanceController _maintenance = MaintenanceController(_api);
  late final FeedController _feed = FeedController(_api, onMaintenance: _maintenance.applyJson);
  late final AdsController _ads = AdsController(_api, _auth);
  late final PresenceTracker _presence = PresenceTracker(_feed.reportPage);

  @override
  void initState() {
    super.initState();
    _client.tokenProvider = () => _auth.token;
    // A token the server rejects is deleted from the device straight away.
    _client.onUnauthorized = () => _auth.sessionRejected();
    _client.onTokenRenewed = (t) => _auth.tokenRenewed(t);
    // A 503 maintenance answer to any call switches the app over at once;
    // when maintenance ends, live data is fetched again straight away.
    _client.onMaintenance = _maintenance.applyJson;
    _maintenance.onEnded = () => unawaited(_feed.refresh());
    _maintenance.start();
    // Check the stored sign-in on every start (like a page refresh on the web).
    unawaited(_auth.refreshUser());
    _feed.start();
    _watch.start();
    _favorites.start();
    _ads.start();
  }

  @override
  void dispose() {
    _feed.dispose();
    _maintenance.dispose();
    _favorites.dispose();
    _watch.dispose();
    _ads.dispose();
    _auth.dispose();
    _client.close();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        Provider<LocalStore>.value(value: widget.store),
        Provider<GoalStreamApi>.value(value: _api),
        Provider<PresenceTracker>.value(value: _presence),
        ChangeNotifierProvider<AuthController>.value(value: _auth),
        ChangeNotifierProvider<FavoritesController>.value(value: _favorites),
        ChangeNotifierProvider<FeedController>.value(value: _feed),
        ChangeNotifierProvider<WatchController>.value(value: _watch),
        ChangeNotifierProvider<AdsController>.value(value: _ads),
        ChangeNotifierProvider<MaintenanceController>.value(value: _maintenance),
      ],
      child: MaterialApp(
        title: BrandAssets.appName,
        navigatorKey: appNavigatorKey,
        debugShowCheckedModeBanner: false,
        theme: AppTheme.dark,
        darkTheme: AppTheme.dark,
        themeMode: ThemeMode.dark,
        navigatorObservers: [_presence],
        onGenerateRoute: AppRouter.onGenerateRoute,
        builder: (context, child) => _MaintenanceGate(child: child ?? const SizedBox.shrink()),
        home: const _Launch(),
      ),
    );
  }
}

/// The launch video (see SplashScreen), then the main shell. The feed,
/// sign-in check, quota and update check load in the background while it
/// plays; an update prompt, if one is due, appears once the shell is up.
class _Launch extends StatefulWidget {
  const _Launch();

  @override
  State<_Launch> createState() => _LaunchState();
}

class _LaunchState extends State<_Launch> {
  bool _ready = false;

  @override
  Widget build(BuildContext context) {
    return AnimatedSwitcher(
      duration: AppMotion.slow,
      child: _ready
          ? const MainShell()
          : SplashScreen(onFinished: () {
              if (!mounted) return;
              setState(() => _ready = true);
              // After the cross-fade, so the prompt lands on the home screen.
              Future.delayed(AppMotion.slow, AppUpdater.instance.promptIfNeeded);
            }),
    );
  }
}

/// Maintenance mode covers every screen (admins excepted — the server lets
/// them through too). The app underneath stays where it was, paused, and
/// carries on when maintenance ends.
class _MaintenanceGate extends StatelessWidget {
  const _MaintenanceGate({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final maintenance = context.watch<MaintenanceController>();
    final isAdmin = context.select<AuthController, bool>((a) => a.user?.isAdmin ?? false);
    if (!maintenance.enabled || isAdmin) return child;
    return Stack(
      fit: StackFit.expand,
      children: [
        Offstage(child: TickerMode(enabled: false, child: child)),
        MaintenanceScreen(info: maintenance.info, onCheckAgain: maintenance.check),
      ],
    );
  }
}

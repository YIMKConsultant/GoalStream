import 'dart:async';

import 'package:flutter/widgets.dart';

import '../../core/network/goalstream_api.dart';
import '../../shared/models/models.dart';

/// Maintenance mode for the whole app (Admin → Settings on the website).
///
/// The server says the same thing three ways, whichever arrives first: the
/// socket's `maintenance` event (on connect, and the moment an admin switches
/// it), a 503 `MAINTENANCE` answer to any call, and `GET /maintenance` — asked
/// on start, on return to the app, and every [pollInterval] while it is on,
/// so the app reopens by itself even without the socket.
class MaintenanceController extends ChangeNotifier with WidgetsBindingObserver {
  MaintenanceController(this._api, {this.pollInterval = const Duration(seconds: 30)});

  final GoalStreamApi _api;
  final Duration pollInterval;

  MaintenanceInfo _info = MaintenanceInfo.off;
  Timer? _poll;
  bool _started = false;
  bool _disposed = false;

  MaintenanceInfo get info => _info;
  bool get enabled => _info.enabled;

  /// Called after maintenance ends, so live data is fetched again at once.
  VoidCallback? onEnded;

  void start() {
    if (_started) return;
    _started = true;
    WidgetsBinding.instance.addObserver(this);
    unawaited(check());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) unawaited(check());
  }

  /// Ask the server now. An unreachable server is not maintenance: the last answer stays.
  Future<void> check() async {
    try {
      apply(await _api.maintenance());
    } catch (_) {/* offline, or a server without maintenance mode */}
  }

  /// From the socket or a 503 answer.
  void applyJson(Map<String, dynamic> json) => apply(MaintenanceInfo.fromJson(json));

  void apply(MaintenanceInfo next) {
    if (_disposed) return;
    final was = _info.enabled;
    _info = next;
    _poll?.cancel();
    _poll = next.enabled ? Timer.periodic(pollInterval, (_) => unawaited(check())) : null;
    notifyListeners();
    if (was && !next.enabled) onEnded?.call();
  }

  @override
  void dispose() {
    _disposed = true;
    WidgetsBinding.instance.removeObserver(this);
    _poll?.cancel();
    super.dispose();
  }
}

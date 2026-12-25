import 'dart:async';

import 'package:flutter/widgets.dart';

import '../../core/network/goalstream_api.dart';
import '../../shared/models/models.dart';
import '../auth/auth_controller.dart';

/// The viewer's daily watch allowance, shared by every Watch button and the
/// Me tab. Same rules as the website: guests are counted per IP, accounts
/// per user across the website and the app.
class WatchController extends ChangeNotifier with WidgetsBindingObserver {
  WatchController(this._api, this._auth) {
    _auth.addListener(_onAuthChanged);
    _lastUserKey = _userKey;
  }

  final GoalStreamApi _api;
  final AuthController _auth;

  WatchQuota? _quota;
  Timer? _timer;
  String _lastUserKey = '';
  bool _started = false;

  WatchQuota? get quota => _quota;

  /// This match was already opened today — reopening it is free.
  bool watchedToday(String matchId) => _quota?.watchedToday.contains(matchId) ?? false;

  String get _userKey => _auth.signedIn ? '${_auth.user?.id}:${_auth.user?.role}' : 'guest';

  void start() {
    if (_started) return;
    _started = true;
    WidgetsBinding.instance.addObserver(this);
    unawaited(refresh());
    _timer = Timer.periodic(const Duration(minutes: 5), (_) => refresh());
  }

  Future<void> refresh() async {
    try {
      _quota = await _api.quota();
      notifyListeners();
    } catch (_) {
      // Offline or an older server: keep what we have.
    }
  }

  void _onAuthChanged() {
    final key = _userKey;
    if (key == _lastUserKey) return;
    _lastUserKey = key;
    unawaited(refresh());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // The day may have reset, or an admin changed the limits, while away.
    if (state == AppLifecycleState.resumed) unawaited(refresh());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _auth.removeListener(_onAuthChanged);
    if (_started) WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }
}

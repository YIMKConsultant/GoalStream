import 'dart:async';

import 'package:flutter/widgets.dart';

import '../../core/network/api_exception.dart';
import '../../core/network/goalstream_api.dart';
import '../../core/services/feed_socket_service.dart';
import '../../core/utils/match_utils.dart';
import '../../shared/models/models.dart';

/// App-wide live data: every fixture in the feed, the competitions and clubs
/// derived from them, and the feed's health.
///
/// Fed by the Socket.IO push (no polling), with a REST fallback when the
/// socket cannot connect. The socket is dropped while the app is in the
/// background and resumed on return — the admin's "online" count then
/// reflects people actually using the app.
class FeedController extends ChangeNotifier with WidgetsBindingObserver {
  FeedController(this._api, {void Function(Map<String, dynamic>)? onMaintenance}) {
    _socket = FeedSocketService(onSnapshot: _apply, onState: _onSocketState, onMaintenance: onMaintenance);
  }

  final GoalStreamApi _api;
  late final FeedSocketService _socket;

  List<Fixture> _matches = const [];
  List<League> _leagues = const [];
  List<Team> _teams = const [];
  ApiStatus? _status;

  List<Fixture> _live = const [];
  List<Fixture> _upcoming = const [];
  List<Fixture> _finished = const [];

  bool _hasData = false;
  bool _connected = false;
  bool _failed = false;
  bool _refreshing = false;
  String? _lastError;
  Completer<void>? _pendingRefresh;
  Timer? _fallbackTimer;
  bool _started = false;

  // ── Public state ────────────────────────────────────────────────────────

  List<Fixture> get matches => _matches;
  List<League> get leagues => _leagues;
  List<Team> get teams => _teams;
  ApiStatus? get status => _status;

  /// In play (LIVE + half time).
  List<Fixture> get live => _live;

  /// Scheduled, soonest first.
  List<Fixture> get upcoming => _upcoming;

  /// Results, most recent first.
  List<Fixture> get finished => _finished;

  /// No snapshot has arrived yet.
  bool get loading => !_hasData && !_failed;

  /// No data at all and the server cannot be reached.
  bool get failed => _failed && !_hasData;

  bool get connected => _connected;
  bool get refreshing => _refreshing;
  String? get lastError => _lastError;

  Fixture? matchById(String id) {
    for (final m in _matches) {
      if (m.id == id) return m;
    }
    return null;
  }

  League? leagueById(String id) {
    for (final l in _leagues) {
      if (l.id == id || l.code.toLowerCase() == id.toLowerCase()) return l;
    }
    return null;
  }

  Team? teamById(String id) {
    for (final t in _teams) {
      if (t.id == id) return t;
    }
    return null;
  }

  List<Fixture> matchesForLeague(String id) => _matches.where((m) => m.league.id == id).toList();

  List<Fixture> matchesForTeam(String id) => MatchUtils.sortByKickoff(_matches.where((m) => m.involves(id)));

  Set<String> get liveTeamIds => {
        for (final m in _live) ...[m.homeTeam.id, m.awayTeam.id],
      };

  // ── Lifecycle ───────────────────────────────────────────────────────────

  void start() {
    if (_started) return;
    _started = true;
    WidgetsBinding.instance.addObserver(this);
    _socket.connect();
    _armFallback();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    switch (state) {
      case AppLifecycleState.resumed:
        _socket.connect();
        _armFallback();
      case AppLifecycleState.paused:
      case AppLifecycleState.detached:
        _socket.pause();
      case AppLifecycleState.inactive:
      case AppLifecycleState.hidden:
        break;
    }
  }

  /// Tell the server which screen is open (for the admin's presence view).
  void reportPage(String page) => _socket.reportPage(page);

  /// Pull-to-refresh. Resolves when fresh data arrived (or after a timeout).
  Future<void> refresh() async {
    if (_refreshing) {
      await _pendingRefresh?.future;
      return;
    }
    _refreshing = true;
    notifyListeners();
    try {
      if (_socket.requestRefresh()) {
        _pendingRefresh = Completer<void>();
        await _pendingRefresh!.future.timeout(const Duration(seconds: 6), onTimeout: () {});
      } else {
        await _loadOverHttp();
      }
    } finally {
      _pendingRefresh = null;
      _refreshing = false;
      notifyListeners();
    }
  }

  // ── Internals ───────────────────────────────────────────────────────────

  void _apply(FeedSnapshot s) {
    _matches = s.matches;
    _leagues = s.leagues;
    _teams = s.teams;
    _status = s.status ?? _status;
    _live = MatchUtils.live(_matches);
    _upcoming = MatchUtils.upcoming(_matches);
    _finished = MatchUtils.finished(_matches);
    _hasData = true;
    _failed = false;
    _lastError = null;
    _pendingRefresh?.complete();
    _pendingRefresh = null;
    notifyListeners();
  }

  void _onSocketState(SocketState state) {
    final connected = state == SocketState.connected;
    if (connected == _connected) return;
    _connected = connected;
    if (connected) _failed = false;
    notifyListeners();
  }

  /// If the socket has not delivered anything shortly after starting (blocked
  /// websockets, captive portal…), fetch the feed over plain HTTP once.
  void _armFallback() {
    _fallbackTimer?.cancel();
    _fallbackTimer = Timer(const Duration(seconds: 6), () {
      if (!_connected || !_hasData) _loadOverHttp();
    });
  }

  Future<void> _loadOverHttp() async {
    try {
      final results = await Future.wait([
        _api.matches(status: 'all'),
        _api.leagues(),
        _api.teams(),
        _api.status(),
      ]);
      _apply(FeedSnapshot(
        matches: results[0] as List<Fixture>,
        leagues: results[1] as List<League>,
        teams: results[2] as List<Team>,
        status: results[3] as ApiStatus,
      ));
    } on ApiException catch (e) {
      _lastError = e.message;
      if (!_hasData) _failed = true;
      notifyListeners();
    } catch (e) {
      _lastError = e.toString();
      if (!_hasData) _failed = true;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _fallbackTimer?.cancel();
    _socket.dispose();
    super.dispose();
  }
}

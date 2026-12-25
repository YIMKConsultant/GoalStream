import 'dart:async';
import 'dart:math';

import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../core/network/goalstream_api.dart';
import '../../shared/models/models.dart';
import '../auth/auth_controller.dart';
import 'ad_deck.dart';

/// FTB's own ads, as the app sees them: one call to our backend
/// (`GET /api/ads?platform=app`) feeds every [AdSlot]. There is no ad SDK and
/// no ad network — the server decides what runs, where, and for whom (ads
/// off, a placement switched off, or an ad-free role all come back empty).
///
/// Fetched again when the account changes, when the app returns to the
/// foreground and every few minutes, so new and ended campaigns show up
/// without an update. Seen ads are reported in small batches.
///
/// Where a placement has more than one campaign, its slots rotate: every
/// [rotateEvery] (while the app is on screen) the first slot of each
/// placement deals the next ad from that placement's shuffled [AdDeck], where
/// every campaign has as many cards as its weight (priority normal 1, high 2,
/// max 4); further slots in a list take the others in a weighted-random order.
class AdsController extends ChangeNotifier with WidgetsBindingObserver {
  AdsController(this._api, this._auth) {
    _auth.addListener(_onAuthChanged);
    _lastUserKey = _userKey;
  }

  final GoalStreamApi _api;
  final AuthController _auth;

  AdConfig _config = AdConfig.empty;
  Timer? _refreshTimer;
  Timer? _flushTimer;
  String _lastUserKey = '';
  bool _started = false;
  final List<({int id, String placement})> _seen = [];
  Timer? _rotateTimer;
  bool _foreground = true;
  final _random = Random();

  /// Per placement, the order the slots use until the next rotation.
  Map<String, List<Ad>> _order = const {};
  final Map<String, AdDeck> _decks = {};

  static const rotateEvery = Duration(seconds: 20);

  /// When the pop-up last showed on this phone, and which (kept across launches).
  DateTime _popupShownAt = DateTime.fromMillisecondsSinceEpoch(0);
  AdDeck _popupDeck = AdDeck();
  static const _popupShownKey = 'ads.popup_shown_at';
  static const _popupLastKey = 'ads.popup_last_ad';

  static const _flushAfter = Duration(seconds: 4);
  static const _maxBatch = 50;

  /// The ads for [placement] in this rotation's order (empty when none run).
  List<Ad> adsFor(String placement) => _order[placement] ?? const [];

  /// The [index]-th ad for a placement that repeats down a list. Each slot
  /// gets a different campaign; once every running one has been placed, the
  /// remaining slots stay empty rather than repeat an ad.
  Ad? adAt(String placement, int index) {
    final list = adsFor(placement);
    return index < list.length ? list[index] : null;
  }

  /// The ad for the [index]-th slot of a placement that sits in every item
  /// (each live match card): campaigns take turns and may repeat, so every
  /// item carries one.
  Ad? adRotating(String placement, int index) {
    final list = adsFor(placement);
    return list.isEmpty ? null : list[index % list.length];
  }

  // ── Pop-up ──────────────────────────────────────────────────────────────

  /// How long the pop-up stays before it can be closed.
  Duration get popupCloseAfter => _config.popupCloseAfter;

  /// Time between two pop-ups (Admin → Settings).
  Duration get popupEvery => _config.popupEvery;

  /// How long until a pop-up may show (zero when due), or null when none runs.
  Duration? get popupDueIn {
    if (adsFor(AdPlacement.popup).isEmpty) return null;
    final left = _popupShownAt.add(_config.popupEvery).difference(DateTime.now());
    return left.isNegative ? Duration.zero : left;
  }

  /// The next pop-up campaign from its deck (never the last one shown while another runs).
  Ad? pickPopup() => _popupDeck.draw(adsFor(AdPlacement.popup));

  /// Starts the wait for the next pop-up (also after a banner that would not load).
  void markPopupShown() {
    _popupShownAt = DateTime.now();
    final last = _popupDeck.last;
    unawaited(SharedPreferences.getInstance().then((p) async {
      await p.setInt(_popupShownKey, _popupShownAt.millisecondsSinceEpoch);
      if (last != null) await p.setInt(_popupLastKey, last);
    }).catchError((_) {}));
  }

  Future<void> _loadPopupState() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final at = prefs.getInt(_popupShownKey);
      if (_popupDeck.last == null) _popupDeck = AdDeck(last: prefs.getInt(_popupLastKey));
      if (at != null && at > _popupShownAt.millisecondsSinceEpoch) {
        _popupShownAt = DateTime.fromMillisecondsSinceEpoch(at);
        notifyListeners();
      }
    } catch (_) {
      // No storage: the pop-up is paced for this run only.
    }
  }

  AdSlotInfo? slot(String placement) {
    for (final s in _config.slots) {
      if (s.id == placement) return s;
    }
    return null;
  }

  String get _userKey => _auth.signedIn ? '${_auth.user?.id}:${_auth.user?.role}' : 'guest';

  void start() {
    if (_started) return;
    _started = true;
    WidgetsBinding.instance.addObserver(this);
    unawaited(_loadPopupState());
    unawaited(refresh());
    _refreshTimer = Timer.periodic(const Duration(minutes: 5), (_) => refresh());
  }

  Future<void> refresh() async {
    try {
      _config = await _api.ads();
      _arrange(rotate: false);
      _syncRotation();
      notifyListeners();
    } catch (_) {
      // Offline or an older server: keep what we have (or show none).
    }
  }

  /// Sets each placement's order: its deck's next ad first, then the rest in a
  /// weighted-random order (sort by u^(1/weight)). Without [rotate] (a
  /// refresh), the ad in front stays while it still runs, so nothing jumps.
  void _arrange({required bool rotate}) {
    final next = <String, List<Ad>>{};
    for (final MapEntry(key: placement, value: list) in _config.ads.entries) {
      if (list.length < 2 || placement == AdPlacement.popup) {
        next[placement] = list;
        continue;
      }
      final current = _order[placement]?.firstOrNull;
      final lead = (rotate ? null : list.where((a) => a.id == current?.id).firstOrNull) ??
          _decks.putIfAbsent(placement, () => AdDeck(random: _random)).draw(list)!;
      final rest = [
        for (final ad in list)
          if (ad.id != lead.id) (ad: ad, key: pow(_random.nextDouble(), 1 / ad.weight)),
      ]..sort((a, b) => b.key.compareTo(a.key));
      next[placement] = [lead, for (final r in rest) r.ad];
    }
    _order = next;
  }

  /// Rotate only while some slot has a choice (the pop-up paces itself) and the app is on screen.
  void _syncRotation() {
    final needed = _started && _foreground && _config.ads.entries.any((e) => e.key != AdPlacement.popup && e.value.length > 1);
    if (!needed) {
      _rotateTimer?.cancel();
      _rotateTimer = null;
    } else {
      _rotateTimer ??= Timer.periodic(rotateEvery, (_) {
        _arrange(rotate: true);
        notifyListeners();
      });
    }
  }

  /// Called by a slot once its ad has been half on screen for a second.
  void reportImpression(int id, String placement) {
    _seen.add((id: id, placement: placement));
    if (_seen.length >= _maxBatch) {
      _flush();
    } else {
      _flushTimer ??= Timer(_flushAfter, _flush);
    }
  }

  void _flush() {
    _flushTimer?.cancel();
    _flushTimer = null;
    if (_seen.isEmpty) return;
    final batch = _seen.take(_maxBatch).toList();
    _seen.removeRange(0, batch.length);
    // Counting is best-effort; the server ignores repeats, so a retry is never needed.
    unawaited(_api.reportAdImpressions(batch).catchError((_) {}));
    if (_seen.isNotEmpty) _flushTimer = Timer(_flushAfter, _flush);
  }

  void _onAuthChanged() {
    final key = _userKey;
    if (key == _lastUserKey) return;
    _lastUserKey = key;
    unawaited(refresh());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _foreground = true;
      _syncRotation();
      unawaited(refresh());
    }
    if (state == AppLifecycleState.paused) {
      _foreground = false;
      _syncRotation();
      _flush();
    }
  }

  @override
  void dispose() {
    _flush();
    _refreshTimer?.cancel();
    _flushTimer?.cancel();
    _rotateTimer?.cancel();
    _auth.removeListener(_onAuthChanged);
    if (_started) WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }
}

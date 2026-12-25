import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../core/network/goalstream_api.dart';
import '../../core/services/local_store.dart';
import '../../shared/models/models.dart';
import '../auth/auth_controller.dart';

/// Starred match ids. Always kept on this device; when signed in they are
/// also saved to the account, so the same stars show on the website.
class FavoritesController extends ChangeNotifier {
  FavoritesController(this._store, this._api, this._auth) : _ids = [..._store.favorites];

  final LocalStore _store;
  final GoalStreamApi _api;
  final AuthController _auth;
  final List<String> _ids;
  int? _syncedUser;

  List<String> get ids => List.unmodifiable(_ids);
  int get count => _ids.length;

  bool isFavorite(String matchId) => _ids.contains(matchId);

  /// Start following sign-in changes (merges on sign-in).
  void start() {
    _auth.addListener(_onAuthChanged);
    _onAuthChanged();
  }

  void _onAuthChanged() {
    final id = _auth.signedIn ? _auth.user?.id : null;
    if (id == _syncedUser) return;
    _syncedUser = id;
    if (id != null) unawaited(_sync());
  }

  /// Merge this device's stars into the account, then use the account's list
  /// (which includes stars made on the website).
  Future<void> _sync() async {
    try {
      final merged = await _api.syncFavorites(_ids);
      _ids
        ..clear()
        ..addAll(merged);
      _persist();
    } catch (_) {
      // Offline or an older server — keep the local list.
    }
  }

  /// Returns the new state (true = now a favourite).
  bool toggle(String matchId, {Fixture? match}) {
    final added = !_ids.remove(matchId);
    if (added) _ids.add(matchId);
    _persist();
    if (_auth.signedIn) {
      final call = added
          ? _api.addFavorite(matchId, label: match?.title, league: match?.league.name, kickoff: match?.startTime)
          : _api.removeFavorite(matchId);
      unawaited(call.catchError((_) {}));
    }
    return added;
  }

  void clear() {
    _ids.clear();
    _persist();
    if (_auth.signedIn) unawaited(_api.clearFavorites().catchError((_) {}));
  }

  void _persist() {
    notifyListeners();
    _store.saveFavorites(_ids);
  }

  @override
  void dispose() {
    _auth.removeListener(_onAuthChanged);
    super.dispose();
  }
}

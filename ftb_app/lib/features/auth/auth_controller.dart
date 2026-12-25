import 'package:flutter/foundation.dart';

import '../../core/network/api_exception.dart';
import '../../core/network/goalstream_api.dart';
import '../../core/services/local_store.dart';
import '../../shared/models/models.dart';

/// Who is signed in, if anyone. Accounts are optional for browsing, exactly
/// as on the website; an account gets a bigger daily watch limit than a
/// guest, and favourites synced with the website.
class AuthController extends ChangeNotifier {
  AuthController(this._api, this._store)
      : _token = _store.token,
        // The cached account only counts while its token is stored with it.
        _user = (_store.token?.isNotEmpty ?? false) ? User.decode(_store.userJson) : null;

  final GoalStreamApi _api;
  final LocalStore _store;

  String? _token;
  User? _user;

  User? get user => _user;
  bool get signedIn => _user != null && (_token?.isNotEmpty ?? false);

  /// Read by the API client for the Authorization header.
  String? get token => _token;

  Future<User> login(String username, String password) async {
    final s = await _api.login(username.trim(), password);
    return _adopt(s.token, s.user);
  }

  /// Sign-up step 1: emails a 6-digit code to confirm the address.
  Future<OtpSent> signupStart(String username, String email, String password) => _api.signupStart(username.trim(), email.trim(), password);

  /// Sign-up step 2: confirm the code — creates the account and signs in.
  Future<User> signupVerify(String email, String code) async {
    final s = await _api.signupVerify(email, code);
    return _adopt(s.token, s.user);
  }

  Future<void> changePassword(String current, String next) => _api.changePassword(current, next);

  /// Rename; the account shown everywhere updates at once.
  Future<User> updateUsername(String username) async => _replaceUser(await _api.updateUsername(username.trim()));

  /// Change email, step 1: the current password, then a code goes to the new address.
  Future<OtpSent> emailChangeStart(String email, String password) => _api.emailChangeStart(email.trim(), password);

  /// Step 2: the code from the new address switches the account to it.
  Future<User> emailChangeVerify(String email, String code) async => _replaceUser(await _api.emailChangeVerify(email, code));

  Future<User> _replaceUser(User fresh) async {
    _user = fresh;
    notifyListeners();
    await _store.saveUser(fresh.encode());
    return fresh;
  }

  /// Sign out: the server deletes this session (the token is dead
  /// everywhere), then the token and cached account are deleted from the
  /// device — even when offline.
  Future<void> logout() async {
    if (_token != null && _token!.isNotEmpty) {
      try {
        await _api.logout().timeout(const Duration(seconds: 5));
      } catch (_) {
        // Offline: the session simply expires on the server.
      }
    }
    _token = null;
    _user = null;
    notifyListeners();
    await _store.clearSession();
  }

  /// Delete the account on the server, then forget it on this phone: the
  /// token, the cached account and the favourites. Throws (nothing changes
  /// on the phone) when the password is wrong or the server can't be reached.
  Future<void> deleteAccount(String password) async {
    await _api.deleteAccount(password);
    _token = null;
    _user = null;
    notifyListeners();
    await _store.clearAccountData();
  }

  /// Re-read the account; the stored copy is a snapshot from sign-in time.
  /// Only an explicit 401 signs the user out — a server that is merely down
  /// must not end the session.
  Future<void> refreshUser() async {
    if (_token == null || _token!.isEmpty) return;
    try {
      final fresh = await _api.me();
      _user = fresh;
      notifyListeners();
      await _store.saveUser(fresh.encode());
    } on ApiException catch (e) {
      if (e.isUnauthorized) await _dropSession();
    } catch (_) {
      // Offline — keep the stored session.
    }
  }

  /// Keep the renewed token the server handed back (sliding sign-in).
  Future<void> tokenRenewed(String token) async {
    if (_token == null || _user == null) return;
    _token = token;
    await _store.saveSession(token, _user!.encode());
  }

  /// The server rejected the token (logged out, expired, disabled, password
  /// changed): delete it from the device without calling the server.
  Future<void> sessionRejected() => _dropSession();

  Future<void> _dropSession() async {
    if (_token == null && _user == null) return;
    _token = null;
    _user = null;
    notifyListeners();
    await _store.clearSession();
  }

  Future<User> _adopt(String token, User user) async {
    _token = token;
    _user = user;
    notifyListeners();
    await _store.saveSession(token, user.encode());
    return user;
  }
}

/// Client-side checks mirroring the server's `validateNewAccount`, so the
/// form can explain a problem before a round trip.
abstract final class AccountRules {
  static String? username(String v) {
    final s = v.trim();
    if (s.length < 3 || s.length > 50) return 'Username must be 3–50 characters';
    if (!RegExp(r'^[A-Za-z0-9_.-]+$').hasMatch(s)) {
      return 'Use letters, numbers, dot, dash and underscore only';
    }
    return null;
  }

  static String? code(String v) => RegExp(r'^\d{6}$').hasMatch(v) ? null : 'Enter the 6-digit code';

  static String? email(String v) => RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(v.trim()) ? null : 'Enter a valid email address';

  static String? password(String v) => v.length < 8 ? 'Password must be at least 8 characters' : null;
}

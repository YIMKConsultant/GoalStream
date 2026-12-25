import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Everything the app keeps on the device, behind one small interface.
///
/// Keys match the web app's localStorage keys, so the meaning is the same on
/// both clients.
///
/// The sign-in token lives in [FlutterSecureStorage] (encrypted with a key
/// held in the Android Keystore); everything else — the cached profile,
/// favourites, settings — is not secret and stays in shared preferences.
/// [open] reads the token once, so [token] stays synchronous.
class LocalStore {
  LocalStore._(this._prefs, this._secure, this._token);

  final SharedPreferences _prefs;
  final FlutterSecureStorage _secure;
  String? _token;

  static const _tokenKey = 'goalstream_token';
  static const _userKey = 'goalstream_user';
  static const _favoritesKey = 'football_stream_favorites';
  static const _launchSoundKey = 'goalstream_launch_sound';

  static Future<LocalStore> open({FlutterSecureStorage secure = const FlutterSecureStorage()}) async {
    final prefs = await SharedPreferences.getInstance();
    String? token;
    try {
      token = await secure.read(key: _tokenKey);
    } catch (_) {
      // Keystore unreadable (e.g. restored onto another phone): sign in again.
      await secure.deleteAll().catchError((_) {});
    }
    // Builds before 1.1.0 kept the token in plain prefs: move it, then remove it.
    final legacy = prefs.getString(_tokenKey);
    if (legacy != null) {
      if (token == null && legacy.isNotEmpty) {
        await secure.write(key: _tokenKey, value: legacy);
        token = legacy;
      }
      await prefs.remove(_tokenKey);
    }
    return LocalStore._(prefs, secure, token);
  }

  // Sign-in
  String? get token => _token;
  String? get userJson => _prefs.getString(_userKey);

  Future<void> saveSession(String token, String userJson) async {
    _token = token;
    await _secure.write(key: _tokenKey, value: token);
    await _prefs.setString(_userKey, userJson);
  }

  Future<void> saveUser(String userJson) => _prefs.setString(_userKey, userJson);

  Future<void> clearSession() async {
    _token = null;
    await _secure.delete(key: _tokenKey);
    await _prefs.remove(_userKey);
  }

  /// After the account is deleted: nothing of it stays on the phone.
  Future<void> clearAccountData() async {
    await clearSession();
    await _prefs.remove(_favoritesKey);
  }

  // Favourites (match ids)
  List<String> get favorites => _prefs.getStringList(_favoritesKey) ?? const [];
  Future<void> saveFavorites(List<String> ids) => _prefs.setStringList(_favoritesKey, ids);

  // Launch sound (Me → Launch sound). On unless turned off.
  bool get launchSound => _prefs.getBool(_launchSoundKey) ?? true;
  Future<void> setLaunchSound(bool on) => _prefs.setBool(_launchSoundKey, on);
}

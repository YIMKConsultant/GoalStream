import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:package_info_plus/package_info_plus.dart';

/// The single source of truth for environment-specific values.
///
/// Every URL the app talks to comes from here, and everything here comes from
/// the bundled `.env` file. Switching from the local backend to the VPS is an
/// edit to `.env` and a rebuild — no Dart code changes.
class AppConfig {
  AppConfig._();

  static const String envFile = '.env';

  static bool _loaded = false;

  /// Load `.env`. Call once, before `runApp`.
  static Future<void> load() async {
    if (_loaded) return;
    try {
      await dotenv.load(fileName: envFile);
    } catch (_) {
      // A missing or empty file must not crash the app on launch; the app
      // then shows its "can't connect" banner, which points at the problem.
      dotenv.loadFromString(envString: 'APP_ENV=unconfigured');
    }
    try {
      final pkg = await PackageInfo.fromPlatform();
      if (pkg.version.isNotEmpty) appVersion = pkg.version;
      buildNumber = int.tryParse(pkg.buildNumber) ?? 0;
    } catch (_) {
      // Tests and unsupported platforms keep the defaults below.
    }
    _loaded = true;
  }

  static String _read(String key, [String fallback = '']) {
    final value = dotenv.maybeGet(key)?.trim() ?? '';
    return value.isEmpty ? fallback : value;
  }

  /// One URL, without a trailing slash. `.env` takes a single address per
  /// key; if several are listed (comma-separated) the first one is used, so a
  /// typo can't crash the app on launch.
  static String _stripSlash(String url) =>
      url.split(',').map((u) => u.trim()).firstWhere((u) => u.isNotEmpty, orElse: () => '').replaceAll(RegExp(r'/+$'), '');

  /// Label for the active environment (local / production / …).
  static String get environment => _read('APP_ENV', 'local');

  /// Base URL of the GoalStream backend, without a trailing slash.
  static String get apiBaseUrl => _stripSlash(_read('API_BASE_URL', 'http://10.0.2.2:3000'));

  /// Socket.IO server for the live feed. Defaults to [apiBaseUrl].
  static String get socketUrl => _stripSlash(_read('SOCKET_URL', apiBaseUrl));

  /// Public GoalStream website (Me → About → Open the website).
  /// Defaults to [apiBaseUrl].
  static String get websiteUrl => _stripSlash(_read('WEBSITE_URL', apiBaseUrl));

  static Duration get requestTimeout {
    final seconds = int.tryParse(_read('REQUEST_TIMEOUT_SECONDS', '20')) ?? 20;
    return Duration(seconds: seconds.clamp(3, 120));
  }

  /// Empty ad slots show an outline with their size — for laying out
  /// screens only, never in a release build (`AD_PLACEHOLDERS=true`).
  static bool get adPlaceholders => _read('AD_PLACEHOLDERS').toLowerCase() == 'true';

  /// How this client identifies itself to the backend, so the admin console
  /// can count mobile users separately from web visitors.
  static const String clientTag = 'mobile';
  static const String clientHeader = 'X-GoalStream-Client';

  /// The installed version ("1.1.0") and Android build code (10100), read
  /// from the package at start-up (see [load]).
  static String appVersion = '1.1.0';
  static int buildNumber = 0;

  /// How the app names itself to the update check (`/api/app-version?app=…`).
  /// Matches the app's slug in the admin console (Admin → App).
  static String get appSlug => _read('APP_SLUG', 'goalstream');
}

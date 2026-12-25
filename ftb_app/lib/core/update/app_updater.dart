import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../config/app_config.dart';
import '../network/api_client.dart';
import 'update_dialog.dart';

/// In-app updates.
///
/// On launch the app asks the backend which build is live
/// (`GET /api/app-version?app=goalstream`), compares the installed Android
/// version code with it, and — when behind — offers to download the APK and
/// hand it to Android's installer. The admin console (Admin → App) is the
/// only source of truth: publishing or rolling back a build there is all it
/// takes; nothing about "the latest version" is compiled into the app.
///
/// Two kinds of prompt:
///  * optional — a newer build exists. "Later" snoozes that build for a day.
///  * required — this build is below the release's minimum supported build,
///    or the release is marked force-update. The prompt can't be dismissed.
///
/// A failed check (offline, server down) never blocks a normal launch — except
/// that the last successful answer is remembered, so a phone can't escape a
/// required update by going offline.
///
/// Android only; a silent no-op everywhere else.
class AppUpdater with WidgetsBindingObserver {
  AppUpdater._();
  static final AppUpdater instance = AppUpdater._();

  static const _channel = MethodChannel('com.goalstream/app_updater');
  static const _prefLastInfo = 'app_update.last_info';
  static const _prefSnoozedCode = 'app_update.snoozed_code';
  static const _prefSnoozedAt = 'app_update.snoozed_at';
  static const _snoozeFor = Duration(hours: 24);

  /// Coming back to an app left open for this long checks again.
  static const _recheckAfter = Duration(hours: 6);

  GlobalKey<NavigatorState>? _navigatorKey;
  Future<UpdateDecision>? _pending;
  DateTime? _checkedAt;
  bool _dialogOpen = false;
  bool _launchPromptDone = false;

  bool get supported => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  /// The Google Play build (`--flavor play`). Play delivers its updates and
  /// does not allow apps to install APKs themselves, so that build has no
  /// install permission: the version check still runs (a required update
  /// still blocks the app), but "Update" opens the Play Store listing.
  /// The `direct` build (APK from goalstream.pro/app) updates itself.
  static bool get fromPlayStore => appFlavor == 'play';
  static const playStoreUrl = 'https://play.google.com/store/apps/details?id=com.goalstream.app';

  /// Starts the launch check straight away, so its answer is usually ready by
  /// the time the splash ends. Call once from main(), before runApp.
  void init({required GlobalKey<NavigatorState> navigatorKey}) {
    _navigatorKey = navigatorKey;
    if (!supported) return;
    _pending = decide();
    _checkedAt = DateTime.now();
    WidgetsBinding.instance.addObserver(this);
    // The play build never downloads APKs (and has no native download folder).
    if (!fromPlayStore) unawaited(_cleanOldDownloads());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed || !_launchPromptDone || _dialogOpen) return;
    final last = _checkedAt;
    if (last != null && DateTime.now().difference(last) < _recheckAfter) return;
    _checkedAt = DateTime.now();
    _pending = decide();
    unawaited(_promptFrom(_pending!));
  }

  /// Shows the update prompt if the launch check says one is due. Safe to call
  /// more than once — it is only shown once per launch.
  Future<void> promptIfNeeded() async {
    if (!supported || _launchPromptDone) return;
    _launchPromptDone = true;
    await _promptFrom(_pending ??= decide());
  }

  Future<void> _promptFrom(Future<UpdateDecision> check) async {
    UpdateDecision decision;
    try {
      decision = await check;
    } catch (e) {
      debugPrint('Update check failed: $e');
      return;
    }
    if (decision.kind == UpdateKind.none || _dialogOpen) return;
    final navigator = _navigatorKey?.currentState;
    final context = navigator?.overlay?.context ?? navigator?.context;
    if (context == null || !context.mounted) return;
    await _show(context, decision);
  }

  Future<void> _show(BuildContext context, UpdateDecision decision) async {
    _dialogOpen = true;
    try {
      await showUpdateDialog(context, decision);
    } finally {
      _dialogOpen = false;
    }
  }

  /// "Check for updates" in Me: always asks the server, ignores "Later", and
  /// says so when the app is already up to date.
  Future<void> checkNow(BuildContext context) async {
    if (!supported || _dialogOpen) return;
    final messenger = ScaffoldMessenger.of(context);
    UpdateDecision decision;
    try {
      decision = await decide(ignoreSnooze: true);
      _checkedAt = DateTime.now();
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text('Could not check for updates. ${describe(e)}')));
      return;
    }
    if (!context.mounted) return;
    if (decision.kind == UpdateKind.none) {
      messenger.showSnackBar(SnackBar(content: Text('You have the latest version (${decision.installed.versionName}).')));
      return;
    }
    await _show(context, decision);
  }

  // ── Deciding ──────────────────────────────────────────────────────────────

  /// Asks for the live release and works out whether — and how urgently —
  /// this install must update. Throws only when the check itself failed AND
  /// nothing remembered says an update is required.
  Future<UpdateDecision> decide({bool ignoreSnooze = false}) async {
    final installed = await installedVersion();
    final prefs = await SharedPreferences.getInstance();

    AppUpdateInfo? info;
    try {
      info = await fetchLatest();
      if (info == null) {
        await prefs.remove(_prefLastInfo);
        return UpdateDecision(kind: UpdateKind.none, info: null, installed: installed);
      }
      await prefs.setString(_prefLastInfo, jsonEncode(info.toJson()));
    } catch (e) {
      // Offline: only a remembered REQUIRED update counts. An optional one can wait.
      final remembered = prefs.getString(_prefLastInfo);
      if (remembered != null) {
        try {
          final last = AppUpdateInfo.fromJson(jsonDecode(remembered) as Map<String, dynamic>);
          if (last.isNewerThan(installed) && last.requiresUpdateOf(installed.versionCode)) {
            return UpdateDecision(kind: UpdateKind.required, info: last, installed: installed, fromCache: true);
          }
        } catch (_) {/* a corrupt memory is ignored */}
      }
      rethrow;
    }

    if (!info.isNewerThan(installed)) return UpdateDecision(kind: UpdateKind.none, info: info, installed: installed);
    final reinstall = !fromPlayStore && await _signedWithOtherKey(info);
    if (info.requiresUpdateOf(installed.versionCode)) {
      return UpdateDecision(kind: UpdateKind.required, info: info, installed: installed, needsReinstall: reinstall);
    }
    if (!ignoreSnooze && _isSnoozed(prefs, info.versionCode)) {
      return UpdateDecision(kind: UpdateKind.none, info: info, installed: installed);
    }
    return UpdateDecision(kind: UpdateKind.optional, info: info, installed: installed, needsReinstall: reinstall);
  }

  List<String>? _mySigners;

  /// Is the release signed with a key this install was not signed with?
  /// Android would then refuse it ("App not installed") however often it is
  /// downloaded, so the prompt asks for a fresh install instead. Unknown on
  /// either side = assume it installs.
  Future<bool> _signedWithOtherKey(AppUpdateInfo info) async {
    final theirs = info.signerSha256?.toLowerCase();
    if (theirs == null || theirs.isEmpty) return false;
    try {
      _mySigners ??= (await _channel.invokeListMethod<String>('signerSha256'))?.map((s) => s.toLowerCase()).toList() ?? const [];
    } catch (_) {
      _mySigners = const [];
    }
    return _mySigners!.isNotEmpty && !_mySigners!.contains(theirs);
  }

  /// What this phone runs — the version code is what Android compares on install.
  Future<InstalledVersion> installedVersion() async {
    final pkg = await PackageInfo.fromPlatform();
    return InstalledVersion(versionName: pkg.version, versionCode: int.tryParse(pkg.buildNumber) ?? 0);
  }

  /// The live release, or null when none is published.
  Future<AppUpdateInfo?> fetchLatest() async {
    final uri = Uri.parse('${AppConfig.apiBaseUrl}/api/app-version').replace(queryParameters: {'app': AppConfig.appSlug});
    final http.Response res;
    try {
      res = await http.get(uri, headers: {'Accept': 'application/json', ...ApiClient.clientHeaders}).timeout(const Duration(seconds: 12));
    } on TimeoutException {
      throw const UpdateException('The server took too long to answer.');
    } on SocketException {
      throw const UpdateException('No internet connection.');
    } on http.ClientException {
      throw const UpdateException('Could not reach the server.');
    }
    Map<String, dynamic>? body;
    try {
      body = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } catch (_) {
      body = null;
    }
    // Nothing published yet (or this app is unknown to the server): no update.
    if (res.statusCode == 404) return null;
    if (res.statusCode != 200 || body == null) {
      throw UpdateException(body?['detail']?.toString() ?? 'Version check failed (${res.statusCode}).');
    }
    final info = AppUpdateInfo.fromJson(body);
    if (info.downloadUrl.scheme != 'https' && !_isLocalHost(info.downloadUrl)) {
      // An APK is only ever installed from an https link (or a dev machine on the LAN).
      throw const UpdateException('The update server is not using a secure (https) link.');
    }
    return info;
  }

  static bool _isLocalHost(Uri uri) {
    final h = uri.host;
    return h == 'localhost' ||
        h == '10.0.2.2' ||
        h.startsWith('127.') ||
        h.startsWith('10.') ||
        h.startsWith('192.168.') ||
        RegExp(r'^172\.(1[6-9]|2\d|3[01])\.').hasMatch(h);
  }

  bool _isSnoozed(SharedPreferences prefs, int versionCode) {
    if (prefs.getInt(_prefSnoozedCode) != versionCode) return false;
    final at = prefs.getInt(_prefSnoozedAt) ?? 0;
    return DateTime.now().millisecondsSinceEpoch - at < _snoozeFor.inMilliseconds;
  }

  /// "Later": don't offer this build again for a day. Never applies to a required update.
  Future<void> snooze(int versionCode) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_prefSnoozedCode, versionCode);
    await prefs.setInt(_prefSnoozedAt, DateTime.now().millisecondsSinceEpoch);
  }

  // ── Downloading ───────────────────────────────────────────────────────────

  /// cache/updates: needs no storage permission, and is the one folder the
  /// FileProvider shares with the installer (res/xml/update_file_paths.xml).
  Future<Directory> _downloadDir() async {
    final path = await _channel.invokeMethod<String>('updatesDir');
    final dir = Directory(path!);
    if (!await dir.exists()) await dir.create(recursive: true);
    return dir;
  }

  /// Tied to the exact file (build code + start of its SHA-256), so a partial
  /// download is only ever resumed onto the very same APK — even if a build
  /// was deleted and its version uploaded again.
  String _fileNameFor(AppUpdateInfo info) {
    final hash = (info.sha256 ?? '').toLowerCase();
    final tag = RegExp(r'^[0-9a-f]{12}').stringMatch(hash);
    return '${AppConfig.appSlug}-${info.versionCode}${tag == null ? '' : '-$tag'}.apk';
  }

  /// Downloads the release's APK (resuming a partial download of the same
  /// build when it can), reporting progress, then verifies it. Cancel with
  /// [cancel]; the partial file is kept so a retry can resume.
  Future<File> download(
    AppUpdateInfo info, {
    required void Function(DownloadProgress progress) onProgress,
    required UpdateCancelToken cancel,
    void Function()? onVerifying,
  }) async {
    final dir = await _downloadDir();
    final target = File('${dir.path}/${_fileNameFor(info)}');
    final partial = File('${target.path}.part');

    // A finished, verified download from an earlier attempt is reused — the
    // user may have backed out of the installer and come back.
    if (await target.exists()) {
      // Quietly: if it fails, it is deleted and downloaded again below, and
      // the dialog must keep showing download progress, not "Checking…".
      if (await _verify(target, info, quiet: true)) {
        onVerifying?.call();
        final size = await target.length();
        onProgress(DownloadProgress(received: size, total: size));
        return target;
      }
    }

    var offset = await partial.exists() ? await partial.length() : 0;
    if (info.fileSize != null && offset >= info.fileSize!) {
      await partial.delete();
      offset = 0;
    }

    final client = http.Client();
    cancel._onCancel = client.close;
    IOSink? sink;
    try {
      final request = http.Request('GET', info.downloadUrl)
        ..headers.addAll({'Accept': 'application/vnd.android.package-archive', ...ApiClient.clientHeaders});
      if (offset > 0) request.headers['Range'] = 'bytes=$offset-';
      final response = await client.send(request).timeout(const Duration(seconds: 20));

      if (response.statusCode == 404) throw const UpdateException('This update is no longer available. Please try again later.');
      if (response.statusCode == 429) throw const UpdateException('Too many downloads right now. Please try again in a few minutes.');
      final resumed = response.statusCode == 206;
      if (response.statusCode != 200 && !resumed) throw UpdateException('The download failed (HTTP ${response.statusCode}).');
      if (!resumed) offset = 0; // the server sent the whole file: start over

      final total = info.fileSize ?? ((response.contentLength ?? 0) + offset);
      var received = offset;
      sink = partial.openWrite(mode: resumed ? FileMode.append : FileMode.write);
      onProgress(DownloadProgress(received: received, total: total));

      // A stalled connection surfaces as an error instead of a download that never ends.
      await for (final chunk in response.stream.timeout(
        const Duration(seconds: 30),
        onTimeout: (s) => s.addError(const UpdateException('The connection stalled. Check your network and try again.')),
      )) {
        if (cancel.isCancelled) throw const UpdateCancelled();
        sink.add(chunk);
        received += chunk.length;
        onProgress(DownloadProgress(received: received, total: total));
      }
      await sink.flush();
      await sink.close();
      sink = null;
      if (cancel.isCancelled) throw const UpdateCancelled();

      if (await target.exists()) await target.delete();
      await partial.rename(target.path);
      onVerifying?.call();
      await _verify(target, info);
      return target;
    } on UpdateCancelled {
      rethrow;
    } on UpdateException {
      rethrow;
    } on TimeoutException {
      throw const UpdateException('The download timed out. Check your network and try again.');
    } on SocketException {
      if (cancel.isCancelled) throw const UpdateCancelled();
      throw const UpdateException('The internet connection was lost. Try again to continue the download.');
    } on http.ClientException {
      if (cancel.isCancelled) throw const UpdateCancelled();
      throw const UpdateException('Could not reach the update server. Try again to continue the download.');
    } finally {
      try {
        await sink?.close();
      } catch (_) {}
      client.close();
    }
  }

  /// The file must be the size the server announced, look like an APK, and
  /// match the announced SHA-256. Anything else is deleted, never installed.
  Future<bool> _verify(File file, AppUpdateInfo info, {bool quiet = false}) async {
    Future<bool> fail(String why) async {
      try {
        await file.delete();
      } catch (_) {}
      if (quiet) return false;
      throw UpdateException(why);
    }

    if (!await file.exists()) return fail('The downloaded file is missing.');
    final length = await file.length();
    if (info.fileSize != null && info.fileSize! > 0 && length != info.fileSize) {
      return fail('The download was incomplete. Please try again.');
    }
    final head = await file.openRead(0, 4).first;
    if (head.length < 4 || head[0] != 0x50 || head[1] != 0x4B || head[2] != 0x03 || head[3] != 0x04) {
      return fail('The downloaded file is not a valid app package. Please try again.');
    }
    if (info.sha256 != null && info.sha256!.isNotEmpty) {
      final String? digest;
      try {
        digest = await _channel.invokeMethod<String>('sha256', {'path': file.path});
      } on PlatformException catch (e) {
        return fail(e.message ?? 'The download could not be checked.');
      }
      if (digest?.toLowerCase() != info.sha256!.toLowerCase()) {
        return fail('The download failed its integrity check. Please try again.');
      }
    }
    return true;
  }

  /// Removes downloads that are not newer than the running build.
  Future<void> _cleanOldDownloads() async {
    try {
      final dir = await _downloadDir();
      final installed = await installedVersion();
      await for (final entry in dir.list()) {
        if (entry is! File) continue;
        final match = RegExp(r'-(\d+)(-[0-9a-f]+)?\.apk(\.part)?$').firstMatch(entry.uri.pathSegments.last);
        final code = match == null ? null : int.tryParse(match.group(1)!);
        if (code == null || code <= installed.versionCode) await entry.delete();
      }
    } catch (e) {
      debugPrint('Update cache cleanup skipped: $e');
    }
  }

  // ── Installing ────────────────────────────────────────────────────────────

  /// Whether Android lets this app start an install (off by default on 8+).
  Future<bool> canInstall() async {
    try {
      return await _channel.invokeMethod<bool>('canInstall') ?? false;
    } on MissingPluginException {
      return false;
    }
  }

  /// The system page where the user allows installs from this app.
  Future<void> openInstallSettings() async {
    try {
      await _channel.invokeMethod<void>('openInstallSettings');
    } on PlatformException catch (e) {
      throw UpdateException(e.message ?? 'Could not open the settings page.');
    }
  }

  /// Hands the verified APK to Android's installer, which asks the user to confirm.
  Future<void> install(File apk) async {
    try {
      await _channel.invokeMethod<void>('installApk', {'path': apk.path});
    } on PlatformException catch (e) {
      throw UpdateException(e.message ?? 'Android could not start the installer.');
    } on MissingPluginException {
      throw const UpdateException('This build of the app cannot install updates itself.');
    }
  }

  static String describe(Object e) => e is UpdateException ? e.message : 'Please try again later.';
}

// ── Types ───────────────────────────────────────────────────────────────────

enum UpdateKind { none, optional, required }

class InstalledVersion {
  const InstalledVersion({required this.versionName, required this.versionCode});
  final String versionName;
  final int versionCode;
}

/// The live release, as `GET /api/app-version` describes it.
class AppUpdateInfo {
  const AppUpdateInfo({
    required this.versionName,
    required this.versionCode,
    required this.minimumVersionCode,
    required this.forceUpdate,
    required this.releaseNotes,
    required this.downloadUrl,
    this.sha256,
    this.fileSize,
    this.signerSha256,
  });

  final String versionName;
  final int versionCode;
  final int minimumVersionCode;
  final bool forceUpdate;
  final List<String> releaseNotes;
  final Uri downloadUrl;
  final String? sha256;
  final int? fileSize;

  /// The certificate the release is signed with — see [UpdateDecision.needsReinstall].
  final String? signerSha256;

  /// Decided by the Android version code, never by comparing "1.0.10" strings.
  /// A release with the installed version NAME is never an update, whatever
  /// its code says — a phone must not be nagged to install the build it has.
  bool isNewerThan(InstalledVersion installed) => versionCode > installed.versionCode && versionName.trim() != installed.versionName.trim();

  /// Must an install on [installedCode] update before it can be used?
  bool requiresUpdateOf(int installedCode) => installedCode < versionCode && (installedCode < minimumVersionCode || forceUpdate);

  factory AppUpdateInfo.fromJson(Map<String, dynamic> j) {
    int asInt(dynamic v) => v is int ? v : int.tryParse('$v') ?? 0;
    // Built from the app's own API address plus the server's path, so a proxy
    // that reports another host can't send the download somewhere else.
    final path = j['download_path']?.toString();
    final url = path != null && path.startsWith('/') ? '${AppConfig.apiBaseUrl}$path' : '${j['download_url'] ?? ''}';
    return AppUpdateInfo(
      versionName: '${j['version_name'] ?? ''}',
      versionCode: asInt(j['version_code']),
      minimumVersionCode: asInt(j['minimum_version_code']),
      forceUpdate: j['force_update'] == true,
      releaseNotes: j['release_notes'] is List ? (j['release_notes'] as List).map((e) => '$e'.trim()).where((s) => s.isNotEmpty).toList() : const [],
      downloadUrl: Uri.parse(url),
      sha256: j['sha256']?.toString(),
      fileSize: j['file_size'] == null ? null : asInt(j['file_size']),
      signerSha256: j['signer_sha256']?.toString(),
    );
  }

  Map<String, dynamic> toJson() => {
        'version_name': versionName,
        'version_code': versionCode,
        'minimum_version_code': minimumVersionCode,
        'force_update': forceUpdate,
        'release_notes': releaseNotes,
        'download_url': downloadUrl.toString(),
        'sha256': sha256,
        'file_size': fileSize,
        'signer_sha256': signerSha256,
      };
}

class UpdateDecision {
  const UpdateDecision({required this.kind, required this.info, required this.installed, this.fromCache = false, this.needsReinstall = false});
  final UpdateKind kind;
  final AppUpdateInfo? info;
  final InstalledVersion installed;

  /// The live check failed and this came from the last remembered answer.
  final bool fromCache;

  /// The release is signed with a different key than this install, so
  /// Android can't update in place: the app must be uninstalled and installed
  /// fresh from the website.
  final bool needsReinstall;

  bool get isRequired => kind == UpdateKind.required;
}

class DownloadProgress {
  const DownloadProgress({required this.received, required this.total});
  final int received;
  final int? total;

  /// 0..1, or null while the size is unknown.
  double? get fraction => (total == null || total! <= 0) ? null : (received / total!).clamp(0.0, 1.0);
}

class UpdateCancelToken {
  bool _cancelled = false;
  void Function()? _onCancel;
  bool get isCancelled => _cancelled;
  void cancel() {
    if (_cancelled) return;
    _cancelled = true;
    _onCancel?.call();
  }
}

class UpdateException implements Exception {
  const UpdateException(this.message);
  final String message;
  @override
  String toString() => message;
}

class UpdateCancelled implements Exception {
  const UpdateCancelled();
}

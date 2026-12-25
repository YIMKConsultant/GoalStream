import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../config/app_config.dart';
import '../network/api_client.dart';

/// Sends uncaught errors to the GoalStream backend (POST /api/crash), where
/// they show in Admin → Activity → Crashes and raise an alert when many
/// arrive at once. Anonymous: message, stack, app and OS version — no
/// account, device id or token; the server scrubs emails, tokens and query
/// strings from the text as well. Release and profile builds only, at most
/// [_maxPerRun] reports per app run.
abstract final class CrashReporter {
  static const _maxPerRun = 5;
  static int _sent = 0;

  /// Call once in main(), before runApp.
  static void install() {
    final previous = FlutterError.onError;
    FlutterError.onError = (details) {
      previous?.call(details);
      report(details.exception, details.stack, fatal: false);
    };
    PlatformDispatcher.instance.onError = (error, stack) {
      report(error, stack, fatal: true);
      return false; // keep the default handling (log + crash on fatal)
    };
  }

  static void report(Object error, StackTrace? stack, {bool fatal = false}) {
    if (kDebugMode || _sent >= _maxPerRun) return;
    // A lost connection is the network's fault, not a bug.
    if (error is SocketException || error is TimeoutException || error is http.ClientException) return;
    _sent += 1;
    final body = jsonEncode({
      'platform': 'android',
      'message': error.toString(),
      'stack': stack?.toString(),
      'app_version': AppConfig.buildNumber > 0 ? '${AppConfig.appVersion}+${AppConfig.buildNumber}' : AppConfig.appVersion,
      'os_version': '${Platform.operatingSystem} ${Platform.operatingSystemVersion}',
      'fatal': fatal,
    });
    unawaited(http
        .post(Uri.parse('${AppConfig.apiBaseUrl}/api/crash'), headers: {'Content-Type': 'application/json', ...ApiClient.clientHeaders}, body: body)
        .timeout(const Duration(seconds: 8))
        .then((_) {}, onError: (_) {}));
  }
}

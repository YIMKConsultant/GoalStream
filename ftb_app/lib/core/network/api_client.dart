import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../config/app_config.dart';
import 'api_exception.dart';
import '../../shared/models/json_utils.dart';

/// Thin JSON client for the GoalStream backend.
///
/// - Base URL and timeout come from [AppConfig] (i.e. from `.env`).
/// - Every request is tagged as coming from the mobile app, so the admin
///   console can count phone users separately (see presence.ts).
/// - A bearer token is attached when the user is signed in.
/// - A failed response becomes an [ApiException] with the server's
///   `detail` / `error` message.
class ApiClient {
  ApiClient({http.Client? client, this.tokenProvider}) : _http = client ?? http.Client();

  final http.Client _http;

  /// Returns the current sign-in token, if any.
  String? Function()? tokenProvider;

  /// Called when the server rejects the token (401): it was logged out,
  /// expired, or the account was disabled. The app then deletes it.
  void Function()? onUnauthorized;

  /// Called with the server's maintenance state when a call is refused with
  /// 503 `MAINTENANCE` (see MaintenanceController).
  void Function(Map<String, dynamic> maintenance)? onMaintenance;

  /// Called with a renewed token (the server swaps day-old tokens on
  /// `GET /auth/me`), so an active user stays signed in.
  void Function(String token)? onTokenRenewed;

  static String get userAgent {
    String platform;
    try {
      platform = Platform.operatingSystem;
    } catch (_) {
      platform = defaultTargetPlatform.name;
    }
    return 'GoalStream-Mobile/${AppConfig.appVersion} ($platform)';
  }

  /// Headers every call (and the socket) carries.
  static Map<String, String> get clientHeaders => {
        AppConfig.clientHeader: AppConfig.clientTag,
        'User-Agent': userAgent,
      };

  Uri uri(String path, [Map<String, String?>? query]) {
    final clean = <String, String>{};
    query?.forEach((k, v) {
      if (v != null && v.isNotEmpty) clean[k] = v;
    });
    final base = Uri.parse('${AppConfig.apiBaseUrl}/api$path');
    return clean.isEmpty ? base : base.replace(queryParameters: clean);
  }

  Future<dynamic> get(String path, {Map<String, String?>? query}) => _send('GET', uri(path, query));

  Future<dynamic> post(String path, [Object? body]) => _send('POST', uri(path), body ?? const {});

  Future<dynamic> put(String path, [Object? body]) => _send('PUT', uri(path), body ?? const {});

  Future<dynamic> patch(String path, [Object? body]) => _send('PATCH', uri(path), body ?? const {});

  Future<dynamic> delete(String path) => _send('DELETE', uri(path));

  Future<dynamic> _send(String method, Uri url, [Object? body]) async {
    final headers = <String, String>{
      'Accept': 'application/json',
      ...clientHeaders,
    };
    final token = tokenProvider?.call();
    if (token != null && token.isNotEmpty) headers['Authorization'] = 'Bearer $token';

    http.Response res;
    try {
      final request = http.Request(method, url)..headers.addAll(headers);
      if (body != null) {
        request.headers['Content-Type'] = 'application/json';
        request.body = jsonEncode(body);
      }
      final streamed = await _http.send(request).timeout(AppConfig.requestTimeout);
      res = await http.Response.fromStream(streamed);
    } on TimeoutException {
      throw const ApiException('The server took too long to answer.');
    } on SocketException {
      throw const ApiException('Cannot reach the server. Check your connection.');
    } on http.ClientException {
      throw const ApiException('Cannot reach the server. Check your connection.');
    } on HandshakeException {
      throw const ApiException('Secure connection to the server failed.');
    }

    final sentToken = token != null && token.isNotEmpty;
    if (res.statusCode == 401 && sentToken && !url.path.endsWith('/auth/login')) {
      onUnauthorized?.call();
    }

    final renewed = res.headers['x-access-token'];
    if (renewed != null && renewed.isNotEmpty && sentToken && res.statusCode < 400) {
      onTokenRenewed?.call(renewed);
    }

    if (res.statusCode == 204) return null;

    final type = res.headers['content-type'] ?? '';
    dynamic data;
    if (type.contains('json')) {
      try {
        data = jsonDecode(utf8.decode(res.bodyBytes));
      } catch (_) {
        data = null;
      }
    } else if (res.statusCode < 400) {
      // An unknown /api route falls through to the website's index.html.
      throw ApiException('The server does not support this feature yet.', statusCode: res.statusCode);
    }

    if (res.statusCode == 503 && data is Map && data['code'] == 'MAINTENANCE' && data['maintenance'] is Map) {
      onMaintenance?.call(Json.map(data['maintenance']));
    }

    if (res.statusCode >= 400) {
      String? message;
      String? code;
      Map<String, dynamic>? body;
      if (data is Map) {
        body = data.map((k, v) => MapEntry(k.toString(), v));
        message = (data['detail'] ?? data['error'])?.toString();
        code = data['code']?.toString();
      }
      throw ApiException(
        message ?? 'Request failed (${res.statusCode})',
        statusCode: res.statusCode,
        code: code,
        data: body,
      );
    }
    return data;
  }

  void close() => _http.close();
}

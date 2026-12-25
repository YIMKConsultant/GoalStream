import 'dart:async';
import 'dart:ui' show Size;

import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart' show BoxFit;
import 'package:video_player/video_player.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

import '../../core/config/app_config.dart';
import '../../shared/models/stream_link.dart';

/// Playback of one stream URL, with the recovery free live streams need.
///
/// Mirrors the website's hls.js setup: restreams stall and drop briefly, so a
/// network error or a long stall reloads the stream a few times before giving
/// up — but never resumes after the viewer pressed pause themselves.
///
/// The session is shared by the inline player and the fullscreen page, so
/// going fullscreen does not reload the stream.
class PlayerSession extends ChangeNotifier {
  PlayerSession(this.link, {this.onGaveUp});

  final StreamLink link;

  /// Called once when every retry has failed — the stream player uses it to
  /// move on to the next server automatically.
  final VoidCallback? onGaveUp;

  /// Many restream CDNs refuse requests that don't look like a browser
  /// (ExoPlayer/AVPlayer identify themselves otherwise). Headers the API
  /// supplies for a server (Referer, Origin, User-Agent…) override these.
  static const Map<String, String> _defaultHeaders = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36',
    'Accept': '*/*',
  };

  Map<String, String> get _headers => {..._defaultHeaders, ...link.headers};

  /// The player's own reason for the last failure ("Response code: 403"…),
  /// shown small under the friendly message.
  String? get errorDetail => _errorDetail;
  String? _errorDetail;

  VideoPlayerController? _controller;
  String? _error;
  bool _initializing = false;
  bool _userPaused = false;
  bool _disposed = false;
  int _retries = 0;
  Timer? _stallTimer;
  bool _wakelock = false;
  VideoPlayerController? _errorHandledFor;

  static const int _maxRetries = 3;
  static const Duration _stallLimit = Duration(seconds: 15);

  /// How the picture fills the stage. `cover` (default) fills the whole
  /// area with no black bars, cropping the edges if the shapes differ;
  /// `contain` shows the entire frame. Pinch or the fit button toggles it.
  BoxFit get fit => _fit;
  BoxFit _fit = BoxFit.cover;

  void setFit(BoxFit fit) {
    if (fit == _fit) return;
    _fit = fit;
    _notify();
  }

  void toggleFit() => setFit(_fit == BoxFit.cover ? BoxFit.contain : BoxFit.cover);

  /// The video's pixel size (16:9 until the stream reports its own).
  Size get videoSize {
    final v = _controller?.value;
    if (v == null || !v.isInitialized || v.size.width <= 0 || v.size.height <= 0) return const Size(1600, 900);
    return v.size;
  }

  VideoPlayerController? get controller => _controller;
  String? get error => _error;
  bool get initializing => _initializing;
  bool get ready => _controller?.value.isInitialized ?? false;
  bool get isPlaying => _controller?.value.isPlaying ?? false;
  bool get isBuffering => _controller?.value.isBuffering ?? false;
  bool get muted => (_controller?.value.volume ?? 1) == 0;
  double get aspectRatio {
    final v = _controller?.value;
    if (v == null || !v.isInitialized || v.aspectRatio <= 0) return 16 / 9;
    return v.aspectRatio;
  }

  Future<void> start() async {
    if (_disposed) return;
    _error = null;
    _initializing = true;
    _notify();

    await _teardownController();
    // Plain-http streams arrive as the server's relay path (/api/relay/…):
    // release builds allow no cleartext traffic, so they play via the API.
    final uri = Uri.tryParse(link.url.startsWith('/') ? '${AppConfig.apiBaseUrl}${link.url}' : link.url);
    if (uri == null) {
      _fail('This stream link is not a valid address.');
      return;
    }
    if (link.isDrm) {
      _fail('This server is DRM-protected and cannot play in the app. Try another server.');
      return;
    }

    final c = VideoPlayerController.networkUrl(
      uri,
      formatHint: link.isHls ? VideoFormat.hls : null,
      httpHeaders: _headers,
      videoPlayerOptions: VideoPlayerOptions(allowBackgroundPlayback: false, mixWithOthers: false),
    );
    _controller = c;
    c.addListener(_onValue);
    try {
      await c.initialize();
      if (_disposed || _controller != c) return;
      _initializing = false;
      _retries = 0;
      if (!_userPaused) await c.play();
      _notify();
    } catch (e) {
      if (_disposed || _controller != c || _errorHandledFor == c) return;
      _errorHandledFor = c;
      _handleError(e.toString());
    }
  }

  Future<void> retry() async {
    _retries = 0;
    _userPaused = false;
    _gaveUp = true; // a manual retry never auto-switches servers
    _errorDetail = null;
    await start();
  }

  void togglePlay() {
    final c = _controller;
    if (c == null || !c.value.isInitialized) return;
    if (c.value.isPlaying) {
      _userPaused = true;
      c.pause();
    } else {
      _userPaused = false;
      c.play();
    }
    _notify();
  }

  void toggleMute() {
    final c = _controller;
    if (c == null) return;
    c.setVolume(muted ? 1 : 0);
    _notify();
  }

  void _onValue() {
    final c = _controller;
    if (c == null || _disposed) return;
    final v = c.value;

    if (v.hasError) {
      if (_errorHandledFor != c) {
        _errorHandledFor = c;
        _handleError(v.errorDescription ?? 'Playback error');
      }
      return;
    }

    // A stall that lasts too long means the restream dropped — reload it.
    if (v.isInitialized && v.isBuffering && !_userPaused) {
      _stallTimer ??= Timer(_stallLimit, () {
        _stallTimer = null;
        if (!_disposed && (_controller?.value.isBuffering ?? false)) _reload();
      });
    } else {
      _stallTimer?.cancel();
      _stallTimer = null;
    }

    _setWakelock(v.isPlaying);
    _notify();
  }

  void _handleError(String detail) {
    debugPrint('[GoalStream] Player error (${link.url}): $detail');
    _errorDetail = _shorten(detail);
    // Refused / gone / unsupported won't fix themselves — don't wait on retries.
    final permanent = RegExp(r'\b(401|403|404|410)\b').hasMatch(detail) || detail.toLowerCase().contains('unrecognizedinputformat');
    // ExoPlayer reports HTTP 403/404 only as "Source error" to Flutter, so a
    // source error gets a single retry before moving on to the next server.
    final limit = detail.toLowerCase().contains('source error') ? 1 : _maxRetries;
    if (!permanent && _retries < limit) {
      _retries++;
      Future.delayed(Duration(milliseconds: 1500 * _retries), () {
        if (!_disposed) _reload();
      });
      _initializing = true;
      _notify();
      return;
    }
    _fail(_friendly(detail));
  }

  static String _shorten(String s) {
    final line = s.split('\n').first.trim();
    return line.length > 140 ? '${line.substring(0, 140)}…' : line;
  }

  /// A readable reason from ExoPlayer / AVPlayer error text.
  static String _friendly(String detail) {
    final d = detail.toLowerCase();
    if (RegExp(r'\b(401|403)\b').hasMatch(d) || d.contains('forbidden')) {
      return 'This server refused the connection. Try another server.';
    }
    if (RegExp(r'\b(404|410)\b').hasMatch(d) || d.contains('not found')) {
      return 'This stream has ended or moved. Try another server.';
    }
    if (d.contains('decoder') || d.contains('mediacodec') || d.contains('unrecognizedinputformat') || d.contains('format')) {
      return "This server's video format isn't supported on this device. Try another server.";
    }
    if (d.contains('unable to connect') || d.contains('timeout') || d.contains('unknownhost') || d.contains('network')) {
      return "Couldn't reach this server. Check your connection or try another server.";
    }
    return 'This stream is offline right now. Try another server.';
  }

  Future<void> _reload() => start();

  bool _gaveUp = false;

  void _fail(String message) {
    _initializing = false;
    _error = message;
    _setWakelock(false);
    _notify();
    if (!_gaveUp && !_disposed) {
      _gaveUp = true;
      onGaveUp?.call();
    }
  }

  void _setWakelock(bool on) {
    if (on == _wakelock) return;
    _wakelock = on;
    WakelockPlus.toggle(enable: on).catchError((_) {});
  }

  Future<void> _teardownController() async {
    _stallTimer?.cancel();
    _stallTimer = null;
    final old = _controller;
    _controller = null;
    if (old != null) {
      old.removeListener(_onValue);
      await old.dispose();
    }
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _setWakelock(false);
    _teardownController();
    super.dispose();
  }
}

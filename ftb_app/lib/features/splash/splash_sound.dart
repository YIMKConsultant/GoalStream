import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:video_player/video_player.dart';

import '../../core/branding/brand_assets.dart';

/// The background sound under the launch splash ([BrandAssets.splashMusic]).
///
/// Played through video_player (already in the app for streams — ExoPlayer and
/// AVPlayer play audio-only files just as well), mixed with whatever the user
/// is listening to rather than pausing it.
///
/// It plays on the media volume, like any video. It stays quiet only when the
/// user turned it off (Me → Launch sound), the media volume is down, or the
/// file can't be played — the splash never waits for it.
///
/// It is not tied to the splash widget's lifetime: [fadeOut] keeps running
/// after the splash is gone, so the sound eases out under the home screen
/// instead of being cut off mid-note.
class SplashSound {
  SplashSound({required this.enabled});

  final bool enabled;

  VideoPlayerController? _player;
  bool _stopped = false;

  /// Loads the sound so [play] starts instantly, in step with the video.
  Future<void> prepare() async {
    final asset = BrandAssets.splashMusic;
    if (!enabled || asset.isEmpty || _stopped) return;
    final player = VideoPlayerController.asset(
      asset,
      videoPlayerOptions: VideoPlayerOptions(mixWithOthers: true),
    );
    try {
      await player.initialize().timeout(const Duration(seconds: 3));
      await player.setVolume(BrandAssets.splashMusicVolume);
      if (_stopped) {
        await player.dispose();
        return;
      }
      _player = player;
    } catch (e) {
      debugPrint('Splash sound unavailable: $e');
      await player.dispose();
    }
  }

  /// Length of the loaded sound, or null when there is nothing to play.
  Duration? get duration => _player?.value.duration;

  Future<void> play() async {
    final player = _player;
    if (player == null || _stopped) return;
    try {
      await player.play();
    } catch (_) {/* sound is a nicety; never break the launch */}
  }

  /// Eases the sound out over [duration], then releases the player.
  Future<void> fadeOut([Duration duration = const Duration(milliseconds: 700)]) async {
    if (_stopped) return;
    _stopped = true;
    final player = _player;
    _player = null;
    if (player == null) return;
    try {
      if (player.value.isPlaying) {
        const steps = 14;
        final start = player.value.volume;
        for (var i = 1; i <= steps; i++) {
          await Future<void>.delayed(duration ~/ steps);
          // An ease-out curve sounds smoother than a straight line.
          final left = 1 - i / steps;
          await player.setVolume(start * left * left);
        }
        await player.pause();
      }
    } catch (_) {
      // Already released by the platform — nothing left to fade.
    } finally {
      await player.dispose();
    }
  }
}

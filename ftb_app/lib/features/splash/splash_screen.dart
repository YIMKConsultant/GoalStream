import 'dart:async';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:video_player/video_player.dart';

import '../../core/branding/brand_assets.dart';
import '../../core/services/local_store.dart';
import '../../core/theme/app_theme.dart';
import 'splash_sound.dart';

/// The launch splash: plays `assets/branding/goalstream.mp4` once, full
/// screen, then hands over to the app. No buttons on top of the video — a
/// tap anywhere skips straight in.
///
/// The video is portrait 9:16 (1080×1920). Phones are not all 9:16 — most are
/// taller (19.5:9, 20:9) — so filling the screen by cropping would cut the
/// sides of the logo. Instead:
///  * when the screen is within ~10% of 9:16, the video simply fills it;
///  * otherwise the whole video is shown (nothing cropped) and the spare
///    space is filled with a blurred, enlarged copy of the same video that
///    fades into it, so the screen is always edge-to-edge picture — never
///    black bars.
///
/// While the video loads, its first frame (splash_poster.jpg) is shown, so
/// the native launch screen hands over without a black flash.
///
/// A background sound plays with it ([SplashSound]) and eases out when the
/// splash ends, however it ends.
class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key, required this.onFinished});

  /// Called once, when the video ends, is skipped, or cannot play.
  final VoidCallback onFinished;

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> {
  VideoPlayerController? _video;
  late final SplashSound _sound;
  bool _playing = false;
  bool _done = false;
  Timer? _guard;

  @override
  void initState() {
    super.initState();
    _sound = SplashSound(enabled: context.read<LocalStore>().launchSound);
    // Truly full screen while the intro plays.
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    _start();
  }

  Future<void> _start() async {
    // Loads alongside the video, so both start together.
    final soundReady = _sound.prepare();
    final c = VideoPlayerController.asset(
      BrandAssets.splashVideo,
      // Never pause the user's music for the intro.
      videoPlayerOptions: VideoPlayerOptions(mixWithOthers: true),
    );
    _video = c;
    try {
      await c.initialize().timeout(const Duration(seconds: 4));
      if (!mounted || _done) return;
      await c.setVolume(BrandAssets.splashVideoSound ? 1 : 0);
      c.addListener(_onTick);
      await c.play();
      // The sound joins the picture as soon as it is loaded (normally at once).
      unawaited(soundReady.then((_) {
        if (!_done) _sound.play();
      }));
      if (!mounted) return;
      setState(() => _playing = true);
      // Safety net: never stay on the splash longer than the video (+2 s).
      _guard = Timer(c.value.duration + const Duration(seconds: 2), _finish);
    } catch (_) {
      // The device can't play the video (e.g. no decoder for its resolution):
      // show the poster, still with the sound, and carry on — no longer than
      // the sound, capped at 4 s, and never under 1.5 s.
      if (!mounted || _done) return;
      _guard = Timer(const Duration(milliseconds: 1500), _finish);
      await soundReady;
      final length = _sound.duration;
      if (!mounted || _done || length == null) return;
      unawaited(_sound.play());
      _guard?.cancel();
      final hold = length < const Duration(milliseconds: 1500)
          ? const Duration(milliseconds: 1500)
          : (length > const Duration(seconds: 4) ? const Duration(seconds: 4) : length);
      _guard = Timer(hold, _finish);
    }
  }

  void _onTick() {
    final v = _video?.value;
    if (v == null) return;
    if (v.hasError) {
      _finish();
      return;
    }
    final d = v.duration;
    if (v.isCompleted || (d > Duration.zero && v.position >= d - const Duration(milliseconds: 120) && !v.isPlaying)) {
      _finish();
    }
  }

  void _finish() {
    if (_done) return;
    _done = true;
    _guard?.cancel();
    _video?.removeListener(_onTick);
    _video?.pause();
    unawaited(_sound.fadeOut());
    widget.onFinished();
  }

  @override
  void dispose() {
    _guard?.cancel();
    _video?.removeListener(_onTick);
    _video?.dispose();
    unawaited(_sound.fadeOut());
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    SystemChrome.setSystemUIOverlayStyle(AppTheme.systemOverlay);
    super.dispose();
  }

  /// The video (or its poster until it plays), fitted with [fit].
  Widget _frame(BoxFit fit) {
    final c = _video;
    if (_playing && c != null && c.value.isInitialized) {
      final size = c.value.size;
      return FittedBox(
        fit: fit,
        clipBehavior: Clip.hardEdge,
        child: SizedBox(width: size.width, height: size.height, child: VideoPlayer(c)),
      );
    }
    return Image.asset(
      BrandAssets.splashPoster,
      fit: fit,
      width: double.infinity,
      height: double.infinity,
      gaplessPlayback: true,
    );
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    // A tap anywhere skips the intro.
    return Semantics(
      label: 'Loading ${BrandAssets.appName}. Tap to skip.',
      button: true,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: _finish,
        child: ColoredBox(
          color: gs.background,
          child: LayoutBuilder(
            builder: (context, box) {
              final screenAspect = box.maxWidth / box.maxHeight;
              const videoAspect = BrandAssets.splashAspect;
              // Share of the video that would stay visible if it filled the screen.
              final kept = screenAspect < videoAspect ? screenAspect / videoAspect : videoAspect / screenAspect;
              final fill = kept >= 0.9;
              final taller = screenAspect < videoAspect;

              return Stack(
                fit: StackFit.expand,
                children: [
                  if (fill)
                    _frame(BoxFit.cover)
                  else ...[
                    // Ambient fill for the space around the full video.
                    ImageFiltered(
                      imageFilter: ui.ImageFilter.blur(sigmaX: 28, sigmaY: 28, tileMode: TileMode.clamp),
                      child: _frame(BoxFit.cover),
                    ),
                    ColoredBox(color: Colors.black.withValues(alpha: 0.25)),
                    // The whole video, edges faded into the fill.
                    ShaderMask(
                      blendMode: BlendMode.dstIn,
                      shaderCallback: (rect) => LinearGradient(
                        begin: taller ? Alignment.topCenter : Alignment.centerLeft,
                        end: taller ? Alignment.bottomCenter : Alignment.centerRight,
                        colors: const [Colors.transparent, Colors.white, Colors.white, Colors.transparent],
                        stops: const [0.0, 0.06, 0.94, 1.0],
                      ).createShader(_contained(rect.size, videoAspect)),
                      child: _frame(BoxFit.contain),
                    ),
                  ],
                ],
              );
            },
          ),
        ),
      ),
    );
  }

  /// Where a [aspect] picture sits inside [box] with BoxFit.contain.
  static Rect _contained(Size box, double aspect) {
    if (box.width / box.height > aspect) {
      final w = box.height * aspect;
      return Rect.fromLTWH((box.width - w) / 2, 0, w, box.height);
    }
    final h = box.width / aspect;
    return Rect.fromLTWH(0, (box.height - h) / 2, box.width, h);
  }
}

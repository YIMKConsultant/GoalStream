import 'dart:async';

import 'package:flutter/material.dart';
import 'package:video_player/video_player.dart';

import '../../../core/theme/app_theme.dart';
import '../../../shared/widgets/live_dot.dart';
import '../player_session.dart';

/// Tap-to-show overlay controls: play/pause, LIVE + quality tags, mute,
/// progress (recorded video only) and fullscreen. Hides itself after a few
/// seconds of playback.
class PlayerControls extends StatefulWidget {
  const PlayerControls({
    super.key,
    required this.session,
    required this.isLive,
    required this.fullscreen,
    required this.onFullscreen,
  });

  final PlayerSession session;
  final bool isLive;
  final bool fullscreen;
  final VoidCallback onFullscreen;

  @override
  State<PlayerControls> createState() => _PlayerControlsState();
}

class _PlayerControlsState extends State<PlayerControls> {
  bool _visible = true;
  Timer? _hide;
  double _pinch = 1;

  @override
  void initState() {
    super.initState();
    _scheduleHide();
  }

  @override
  void dispose() {
    _hide?.cancel();
    super.dispose();
  }

  void _scheduleHide() {
    _hide?.cancel();
    _hide = Timer(const Duration(seconds: 3), () {
      if (mounted && widget.session.isPlaying) setState(() => _visible = false);
    });
  }

  void _toggleVisible() {
    setState(() => _visible = !_visible);
    if (_visible) _scheduleHide();
  }

  void _act(VoidCallback action) {
    action();
    setState(() => _visible = true);
    _scheduleHide();
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final s = widget.session;
    final showAlways = !s.isPlaying && !s.isBuffering;
    final visible = _visible || showAlways;

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: _toggleVisible,
      onDoubleTap: () => _act(widget.onFullscreen),
      // Fullscreen only (inline it would fight the page scroll):
      // pinch out = fill the screen, pinch in = show the whole frame.
      onScaleStart: widget.fullscreen ? (_) => _pinch = 1 : null,
      onScaleUpdate: widget.fullscreen ? (d) => _pinch = d.scale : null,
      onScaleEnd: widget.fullscreen
          ? (_) {
              if (_pinch > 1.08) widget.session.setFit(BoxFit.cover);
              if (_pinch < 0.92) widget.session.setFit(BoxFit.contain);
            }
          : null,
      child: Stack(
        fit: StackFit.expand,
        children: [
          if (s.isBuffering) Center(child: CircularProgressIndicator(color: gs.accent, strokeWidth: 3)),
          AnimatedOpacity(
            opacity: visible ? 1 : 0,
            duration: AppMotion.normal,
            child: IgnorePointer(
              ignoring: !visible,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [
                      gs.videoScrim.withValues(alpha: 0.6),
                      gs.videoScrim.withValues(alpha: 0),
                      gs.videoScrim.withValues(alpha: 0),
                      gs.videoScrim.withValues(alpha: 0.7),
                    ],
                    stops: const [0, 0.3, 0.6, 1],
                  ),
                ),
                child: Stack(
                  children: [
                    // Top-left: LIVE + quality
                    Positioned(
                      top: AppSpacing.md,
                      left: AppSpacing.md,
                      child: Row(
                        children: [
                          if (widget.isLive)
                            _Tag(
                                color: gs.live,
                                child:
                                    Row(children: [LiveDot(size: 6, color: gs.onVideo), const SizedBox(width: 6), Text('LIVE', style: gs.overline)])),
                          if (widget.isLive) AppSpacing.gapSm,
                          _Tag(
                            color: gs.background.withValues(alpha: 0.7),
                            child: Row(children: [
                              Icon(Icons.graphic_eq_rounded, size: 12, color: gs.accent),
                              const SizedBox(width: 4),
                              Text(s.link.quality, style: gs.overline.copyWith(color: gs.textSecondary)),
                            ]),
                          ),
                        ],
                      ),
                    ),
                    // Centre: play / pause
                    if (!s.isBuffering)
                      Center(
                        child: IconButton(
                          iconSize: 44,
                          style: IconButton.styleFrom(
                            backgroundColor: gs.videoScrim.withValues(alpha: 0.4),
                            fixedSize: const Size(72, 72),
                          ),
                          tooltip: s.isPlaying ? 'Pause' : 'Play',
                          onPressed: () => _act(s.togglePlay),
                          icon: Icon(s.isPlaying ? Icons.pause_rounded : Icons.play_arrow_rounded, color: gs.onVideo),
                        ),
                      ),
                    // Bottom bar
                    Positioned(
                      left: 0,
                      right: 0,
                      bottom: 0,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.xs),
                        child: Row(
                          children: [
                            IconButton(
                              tooltip: s.muted ? 'Unmute' : 'Mute',
                              onPressed: () => _act(s.toggleMute),
                              icon: Icon(s.muted ? Icons.volume_off_rounded : Icons.volume_up_rounded, color: gs.onVideo),
                            ),
                            Expanded(
                              child: widget.isLive || s.controller == null
                                  ? const SizedBox()
                                  : VideoProgressIndicator(
                                      s.controller!,
                                      allowScrubbing: true,
                                      padding: const EdgeInsets.symmetric(vertical: AppSpacing.lg),
                                      colors: VideoProgressColors(
                                        playedColor: gs.accent,
                                        bufferedColor: gs.borderStrong,
                                        backgroundColor: gs.border,
                                      ),
                                    ),
                            ),
                            IconButton(
                              tooltip: s.fit == BoxFit.cover ? 'Show whole picture' : 'Fill screen',
                              onPressed: () => _act(s.toggleFit),
                              icon: Icon(
                                s.fit == BoxFit.cover ? Icons.fit_screen_rounded : Icons.crop_free_rounded,
                                color: gs.onVideo,
                              ),
                            ),
                            IconButton(
                              tooltip: widget.fullscreen ? 'Exit fullscreen' : 'Fullscreen',
                              onPressed: () => _act(widget.onFullscreen),
                              icon: Icon(
                                widget.fullscreen ? Icons.fullscreen_exit_rounded : Icons.fullscreen_rounded,
                                color: gs.onVideo,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Tag extends StatelessWidget {
  const _Tag({required this.color, required this.child});
  final Color color;
  final Widget child;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm, vertical: AppSpacing.xs),
        decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(6)),
        child: child,
      );
}

import 'package:flutter/material.dart';
import 'package:video_player/video_player.dart';

import '../../../core/theme/app_theme.dart';
import '../player_session.dart';
import 'player_controls.dart';

/// The video stage for a [PlayerSession]: black box, the picture letterboxed
/// inside it, the controls on top, and loading / error states. The
/// fullscreen button is available in every state.
class PlayerSurface extends StatelessWidget {
  const PlayerSurface({
    super.key,
    required this.session,
    required this.isLive,
    required this.onFullscreen,
    this.fullscreen = false,
    this.onNextServer,
    this.nextServerLabel,
  });

  final PlayerSession session;
  final bool isLive;
  final VoidCallback onFullscreen;
  final bool fullscreen;

  /// Switch to another server (shown on the error panel when there is one).
  final VoidCallback? onNextServer;
  final String? nextServerLabel;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return ListenableBuilder(
      listenable: session,
      builder: (context, _) {
        final c = session.controller;
        if (session.error == null && c != null && session.ready) {
          return ColoredBox(
            color: gs.videoScrim,
            child: Stack(
              fit: StackFit.expand,
              children: [
                // Fills the stage edge to edge (BoxFit.cover) — no black bars.
                SizedBox.expand(
                  child: FittedBox(
                    fit: session.fit,
                    clipBehavior: Clip.hardEdge,
                    child: SizedBox(
                      width: session.videoSize.width,
                      height: session.videoSize.height,
                      child: VideoPlayer(c),
                    ),
                  ),
                ),
                PlayerControls(session: session, isLive: isLive, fullscreen: fullscreen, onFullscreen: onFullscreen),
              ],
            ),
          );
        }
        return ColoredBox(
          color: gs.videoScrim,
          child: Stack(
            fit: StackFit.expand,
            children: [
              if (session.error != null)
                _ErrorPanel(session: session, onNextServer: onNextServer, nextServerLabel: nextServerLabel)
              else
                Center(child: CircularProgressIndicator(color: gs.accent, strokeWidth: 3)),
              Positioned(
                right: AppSpacing.xs,
                bottom: AppSpacing.xs,
                child: FullscreenButton(fullscreen: fullscreen, onPressed: onFullscreen),
              ),
            ],
          ),
        );
      },
    );
  }
}

/// The "[ ]" button: enter / exit fullscreen (landscape).
class FullscreenButton extends StatelessWidget {
  const FullscreenButton({super.key, required this.fullscreen, required this.onPressed});

  final bool fullscreen;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return IconButton(
      tooltip: fullscreen ? 'Exit fullscreen' : 'Fullscreen',
      onPressed: onPressed,
      iconSize: 28,
      icon: Icon(fullscreen ? Icons.fullscreen_exit_rounded : Icons.fullscreen_rounded, color: gs.onVideo),
    );
  }
}

class _ErrorPanel extends StatelessWidget {
  const _ErrorPanel({required this.session, this.onNextServer, this.nextServerLabel});
  final PlayerSession session;
  final VoidCallback? onNextServer;
  final String? nextServerLabel;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(AppSpacing.lg, AppSpacing.lg, AppSpacing.lg, AppSpacing.xxxl),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.warning_amber_rounded, color: gs.danger, size: 30),
            AppSpacing.gapSm,
            Text(session.error!, textAlign: TextAlign.center, style: gs.bodySmall.copyWith(color: gs.textPrimary)),
            if (session.errorDetail != null) ...[
              AppSpacing.gapXs,
              Text(session.errorDetail!, textAlign: TextAlign.center, maxLines: 2, style: gs.caption),
            ],
            AppSpacing.gapMd,
            Wrap(
              spacing: AppSpacing.sm,
              runSpacing: AppSpacing.sm,
              alignment: WrapAlignment.center,
              children: [
                if (onNextServer != null)
                  FilledButton.icon(
                    onPressed: onNextServer,
                    icon: const Icon(Icons.skip_next_rounded, size: AppSizes.iconMd),
                    label: Text('Try ${nextServerLabel ?? 'next server'}'),
                  ),
                OutlinedButton.icon(
                  onPressed: session.retry,
                  style: OutlinedButton.styleFrom(foregroundColor: gs.onVideo),
                  icon: const Icon(Icons.refresh_rounded, size: AppSizes.iconMd),
                  label: const Text('Retry'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

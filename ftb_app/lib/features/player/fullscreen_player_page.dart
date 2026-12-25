import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/theme/app_theme.dart';
import 'player_session.dart';
import 'widgets/player_surface.dart';

/// Fullscreen playback: the app rotates to landscape and hides the system
/// bars; pressing the fullscreen button again (or Back) returns to the normal
/// portrait layout. The running [PlayerSession] is reused, so the stream keeps
/// playing across the switch — no reload. If the player moves to another
/// server meanwhile, [session] follows it.
class FullscreenPlayerPage extends StatefulWidget {
  const FullscreenPlayerPage({super.key, required this.session, required this.isLive});

  final ValueListenable<PlayerSession?> session;
  final bool isLive;

  static Future<void> open(BuildContext context, ValueListenable<PlayerSession?> session, {required bool isLive}) {
    return Navigator.of(context).push(PageRouteBuilder<void>(
      transitionDuration: AppMotion.normal,
      reverseTransitionDuration: AppMotion.fast,
      pageBuilder: (_, __, ___) => FullscreenPlayerPage(session: session, isLive: isLive),
      transitionsBuilder: (_, anim, __, child) => FadeTransition(opacity: anim, child: child),
    ));
  }

  @override
  State<FullscreenPlayerPage> createState() => _FullscreenPlayerPageState();
}

class _FullscreenPlayerPageState extends State<FullscreenPlayerPage> {
  @override
  void initState() {
    super.initState();
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    SystemChrome.setPreferredOrientations([
      DeviceOrientation.landscapeLeft,
      DeviceOrientation.landscapeRight,
    ]);
  }

  @override
  void dispose() {
    // Back to the normal app: portrait, system bars visible.
    SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    return Scaffold(
      backgroundColor: gs.videoScrim,
      body: ValueListenableBuilder<PlayerSession?>(
        valueListenable: widget.session,
        builder: (context, session, _) {
          if (session == null) {
            return Center(child: CircularProgressIndicator(color: gs.accent));
          }
          return PlayerSurface(
            key: ValueKey(session),
            session: session,
            isLive: widget.isLive,
            fullscreen: true,
            onFullscreen: () => Navigator.of(context).maybePop(),
          );
        },
      ),
    );
  }
}

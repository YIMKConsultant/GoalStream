import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/network/goalstream_api.dart';
import '../../../core/routing/app_nav.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/date_format.dart';
import '../../../shared/models/models.dart';
import '../../../shared/widgets/skeleton.dart';
import '../../player/stream_player.dart';
import '../../watch/watch_controller.dart';

/// The player behind the daily watch limit — same rules as the website.
///
/// Nothing is fetched until the viewer presses play: that request takes one
/// of today's slots on the server (reopening a match already opened today is
/// free, and a match with no stream yet costs nothing). When the limit is
/// used up, the server refuses and this explains why and when it resets.
class WatchSection extends StatefulWidget {
  const WatchSection({super.key, required this.match, this.showHeading = true, this.edgeToEdge = false});

  final Fixture match;
  final bool showHeading;

  /// Player spans the full screen width; heading and messages keep the
  /// normal screen padding.
  final bool edgeToEdge;

  @override
  State<WatchSection> createState() => _WatchSectionState();
}

enum _Phase { idle, loading, playing, empty, refused, error }

class _WatchSectionState extends State<WatchSection> {
  static const _pingEvery = Duration(seconds: 60);

  _Phase _phase = _Phase.idle;
  List<StreamLink> _streams = const [];
  ApiException? _refusal;
  bool _autoTried = false;
  Timer? _ping;
  int? _sessionId;

  @override
  void didUpdateWidget(WatchSection old) {
    super.didUpdateWidget(old);
    if (old.match.id != widget.match.id) {
      _stopPing();
      _phase = _Phase.idle;
      _streams = const [];
      _refusal = null;
      _autoTried = false;
    }
  }

  @override
  void dispose() {
    _stopPing();
    super.dispose();
  }

  Future<void> _start() async {
    final api = context.read<GoalStreamApi>();
    final watch = context.read<WatchController>();
    setState(() => _phase = _Phase.loading);
    try {
      final s = await api.streams(widget.match.id);
      if (!mounted) return;
      setState(() {
        _streams = s;
        _phase = s.isEmpty ? _Phase.empty : _Phase.playing;
      });
      if (s.isNotEmpty) _startPing();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _refusal = e;
        _phase = (e.isDailyLimit || e.isWatchBlocked) ? _Phase.refused : _Phase.error;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _refusal = const ApiException('Could not load the stream.');
        _phase = _Phase.error;
      });
    }
    unawaited(watch.refresh());
  }

  // Viewing-time heartbeat for the admin statistics.
  void _startPing() {
    _stopPing();
    final api = context.read<GoalStreamApi>();
    final id = widget.match.id;
    _ping = Timer.periodic(_pingEvery, (_) async {
      try {
        _sessionId = await api.ping(id, _pingEvery.inSeconds, sessionId: _sessionId);
      } catch (_) {
        // Statistics only.
      }
    });
  }

  void _stopPing() {
    _ping?.cancel();
    _ping = null;
    _sessionId = null;
  }

  EdgeInsets get _pad => widget.edgeToEdge ? AppSpacing.screenPadding : EdgeInsets.zero;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final m = widget.match;
    final watch = context.watch<WatchController>();
    final quota = watch.quota;
    final already = watch.watchedToday(m.id);

    // Already opened today → free, so open it straight away.
    if (!_autoTried && _phase == _Phase.idle && already && !(quota?.blocked ?? false)) {
      _autoTried = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _phase == _Phase.idle) _start();
      });
    }

    final Widget body;
    if (m.isUpcoming && _phase == _Phase.idle) {
      body = _Stage(
        edgeToEdge: widget.edgeToEdge,
        children: [
          Icon(Icons.schedule_rounded, size: 34, color: gs.textFaint),
          AppSpacing.gapSm,
          Text('Kicks off ${DateFmt.timeUntil(m.startTime) ?? 'later'}', style: gs.subtitle),
          AppSpacing.gapXs,
          Text('Streams are listed around kickoff — come back then.', textAlign: TextAlign.center, style: gs.bodySmall.copyWith(color: gs.textMuted)),
        ],
      );
    } else {
      switch (_phase) {
        case _Phase.loading:
          body = AspectRatio(
            aspectRatio: 16 / 9,
            child: Skeleton(radius: widget.edgeToEdge ? BorderRadius.zero : AppRadii.mdAll),
          );
        case _Phase.playing:
          body = StreamPlayer(streams: _streams, isLive: m.isLive, edgeToEdge: widget.edgeToEdge);
        case _Phase.refused:
          body = _LimitPanel(error: _refusal!, edgeToEdge: widget.edgeToEdge);
        case _Phase.empty:
        case _Phase.error:
          body = _Stage(
            edgeToEdge: widget.edgeToEdge,
            children: [
              Icon(Icons.tv_off_rounded, size: 34, color: gs.textFaint),
              AppSpacing.gapSm,
              Text(_phase == _Phase.empty ? 'No stream yet' : 'Could not load the stream', style: gs.subtitle),
              AppSpacing.gapXs,
              Text(
                _phase == _Phase.empty
                    ? 'No stream link is listed for this match yet. Links appear at kickoff. This did not use one of your daily matches.'
                    : (_refusal?.message ?? ''),
                textAlign: TextAlign.center,
                style: gs.bodySmall.copyWith(color: gs.textMuted),
              ),
              TextButton.icon(
                onPressed: _start,
                icon: const Icon(Icons.refresh_rounded, size: AppSizes.iconSm),
                label: const Text('Check again'),
              ),
            ],
          );
        case _Phase.idle:
          body = _Stage(
            edgeToEdge: widget.edgeToEdge,
            onTap: _start,
            children: [
              Container(
                width: 68,
                height: 68,
                decoration: BoxDecoration(shape: BoxShape.circle, color: gs.accent),
                child: Icon(Icons.play_arrow_rounded, size: 42, color: gs.onAccent),
              ),
              AppSpacing.gapMd,
              Text(m.isLive ? 'Watch live' : 'Watch', style: gs.subtitle),
              if (quota != null) ...[
                AppSpacing.gapXs,
                Text(
                  already ? 'Opened today — watching again is free' : '${quota.summary}${quota.limit > 0 ? ' · this match will use 1' : ''}',
                  textAlign: TextAlign.center,
                  style: gs.caption,
                ),
              ],
            ],
          );
      }
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (widget.showHeading) ...[
          Padding(padding: _pad, child: Text('Watch', style: gs.title)),
          AppSpacing.gapMd,
        ],
        body,
      ],
    );
  }
}

/// A 16:9 panel for the non-playing states.
class _Stage extends StatelessWidget {
  const _Stage({required this.children, required this.edgeToEdge, this.onTap, this.warn = false});

  final List<Widget> children;
  final bool edgeToEdge;
  final VoidCallback? onTap;
  final bool warn;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final radius = edgeToEdge ? BorderRadius.zero : AppRadii.mdAll;
    return AspectRatio(
      aspectRatio: 16 / 9,
      child: Material(
        color: gs.surface,
        shape: RoundedRectangleBorder(
          borderRadius: radius,
          side: BorderSide(color: warn ? gs.warning.withValues(alpha: 0.4) : gs.border),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.lg),
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 360),
                child: Column(mainAxisSize: MainAxisSize.min, children: children),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// "Daily limit reached" / "Sign in to watch", with when it resets.
class _LimitPanel extends StatelessWidget {
  const _LimitPanel({required this.error, required this.edgeToEdge});

  final ApiException error;
  final bool edgeToEdge;

  @override
  Widget build(BuildContext context) {
    final gs = context.gs;
    final data = error.data ?? const {};
    final guest = data['role'] == 'guest';
    final blocked = error.isWatchBlocked;
    final resets = DateTime.tryParse('${data['resets_at'] ?? ''}')?.toLocal();
    final message = error.message.replaceFirst(RegExp(r'^Daily limit reached\s*[—-]\s*'), '');

    return _Stage(
      edgeToEdge: edgeToEdge,
      warn: true,
      children: [
        Icon(blocked ? Icons.block_rounded : Icons.lock_outline_rounded, size: 34, color: gs.warning),
        AppSpacing.gapSm,
        Text(
          blocked ? (guest ? 'Sign in to watch' : 'Watching not available') : 'Daily limit reached',
          style: gs.title,
          textAlign: TextAlign.center,
        ),
        AppSpacing.gapXs,
        Text(
          message.isEmpty ? message : message[0].toUpperCase() + message.substring(1),
          textAlign: TextAlign.center,
          style: gs.bodySmall.copyWith(color: gs.textSecondary),
        ),
        if (!blocked && resets != null) ...[
          AppSpacing.gapXs,
          Text('Resets ${_untilReset(resets)}', style: gs.caption),
        ],
        if (guest) ...[
          AppSpacing.gapMd,
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              FilledButton(onPressed: () => AppNav.openSignup(context), child: const Text('Create free account')),
              AppSpacing.gapSm,
              OutlinedButton(onPressed: () => AppNav.openLogin(context), child: const Text('Sign in')),
            ],
          ),
        ],
      ],
    );
  }

  static String _untilReset(DateTime at) {
    final mins = at.difference(DateTime.now()).inMinutes;
    if (mins <= 0) return 'now';
    if (mins < 60) return 'in $mins min';
    return 'in ${mins ~/ 60}h ${mins % 60}m';
  }
}

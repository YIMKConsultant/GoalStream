import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/theme/app_theme.dart';
import '../../shared/models/stream_link.dart';
import 'fullscreen_player_page.dart';
import 'player_session.dart';
import 'widgets/player_surface.dart';
import 'widgets/server_selector.dart';

/// The complete watch block for one match: 16:9 stage and server picker.
///
/// One [PlayerSession] per selected server. When a server fails for good,
/// the next untried one starts automatically, so the viewer lands on a
/// working stream without having to hunt for it.
class StreamPlayer extends StatefulWidget {
  const StreamPlayer({super.key, required this.streams, required this.isLive, this.edgeToEdge = false});

  final List<StreamLink> streams;
  final bool isLive;

  /// Full screen width with square corners (match page); otherwise a rounded
  /// card-width stage (inline "Watch here").
  final bool edgeToEdge;

  @override
  State<StreamPlayer> createState() => _StreamPlayerState();
}

class _StreamPlayerState extends State<StreamPlayer> {
  late List<StreamLink> _streams = _order(widget.streams);
  int _selected = 0;
  PlayerSession? _session;
  final Set<int> _tried = {};

  /// The session currently playing, for the fullscreen page to follow.
  final ValueNotifier<PlayerSession?> _current = ValueNotifier<PlayerSession?>(null);

  /// DRM servers can't play in the app, so they go last.
  static List<StreamLink> _order(List<StreamLink> s) => [
        ...s.where((l) => !l.isDrm),
        ...s.where((l) => l.isDrm),
      ];

  @override
  void initState() {
    super.initState();
    _open();
  }

  @override
  void didUpdateWidget(StreamPlayer old) {
    super.didUpdateWidget(old);
    // The feed re-sends the stream list on every update; only a change to
    // the URL we are playing warrants a reload.
    final current = _session?.link.url;
    _streams = _order(widget.streams);
    if (_streams.isEmpty) {
      _open();
      return;
    }
    final keep = _streams.indexWhere((s) => s.url == current);
    if (keep >= 0) {
      _selected = keep;
    } else {
      _selected = 0;
      _tried.clear();
      _open();
    }
  }

  void _open() {
    final old = _session;
    _session = null;
    _current.value = null;
    old?.dispose();
    if (_streams.isEmpty) return;
    _tried.add(_selected);
    final index = _selected;
    _session = PlayerSession(_streams[index], onGaveUp: () => _autoAdvance(index))..start();
    _current.value = _session;
  }

  /// Move on to the next server nobody has tried yet.
  void _autoAdvance(int failedIndex) {
    // Deferred: this runs inside the failing session's own listener.
    scheduleMicrotask(() {
      if (!mounted || failedIndex != _selected) return;
      int? next;
      for (var i = 1; i <= _streams.length; i++) {
        final candidate = (failedIndex + i) % _streams.length;
        if (!_tried.contains(candidate) && !_streams[candidate].isDrm) {
          next = candidate;
          break;
        }
      }
      if (next == null) return; // every server failed — leave the error showing
      final target = next;
      ScaffoldMessenger.maybeOf(context)
        ?..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(
          content: Text('${_name(failedIndex)} is unavailable — trying ${_name(target)}…'),
          duration: const Duration(seconds: 2),
        ));
      setState(() {
        _selected = target;
        _open();
      });
    });
  }

  String _name(int i) => _streams[i].name.isEmpty ? 'Server ${i + 1}' : _streams[i].name;

  int? get _nextServer {
    for (var i = 1; i < _streams.length; i++) {
      final c = (_selected + i) % _streams.length;
      if (!_streams[c].isDrm) return c;
    }
    return null;
  }

  void _select(int i) {
    if (i == _selected) return;
    setState(() {
      _selected = i;
      _open();
    });
  }

  @override
  void dispose() {
    _current.value = null;
    _session?.dispose();
    _current.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final session = _session;
    if (session == null) return const SizedBox.shrink();
    final stream = _streams[_selected];
    final next = _nextServer;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ClipRRect(
          borderRadius: widget.edgeToEdge ? BorderRadius.zero : AppRadii.mdAll,
          child: AspectRatio(
            aspectRatio: 16 / 9,
            child: PlayerSurface(
              key: ValueKey(stream.url),
              session: session,
              isLive: widget.isLive,
              onFullscreen: () => FullscreenPlayerPage.open(context, _current, isLive: widget.isLive),
              nextServerLabel: next == null ? null : _name(next),
              onNextServer: next == null ? null : () => _select(next),
            ),
          ),
        ),
        AppSpacing.gapMd,
        if (_streams.length > 1) ...[
          Padding(
            padding: widget.edgeToEdge ? AppSpacing.screenPadding : EdgeInsets.zero,
            child: ServerSelector(streams: _streams, selected: _selected, onSelected: _select),
          ),
          AppSpacing.gapSm,
        ],
      ],
    );
  }
}

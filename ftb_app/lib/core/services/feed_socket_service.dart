import 'package:flutter/foundation.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;

import '../../shared/models/json_utils.dart';
import '../../shared/models/models.dart';
import '../config/app_config.dart';
import '../network/api_client.dart';

enum SocketState { connecting, connected, disconnected }

/// The live feed connection — the same Socket.IO channel the website uses.
///
/// The server pushes the whole feed (`feed:update`) once, then only what
/// changed (`feed:patch`, asked for with `feed=2`), so the app never polls
/// and a live match costs a few KB per update instead of ~600 KB. The same socket carries presence: the page the user
/// is on (`presence:page`), which is how the admin console counts who is
/// online and watching. The connection is tagged `client=mobile` so the
/// admin can tell phone users from web visitors.
class FeedSocketService {
  FeedSocketService({required this.onSnapshot, required this.onState, this.onMaintenance});

  final void Function(FeedSnapshot snapshot) onSnapshot;

  /// The server's maintenance state: sent on every connect, and the moment an admin switches it.
  final void Function(Map<String, dynamic> maintenance)? onMaintenance;
  final void Function(SocketState state) onState;

  io.Socket? _socket;
  String _page = '/';
  FeedSnapshot? _last;

  bool get isConnected => _socket?.connected ?? false;

  void connect() {
    if (_socket != null) {
      if (!_socket!.connected) _socket!.connect();
      return;
    }
    onState(SocketState.connecting);

    final socket = io.io(
      AppConfig.socketUrl,
      io.OptionBuilder()
          .setTransports(['websocket'])
          .setQuery({'client': AppConfig.clientTag, 'v': AppConfig.appVersion, 'feed': '2'})
          .setExtraHeaders(ApiClient.clientHeaders)
          .enableForceNew()
          .enableReconnection()
          .setReconnectionDelay(1000)
          .setReconnectionDelayMax(8000)
          .disableAutoConnect()
          .build(),
    );

    socket.onConnect((_) {
      onState(SocketState.connected);
      // A new socket starts out at "/" on the server — re-report the page.
      socket.emit('presence:page', _page);
    });
    socket.onDisconnect((_) => onState(SocketState.disconnected));
    socket.onConnectError((_) => onState(SocketState.disconnected));
    socket.on('maintenance', (data) => onMaintenance?.call(Json.map(data)));
    socket.on('feed:update', (data) {
      try {
        final snapshot = FeedSnapshot.fromJson(Json.map(data));
        _last = snapshot;
        onSnapshot(snapshot);
      } catch (e) {
        debugPrint('[GoalStream] Could not parse feed snapshot: $e');
      }
    });
    socket.on('feed:patch', (data) {
      FeedSnapshot? next;
      try {
        next = _last?.applyPatch(Json.map(data));
      } catch (e) {
        debugPrint('[GoalStream] Could not apply feed patch: $e');
      }
      // Missed an update (or none yet): ask for the whole feed instead.
      if (next == null) {
        socket.emit('feed:refresh');
        return;
      }
      _last = next;
      onSnapshot(next);
    });

    _socket = socket;
    socket.connect();
  }

  /// Report which screen is open (web-style path, e.g. `/match/123`).
  void reportPage(String page) {
    _page = page;
    final s = _socket;
    if (s != null && s.connected) s.emit('presence:page', page);
  }

  /// Ask the server for a fresh snapshot; it answers with `feed:update`.
  bool requestRefresh() {
    final s = _socket;
    if (s == null || !s.connected) return false;
    s.emit('feed:refresh');
    return true;
  }

  /// Drop the connection (app in background). [connect] resumes it.
  void pause() {
    _socket?.disconnect();
  }

  void dispose() {
    _socket?.dispose();
    _socket = null;
  }
}

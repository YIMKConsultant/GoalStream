import 'package:flutter/widgets.dart';

import '../routing/app_routes.dart';

/// Keeps the server informed of which screen is open — the mobile twin of the
/// website's `presence:page` report — so the admin console's "Online" and
/// "Watching" figures include app users.
///
/// Pushed routes are tracked through [NavigatorObserver]; the tabs inside the
/// main shell report themselves through [setTab].
class PresenceTracker extends NavigatorObserver {
  PresenceTracker(this._report);

  final void Function(String page) _report;
  String _tabPath = '/';
  final List<Route<dynamic>> _stack = [];

  void setTab(String path) {
    _tabPath = path;
    if (_stack.length <= 1) _report(path);
  }

  void _publish() {
    if (_stack.isEmpty) return;
    final top = _stack.last;
    final name = top.settings.name;
    if (name == null || name == AppRoutes.shell) {
      // Dialogs and sheets have no name; keep reporting the page under them.
      final named = _stack.lastWhere((r) => r.settings.name != null, orElse: () => top);
      final n = named.settings.name;
      _report(n == null || n == AppRoutes.shell ? _tabPath : AppRoutes.webPath(n, named.settings.arguments));
      return;
    }
    _report(AppRoutes.webPath(name, top.settings.arguments));
  }

  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) {
    _stack.add(route);
    _publish();
  }

  @override
  void didPop(Route<dynamic> route, Route<dynamic>? previousRoute) {
    _stack.remove(route);
    _publish();
  }

  @override
  void didRemove(Route<dynamic> route, Route<dynamic>? previousRoute) {
    _stack.remove(route);
    _publish();
  }

  @override
  void didReplace({Route<dynamic>? newRoute, Route<dynamic>? oldRoute}) {
    final i = oldRoute == null ? -1 : _stack.indexOf(oldRoute);
    if (i >= 0 && newRoute != null) {
      _stack[i] = newRoute;
    } else if (newRoute != null) {
      _stack.add(newRoute);
    }
    _publish();
  }
}

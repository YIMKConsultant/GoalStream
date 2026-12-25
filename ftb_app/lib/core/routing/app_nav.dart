import 'package:flutter/widgets.dart';

import '../../shared/models/models.dart';
import 'app_routes.dart';

/// Typed navigation helpers, so widgets never spell out route strings.
abstract final class AppNav {
  static Future<void> openMatch(BuildContext context, String id) => Navigator.of(context).pushNamed(AppRoutes.match, arguments: id);

  static Future<void> openLeague(BuildContext context, String id) => Navigator.of(context).pushNamed(AppRoutes.league, arguments: id);

  static Future<void> openTeam(BuildContext context, String id) => Navigator.of(context).pushNamed(AppRoutes.team, arguments: id);

  static Future<void> openTeams(BuildContext context) => Navigator.of(context).pushNamed(AppRoutes.teams);

  static Future<void> openFavorites(BuildContext context) => Navigator.of(context).pushNamed(AppRoutes.favorites);

  static Future<void> openScores(BuildContext context) => Navigator.of(context).pushNamed(AppRoutes.scores);

  static Future<void> openNews(BuildContext context) => Navigator.of(context).pushNamed(AppRoutes.news);

  /// The last seven days of match highlights.
  static Future<void> openHighlights(BuildContext context) => Navigator.of(context).pushNamed(AppRoutes.highlights);

  /// One story on the app's own story page; [all] supplies the "More news" list.
  static Future<void> openNewsStory(BuildContext context, NewsItem item, List<NewsItem> all) =>
      Navigator.of(context).pushNamed(AppRoutes.newsStory, arguments: NewsStoryArgs(item, all));

  static Future<void> openSearch(BuildContext context, [String? query]) => Navigator.of(context).pushNamed(AppRoutes.search, arguments: query);

  static Future<void> openLogin(BuildContext context) => Navigator.of(context).pushNamed(AppRoutes.login);

  static Future<void> openSignup(BuildContext context) => Navigator.of(context).pushNamed(AppRoutes.signup);

  /// Resolves to the account's email when the password was reset.
  static Future<String?> openForgotPassword(BuildContext context) async {
    final result = await Navigator.of(context).pushNamed(AppRoutes.forgotPassword);
    return result is String ? result : null;
  }

  static Future<void> openChangePassword(BuildContext context) => Navigator.of(context).pushNamed(AppRoutes.changePassword);

  static Future<void> openEditProfile(BuildContext context) => Navigator.of(context).pushNamed(AppRoutes.editProfile);

  static Future<void> openChangeEmail(BuildContext context) => Navigator.of(context).pushNamed(AppRoutes.changeEmail);

  static Future<void> openDevices(BuildContext context) => Navigator.of(context).pushNamed(AppRoutes.devices);

  static Future<void> openDeleteAccount(BuildContext context) => Navigator.of(context).pushNamed(AppRoutes.deleteAccount);

  static Future<void> openSupport(BuildContext context) => Navigator.of(context).pushNamed(AppRoutes.support);

  static Future<void> openTicket(BuildContext context, int id) => Navigator.of(context).pushNamed(AppRoutes.ticket, arguments: '$id');

  /// Switch from login to signup (or back) without stacking both.
  static Future<void> replaceWith(BuildContext context, String route) => Navigator.of(context).pushReplacementNamed(route);
}

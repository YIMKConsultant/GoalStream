/// Route names. Each pushed screen has one; arguments are passed as the
/// `arguments` of the [RouteSettings] (an id string, or null).
///
/// [webPath] maps a route to the path the same page has on the website. The
/// app reports it over the feed socket, so the admin's live "Watching" count
/// (anyone on `/match/…`) and page breakdown treat app and web users alike.
abstract final class AppRoutes {
  static const String shell = '/';
  static const String match = '/match';
  static const String league = '/league';
  static const String team = '/team';
  static const String teams = '/teams';
  static const String favorites = '/favorites';
  static const String search = '/search';
  static const String scores = '/scores';
  static const String news = '/news';
  static const String newsStory = '/news/story';
  static const String highlights = '/highlights';
  static const String login = '/login';
  static const String signup = '/signup';
  static const String forgotPassword = '/forgot-password';
  static const String changePassword = '/account/password';
  static const String editProfile = '/account/profile';
  static const String changeEmail = '/account/email';
  static const String devices = '/account/devices';
  static const String deleteAccount = '/account/delete';
  static const String support = '/support';
  static const String ticket = '/support/ticket';
  static const String player = '/match/player';

  /// Tab paths, in bottom-bar order.
  static const List<String> tabPaths = ['/', '/live', '/upcoming', '/leagues', '/me'];

  static String webPath(String? name, Object? args) {
    final id = args is String ? Uri.encodeComponent(args) : '';
    switch (name) {
      case match:
      case player:
        return '/match/$id';
      case league:
        return '/league/$id';
      case team:
        return id.isEmpty ? '/teams' : '/teams?team=$id';
      case teams:
      case favorites:
      case search:
      case scores:
      case news:
      case newsStory:
      case highlights:
      case login:
      case signup:
      case forgotPassword:
        return name!;
      case changePassword:
      case editProfile:
      case changeEmail:
      case devices:
      case deleteAccount:
      case support:
      case ticket:
        return '/profile';
      default:
        return '/';
    }
  }
}

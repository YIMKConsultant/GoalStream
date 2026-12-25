import 'package:flutter/material.dart';

import '../../features/auth/forgot_password_screen.dart';
import '../../features/auth/login_screen.dart';
import '../../features/auth/signup_screen.dart';
import '../../features/favorites/favorites_screen.dart';
import '../../features/leagues/league_detail_screen.dart';
import '../../features/match/match_detail_screen.dart';
import '../../features/highlights/highlights_screen.dart';
import '../../features/news/news_screen.dart';
import '../../features/news/news_story_screen.dart';
import '../../features/profile/change_email_screen.dart';
import '../../features/profile/change_password_screen.dart';
import '../../features/profile/delete_account_screen.dart';
import '../../features/profile/devices_screen.dart';
import '../../features/profile/edit_profile_screen.dart';
import '../../features/scores/scores_screen.dart';
import '../../features/search/search_screen.dart';
import '../../features/support/support_screen.dart';
import '../../features/support/ticket_screen.dart';
import '../../features/shell/main_shell.dart';
import '../../features/teams/team_detail_screen.dart';
import '../../features/teams/teams_screen.dart';
import '../../shared/models/models.dart';
import 'app_routes.dart';

/// Builds every pushed page. Platform page transitions (Cupertino swipe-back
/// on iOS, the Material transition on Android) come from the theme.
abstract final class AppRouter {
  static Route<dynamic> onGenerateRoute(RouteSettings settings) {
    final arg = settings.arguments;
    final id = arg is String ? arg : '';

    final Widget page = switch (settings.name) {
      AppRoutes.match => MatchDetailScreen(matchId: id),
      AppRoutes.league => LeagueDetailScreen(leagueId: id),
      AppRoutes.team => TeamDetailScreen(teamId: id),
      AppRoutes.teams => const TeamsScreen(),
      AppRoutes.favorites => const FavoritesScreen(),
      AppRoutes.scores => const ScoresScreen(),
      AppRoutes.news => const NewsScreen(),
      AppRoutes.highlights => const HighlightsScreen(),
      AppRoutes.newsStory when arg is NewsStoryArgs => NewsStoryScreen(item: arg.item, all: arg.all),
      AppRoutes.newsStory => const NewsScreen(),
      AppRoutes.search => SearchScreen(initialQuery: arg is String ? arg : null),
      AppRoutes.login => const LoginScreen(),
      AppRoutes.signup => const SignupScreen(),
      AppRoutes.forgotPassword => const ForgotPasswordScreen(),
      AppRoutes.changePassword => const ChangePasswordScreen(),
      AppRoutes.deleteAccount => const DeleteAccountScreen(),
      AppRoutes.editProfile => const EditProfileScreen(),
      AppRoutes.changeEmail => const ChangeEmailScreen(),
      AppRoutes.devices => const DevicesScreen(),
      AppRoutes.support => const SupportScreen(),
      AppRoutes.ticket => TicketScreen(ticketId: int.tryParse(id) ?? 0),
      _ => const MainShell(),
    };

    return MaterialPageRoute<Object?>(
      settings: settings,
      builder: (_) => page,
      fullscreenDialog: settings.name == AppRoutes.login || settings.name == AppRoutes.signup,
    );
  }
}

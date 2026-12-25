import 'json_utils.dart';

/// A competition, derived by the backend from the fixtures in the feed.
class League {
  const League({
    required this.id,
    required this.name,
    required this.code,
    required this.country,
    required this.flag,
    required this.logo,
    required this.season,
    required this.totalMatches,
    required this.liveMatches,
    required this.upcomingMatches,
  });

  final String id;
  final String name;
  final String code;
  final String country;
  final String flag;
  final String logo;
  final String season;
  final int totalMatches;
  final int liveMatches;
  final int upcomingMatches;

  factory League.fromJson(Map<String, dynamic> j) => League(
        id: Json.str(j['id']),
        name: Json.str(j['name'], 'Unknown competition'),
        code: Json.str(j['code']),
        country: Json.str(j['country']),
        flag: Json.str(j['flag']),
        logo: Json.str(j['logo']),
        season: Json.str(j['season']),
        totalMatches: Json.integer(j['totalMatches']),
        liveMatches: Json.integer(j['liveMatches']),
        upcomingMatches: Json.integer(j['upcomingMatches']),
      );
}

/// The compact league block embedded in every [Match].
class MatchLeague {
  const MatchLeague({
    required this.id,
    required this.name,
    required this.code,
    required this.logo,
    required this.country,
  });

  final String id;
  final String name;
  final String code;
  final String logo;
  final String country;

  factory MatchLeague.fromJson(Map<String, dynamic> j) => MatchLeague(
        id: Json.str(j['id']),
        name: Json.str(j['name'], 'Unknown competition'),
        code: Json.str(j['code']),
        logo: Json.str(j['logo']),
        country: Json.str(j['country']),
      );
}

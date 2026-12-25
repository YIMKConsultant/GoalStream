import 'json_utils.dart';

/// Anything a crest can be drawn for: a [Team] or a [MatchTeam].
abstract interface class Crested {
  String get name;
  String get shortName;
  String get logo;
}

/// A club as seen in the fixtures feed (the feed carries nothing more).
class Team implements Crested {
  const Team({
    required this.id,
    required this.name,
    required this.shortName,
    required this.logo,
    required this.leagueId,
    required this.leagueName,
    required this.country,
    required this.matchCount,
  });

  final String id;
  @override
  final String name;
  @override
  final String shortName;
  @override
  final String logo;
  final String leagueId;
  final String leagueName;
  final String country;
  final int matchCount;

  factory Team.fromJson(Map<String, dynamic> j) {
    final name = Json.str(j['name'], 'Unknown');
    return Team(
      id: Json.str(j['id']),
      name: name,
      shortName: Json.str(j['shortName'], _initials(name)),
      logo: Json.str(j['logo']),
      leagueId: Json.str(j['leagueId']),
      leagueName: Json.str(j['leagueName']),
      country: Json.str(j['country']),
      matchCount: Json.integer(j['matchCount']),
    );
  }
}

/// A side in one fixture.
class MatchTeam implements Crested {
  const MatchTeam({
    required this.id,
    required this.name,
    required this.shortName,
    required this.logo,
  });

  final String id;
  @override
  final String name;
  @override
  final String shortName;
  @override
  final String logo;

  factory MatchTeam.fromJson(Map<String, dynamic> j) {
    final name = Json.str(j['name'], 'TBD');
    return MatchTeam(
      id: Json.str(j['id']),
      name: name,
      shortName: Json.str(j['shortName'], _initials(name)),
      logo: Json.str(j['logo']),
    );
  }
}

String _initials(String name) {
  final words = name.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
  if (words.isEmpty) return '?';
  if (words.length == 1) return words.first.substring(0, words.first.length.clamp(1, 3)).toUpperCase();
  return words.take(3).map((w) => w[0]).join().toUpperCase();
}

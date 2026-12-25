import 'api_status.dart';
import 'json_utils.dart';
import 'league.dart';
import 'match.dart';
import 'team.dart';

/// What the server pushes over Socket.IO (`feed:update`): the whole feed.
/// [version] numbers it, so later `feed:patch` messages can be applied to it.
class FeedSnapshot {
  const FeedSnapshot({
    required this.matches,
    required this.leagues,
    required this.teams,
    required this.status,
    this.version,
  });

  final List<Fixture> matches;
  final List<League> leagues;
  final List<Team> teams;
  final ApiStatus? status;
  final String? version;

  factory FeedSnapshot.fromJson(Map<String, dynamic> j) {
    final status = Json.mapOrNull(j['status']);
    final version = Json.str(j['version']);
    return FeedSnapshot(
      matches: Json.list(j['matches'], Fixture.fromJson),
      leagues: Json.list(j['leagues'], League.fromJson),
      teams: Json.list(j['teams'], Team.fromJson),
      status: status == null ? null : ApiStatus.fromJson(status),
      version: version.isEmpty ? null : version,
    );
  }

  /// This snapshot with a `feed:patch` applied (see ftb_be/server/feedPatch.ts),
  /// or null when the patch was made against another version — then the
  /// caller asks for a full snapshot instead.
  FeedSnapshot? applyPatch(Map<String, dynamic> p) {
    if (version == null || Json.str(p['base']) != version) return null;
    final byId = {for (final m in matches) m.id: m};
    for (final m in Json.list(p['upsert'], Fixture.fromJson)) {
      byId[m.id] = m;
    }
    final ids = p['ids'] is List ? (p['ids'] as List).map((e) => e.toString()) : const <String>[];
    final status = Json.mapOrNull(p['status']);
    return FeedSnapshot(
      matches: [for (final id in ids) if (byId[id] case final m?) m],
      leagues: p.containsKey('leagues') ? Json.list(p['leagues'], League.fromJson) : leagues,
      teams: p.containsKey('teams') ? Json.list(p['teams'], Team.fromJson) : teams,
      status: status == null ? this.status : ApiStatus.fromJson(status),
      version: Json.str(p['version']),
    );
  }
}

/// `/api/search` result.
class SearchResults {
  const SearchResults({required this.matches, required this.teams, required this.leagues});

  final List<Fixture> matches;
  final List<Team> teams;
  final List<League> leagues;

  int get total => matches.length + teams.length + leagues.length;
  bool get isEmpty => total == 0;

  static const empty = SearchResults(matches: [], teams: [], leagues: []);

  factory SearchResults.fromJson(Map<String, dynamic> j) => SearchResults(
        matches: Json.list(j['matches'], Fixture.fromJson),
        teams: Json.list(j['teams'], Team.fromJson),
        leagues: Json.list(j['leagues'], League.fromJson),
      );
}

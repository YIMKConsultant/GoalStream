import 'json_utils.dart';
import 'league.dart';
import 'stream_link.dart';
import 'team.dart';

/// The backend normalises every feed into these four states.
enum MatchStatus {
  live,
  halfTime,
  upcoming,
  finished;

  static MatchStatus parse(Object? v) {
    switch (Json.str(v).toUpperCase()) {
      case 'LIVE':
        return MatchStatus.live;
      case 'HT':
        return MatchStatus.halfTime;
      case 'FINISHED':
        return MatchStatus.finished;
      default:
        return MatchStatus.upcoming;
    }
  }

  /// The path segment the web uses, for presence reporting.
  String get wire => switch (this) {
        MatchStatus.live => 'LIVE',
        MatchStatus.halfTime => 'HT',
        MatchStatus.upcoming => 'UPCOMING',
        MatchStatus.finished => 'FINISHED',
      };
}

/// One fixture — the core record of the whole app.
class Fixture {
  const Fixture({
    required this.id,
    required this.league,
    required this.homeTeam,
    required this.awayTeam,
    required this.homeScore,
    required this.awayScore,
    required this.status,
    required this.startTime,
    required this.venue,
    required this.streams,
    this.streamCount = 0,
    this.popularity = 0,
    this.minute,
  });

  final String id;
  final MatchLeague league;
  final MatchTeam homeTeam;
  final MatchTeam awayTeam;
  final int homeScore;
  final int awayScore;
  final MatchStatus status;
  final int? minute;

  /// Kickoff, in the device's local time zone. Null when the feed sends no
  /// parseable time ("TBD").
  final DateTime? startTime;
  final String venue;

  /// Always empty from the server: links come from `/api/matches/:id/streams`,
  /// which applies the daily watch limit. [streamCount] says how many exist.
  final List<StreamLink> streams;
  final int streamCount;

  /// Interest in the match — viewers right now and the competition. Higher first.
  final int popularity;

  bool get isLive => status == MatchStatus.live || status == MatchStatus.halfTime;
  bool get isUpcoming => status == MatchStatus.upcoming;
  bool get isFinished => status == MatchStatus.finished;
  bool get hasStreams => streamCount > 0 || streams.isNotEmpty;
  bool get hasVenue => venue.isNotEmpty && venue != 'TBA';
  String get homeScoreText => '$homeScore';
  String get awayScoreText => '$awayScore';
  bool get homeWon => isFinished && homeScore > awayScore;
  bool get awayWon => isFinished && awayScore > homeScore;

  String get title => '${homeTeam.name} vs ${awayTeam.name}';

  bool involves(String teamId) => homeTeam.id == teamId || awayTeam.id == teamId;

  bool matchesQuery(String needle) {
    final n = needle.toLowerCase();
    return '${homeTeam.name} ${awayTeam.name} ${league.name} ${league.country}'.toLowerCase().contains(n);
  }

  factory Fixture.fromJson(Map<String, dynamic> j) {
    return Fixture(
      id: Json.str(j['id']),
      league: MatchLeague.fromJson(Json.map(j['league'])),
      homeTeam: MatchTeam.fromJson(Json.map(j['homeTeam'])),
      awayTeam: MatchTeam.fromJson(Json.map(j['awayTeam'])),
      homeScore: Json.integer(j['homeScore']),
      awayScore: Json.integer(j['awayScore']),
      status: MatchStatus.parse(j['status']),
      minute: Json.intOrNull(j['minute']),
      startTime: DateTime.tryParse(Json.str(j['startTime']))?.toLocal(),
      venue: Json.str(j['venue']),
      streams: Json.list(j['streams'], StreamLink.fromJson),
      streamCount: Json.integer(j['streamCount']),
      popularity: Json.integer(j['popularity']),
    );
  }
}

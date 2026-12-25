import '../../shared/models/models.dart';
import 'date_format.dart';

/// Shared fixture-list helpers (mirrors the web app's lib/matchStatus.ts), so
/// no screen hand-rolls its own and silently drops half-time matches from a
/// "live" list.
abstract final class MatchUtils {
  static int _byKickoff(Fixture a, Fixture b) {
    final at = a.startTime, bt = b.startTime;
    if (at == null && bt == null) return 0;
    if (at == null) return 1;
    if (bt == null) return -1;
    return at.compareTo(bt);
  }

  static List<Fixture> sortByKickoff(Iterable<Fixture> matches) => [...matches]..sort(_byKickoff);

  static List<Fixture> sortNewestFirst(Iterable<Fixture> matches) => [...matches]..sort((a, b) => _byKickoff(b, a));

  /// "Most popular first": live before not-live, then the server's popularity
  /// (viewers right now, then the competition), then kickoff.
  static int byPopularity(Fixture a, Fixture b) {
    final live = (b.isLive ? 1 : 0) - (a.isLive ? 1 : 0);
    if (live != 0) return live;
    final pop = b.popularity - a.popularity;
    return pop != 0 ? pop : _byKickoff(a, b);
  }

  static List<Fixture> sortByPopularity(Iterable<Fixture> matches) => [...matches]..sort(byPopularity);

  /// In-play matches, most popular first.
  static List<Fixture> live(Iterable<Fixture> m) => sortByPopularity(m.where((x) => x.isLive));
  static List<Fixture> upcoming(Iterable<Fixture> m) => sortByKickoff(m.where((x) => x.isUpcoming));
  static List<Fixture> finished(Iterable<Fixture> m) => sortNewestFirst(m.where((x) => x.isFinished));

  /// Group by competition, preserving first-seen order.
  static List<MapEntry<MatchLeague, List<Fixture>>> groupByLeague(Iterable<Fixture> matches) {
    final order = <String, MatchLeague>{};
    final groups = <String, List<Fixture>>{};
    for (final m in matches) {
      final key = m.league.id.isNotEmpty ? m.league.id : m.league.name;
      order.putIfAbsent(key, () => m.league);
      (groups[key] ??= []).add(m);
    }
    return [for (final k in order.keys) MapEntry(order[k]!, groups[k]!)];
  }

  /// Group by calendar day (soonest first), fixtures by kickoff inside each.
  static List<DayGroup> groupByDay(Iterable<Fixture> matches) {
    final groups = <String, List<Fixture>>{};
    for (final m in sortByKickoff(matches)) {
      (groups[DateFmt.dayKey(m.startTime)] ??= []).add(m);
    }
    final keys = groups.keys.toList()..sort();
    return [
      for (final k in keys) DayGroup(key: k, label: DateFmt.dayLabel(groups[k]!.first.startTime), matches: groups[k]!),
    ];
  }

  /// The next kickoff in each competition, up to [limit] competitions.
  static List<Fixture> nextPerLeague(List<Fixture> upcomingSorted, {int limit = 6}) {
    final seen = <String>{};
    final out = <Fixture>[];
    for (final m in upcomingSorted) {
      if (!seen.add(m.league.id)) continue;
      out.add(m);
      if (out.length == limit) break;
    }
    return out;
  }

  static bool isInternational(String country) =>
      country.isEmpty || country == 'International' || country == 'World' || RegExp('America|Asia|Africa|Europe').hasMatch(country);
}

class DayGroup {
  const DayGroup({required this.key, required this.label, required this.matches});
  final String key;
  final String label;
  final List<Fixture> matches;
}

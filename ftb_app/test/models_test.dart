import 'package:flutter_test/flutter_test.dart';
import 'package:goalstream/core/utils/date_format.dart';
import 'package:goalstream/core/utils/match_utils.dart';
import 'package:goalstream/shared/models/models.dart';

Map<String, dynamic> _match(String id, String status, {String league = 'l1', int minutesFromNow = 60}) => {
      'id': id,
      'league': {'id': league, 'name': 'League $league', 'code': league.toUpperCase(), 'logo': '', 'country': 'England'},
      'homeTeam': {'id': 'h$id', 'name': 'Home $id', 'shortName': 'H$id', 'logo': ''},
      'awayTeam': {'id': 'a$id', 'name': 'Away $id', 'shortName': 'A$id', 'logo': ''},
      'homeScore': '2',
      'awayScore': 1,
      'status': status,
      'minute': 63,
      'startTime': DateTime.now().add(Duration(minutes: minutesFromNow)).toUtc().toIso8601String(),
      'venue': 'TBA',
      'streams': [
        {'id': 's1', 'name': 'Server 1', 'quality': '720p', 'url': 'https://cdn.example/x.m3u8', 'isHls': true},
      ],
    };

void main() {
  test('parses a fixture leniently', () {
    final m = Fixture.fromJson(_match('1', 'LIVE'));
    expect(m.isLive, isTrue);
    expect(m.homeScore, 2);
    expect(m.hasVenue, isFalse);
    expect(m.streams.single.quality, '720p');
  });

  test('HT counts as live; unknown status is upcoming', () {
    expect(Fixture.fromJson(_match('1', 'HT')).isLive, isTrue);
    expect(Fixture.fromJson(_match('1', 'weird')).isUpcoming, isTrue);
  });

  test('groups and sorts fixtures', () {
    final list = [
      Fixture.fromJson(_match('1', 'UPCOMING', minutesFromNow: 120)),
      Fixture.fromJson(_match('2', 'UPCOMING', league: 'l2', minutesFromNow: 30)),
      Fixture.fromJson(_match('3', 'UPCOMING', minutesFromNow: 90)),
    ];
    final sorted = MatchUtils.upcoming(list);
    expect(sorted.map((m) => m.id), ['2', '3', '1']);
    expect(MatchUtils.nextPerLeague(sorted).map((m) => m.id), ['2', '3']);
    expect(MatchUtils.groupByLeague(sorted).length, 2);
  });

  test('time until', () {
    expect(DateFmt.timeUntil(DateTime.now().add(const Duration(minutes: 25, seconds: 10))), 'in 25 min');
    expect(DateFmt.timeUntil(DateTime.now().subtract(const Duration(minutes: 1))), 'kicking off');
  });

  test('user round-trips through storage', () {
    const u = User(id: 7, username: 'cap', email: 'c@x.io', isActive: true, isAdmin: false, isSuperuser: false);
    expect(User.decode(u.encode())!.username, 'cap');
  });

  test('role comes from the server role field', () {
    final u = User.fromJson({'id': 1, 'username': 'a', 'email': 'a@x.io', 'role': 'superuser', 'is_superuser': false});
    expect(u.isSuperuser, isTrue);
    expect(u.roleLabel, 'Superuser');
    expect(User.decode(u.encode())!.role, 'superuser');
  });

  test('watch quota summary', () {
    final q = WatchQuota.fromJson({
      'role': 'guest', 'limit': 1, 'used': 1, 'remaining': 0,
      'resets_at': '2026-09-25T16:00:00.000Z', 'watched_today': ['m1'],
    });
    expect(q.summary, '0 of 1 match left today');
    expect(q.watchedToday, ['m1']);
    expect(WatchQuota.fromJson({'role': 'admin', 'limit': -1, 'used': 3}).summary, 'Unlimited matches');
    expect(WatchQuota.fromJson({'role': 'guest', 'limit': 0, 'used': 0}).blocked, isTrue);
  });

  test('public matches carry streamCount instead of links', () {
    final m = Fixture.fromJson({
      'id': 'x', 'league': {'id': 'l', 'name': 'L'}, 'homeTeam': {'id': 'h', 'name': 'H'},
      'awayTeam': {'id': 'a', 'name': 'A'}, 'status': 'LIVE', 'startTime': '2026-09-25T10:00:00Z',
      'streams': [], 'streamCount': 2,
    });
    expect(m.streams, isEmpty);
    expect(m.hasStreams, isTrue);
  });

  test('news feed parses, drops items without a title or link', () {
    final feed = NewsFeed.fromJson({
      'sources': ['BBC Sport', '', 'ESPN'],
      'items': [
        {'id': 'a1', 'title': 'Big win', 'summary': 'S', 'url': 'https://x/1', 'image': null, 'source': 'BBC Sport', 'publishedAt': '2026-10-03T09:00:00.000Z'},
        {'id': 'a2', 'title': '', 'url': 'https://x/2', 'source': 'ESPN'},
        {'id': 'a3', 'title': 'No link', 'url': '', 'source': 'ESPN'},
        'not a map',
      ],
    });
    expect(feed.sources, ['BBC Sport', 'ESPN']);
    expect(feed.items.map((n) => n.id), ['a1']);
    expect(feed.items.single.image, isNull);
    expect(feed.items.single.publishedAt!.isUtc, isFalse);
    expect(feed.items.single.publishedAt!.toUtc(), DateTime.utc(2026, 10, 3, 9));
  });
}

import 'package:flutter_test/flutter_test.dart';
import 'package:goalstream/shared/models/models.dart';

Map<String, dynamic> _m(String id, int score) => {
      'id': id,
      'league': {'id': 'l', 'name': 'League', 'code': 'L', 'logo': '', 'country': 'England'},
      'homeTeam': {'id': 'h$id', 'name': 'Home $id', 'shortName': 'H', 'logo': ''},
      'awayTeam': {'id': 'a$id', 'name': 'Away $id', 'shortName': 'A', 'logo': ''},
      'homeScore': score,
      'awayScore': 0,
      'status': 'LIVE',
      'startTime': '2026-10-29T12:00:00Z',
      'venue': '',
    };

void main() {
  final base = FeedSnapshot.fromJson({
    'version': 'v1',
    'matches': [_m('a', 0), _m('b', 0), _m('c', 0)],
    'leagues': [],
    'teams': [],
    'status': null,
  });

  test('a feed:patch updates changed matches, keeps the rest and follows the new order', () {
    final next = base.applyPatch({
      'base': 'v1',
      'version': 'v2',
      'ids': ['b', 'a', 'd'],
      'upsert': [_m('b', 2), _m('d', 0)],
    })!;
    expect(next.version, 'v2');
    expect(next.matches.map((m) => m.id), ['b', 'a', 'd']);
    expect(next.matches.first.homeScore, 2);
    expect(identical(next.matches[1], base.matches[0]), isTrue, reason: 'unchanged matches are reused');
  });

  test('a patch for another version is refused, so the app asks for the full feed', () {
    expect(base.applyPatch({'base': 'old', 'version': 'v9', 'ids': [], 'upsert': []}), isNull);
  });
}

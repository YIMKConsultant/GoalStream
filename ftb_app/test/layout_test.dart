import 'package:flutter/material.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:goalstream/core/network/api_client.dart';
import 'package:goalstream/core/network/goalstream_api.dart';
import 'package:goalstream/core/services/local_store.dart';
import 'package:goalstream/core/theme/app_theme.dart';
import 'package:goalstream/features/auth/auth_controller.dart';
import 'package:goalstream/features/favorites/favorites_controller.dart';
import 'package:goalstream/features/home/widgets/hero_match.dart';
import 'package:goalstream/features/live/widgets/live_match_tile.dart';
import 'package:goalstream/features/match/widgets/scoreboard.dart';
import 'package:goalstream/shared/models/models.dart';
import 'package:goalstream/shared/widgets/match_card.dart';
import 'package:goalstream/shared/widgets/match_row.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

// `flutter test` — the match widgets must lay out without overflowing on
// small phones, with long team names and with the system text size turned up.
// The test font is wider than Roboto / SF Pro, so passing here leaves margin.

Fixture _fixture(String status, {String home = 'Borussia Mönchengladbach II', String away = 'Wolverhampton Wanderers U21', int hs = 2, int as = 1}) =>
    Fixture.fromJson({
      'id': 'm$status',
      'league': {'id': 'l', 'name': 'UEFA Europa Conference League Qualification', 'code': 'UECL', 'logo': '', 'country': 'Europe'},
      'homeTeam': {'id': 'h', 'name': home, 'shortName': 'BMG', 'logo': ''},
      'awayTeam': {'id': 'a', 'name': away, 'shortName': 'WOL', 'logo': ''},
      'homeScore': hs,
      'awayScore': as,
      'status': status,
      'minute': 90,
      'startTime': DateTime.now().add(const Duration(hours: 2)).toUtc().toIso8601String(),
      'venue': 'TBA',
      'streams': [],
      'streamCount': 3,
    });

final _statuses = ['LIVE', 'HT', 'UPCOMING', 'FINISHED'];

Future<FavoritesController> _favorites() async {
  SharedPreferences.setMockInitialValues({});
  FlutterSecureStorage.setMockInitialValues({});
  final store = await LocalStore.open();
  final api = GoalStreamApi(ApiClient(client: MockClient((_) async => http.Response('{}', 404))));
  return FavoritesController(store, api, AuthController(api, store));
}

Future<void> _pump(WidgetTester tester, Widget child, {required double width, double textScale = 1}) async {
  tester.view.physicalSize = Size(width, 2400);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final favorites = await _favorites();
  await tester.pumpWidget(
    ChangeNotifierProvider<FavoritesController>.value(
      value: favorites,
      child: MaterialApp(
        theme: AppTheme.dark,
        home: MediaQuery(
          data: MediaQueryData(size: Size(width, 2400), textScaler: TextScaler.linear(textScale)),
          child: Scaffold(body: SingleChildScrollView(child: child)),
        ),
      ),
    ),
  );
  await tester.pump(const Duration(milliseconds: 50));
}

void main() {
  setUpAll(() => dotenv.loadFromString(envString: 'API_BASE_URL=https://api.test'));

  for (final width in [320.0, 360.0, 411.0]) {
    for (final scale in [1.0, 1.3]) {
      testWidgets('match widgets fit at ${width.toInt()}px, text ×$scale', (tester) async {
        await _pump(
          tester,
          Column(children: [
            for (final s in _statuses) ...[
              HeroMatch(match: _fixture(s)),
              Scoreboard(match: _fixture(s)),
              SizedBox(width: 300, child: MatchCard(match: _fixture(s), width: 300)),
              MatchRow(match: _fixture(s), showLeague: true),
              LiveMatchTile(match: _fixture(s), expanded: false, onToggle: () {}),
            ],
          ]),
          width: width,
          textScale: scale,
        );
        // Any RenderFlex overflow is reported as an exception.
        expect(tester.takeException(), isNull);
      });
    }
  }
}

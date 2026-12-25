import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:goalstream/core/network/api_client.dart';
import 'package:goalstream/core/network/api_exception.dart';
import 'package:goalstream/core/network/goalstream_api.dart';
import 'package:goalstream/features/maintenance/maintenance_controller.dart';
import 'package:goalstream/features/maintenance/maintenance_screen.dart';
import 'package:goalstream/shared/models/models.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

Map<String, dynamic> _on({String? endsAt}) => {
      'enabled': true,
      'message': 'Upgrading the servers.',
      'ends_at': endsAt,
      'retry_after': 600,
    };

void main() {
  setUpAll(() => dotenv.loadFromString(envString: 'API_BASE_URL=https://api.test'));

  test('parses the server answer', () {
    final ends = DateTime.now().add(const Duration(hours: 2)).toUtc();
    final m = MaintenanceInfo.fromJson(_on(endsAt: ends.toIso8601String()));
    expect(m.enabled, isTrue);
    expect(m.message, 'Upgrading the servers.');
    expect(m.endsAt!.isUtc, isFalse); // shown in local time
    expect(m.endsAt!.toUtc(), ends);
    expect(m.retryAfter, 600);
    expect(MaintenanceInfo.fromJson({'enabled': false}).enabled, isFalse);
  });

  test('a 503 maintenance answer reaches the app and still throws', () async {
    Map<String, dynamic>? seen;
    final client = ApiClient(
      client: MockClient((_) async => http.Response(
            jsonEncode({'code': 'MAINTENANCE', 'detail': 'Upgrading the servers.', 'maintenance': _on()}),
            503,
            headers: {'content-type': 'application/json'},
          )),
    )..onMaintenance = (m) => seen = m;
    await expectLater(GoalStreamApi(client).status(), throwsA(isA<ApiException>()));
    expect(seen?['enabled'], isTrue);
  });

  testWidgets('switching off ends maintenance and asks for fresh data', (tester) async {
    final api = GoalStreamApi(ApiClient(client: MockClient((_) async => http.Response('{"enabled":false}', 200, headers: {'content-type': 'application/json'}))));
    final c = MaintenanceController(api);
    var ended = 0;
    c.onEnded = () => ended++;
    c.applyJson(_on());
    expect(c.enabled, isTrue);
    expect(ended, 0);
    c.applyJson({'enabled': false});
    expect(c.enabled, isFalse);
    expect(ended, 1);
    c.dispose();
  });

  testWidgets('the screen shows the heading, message and return time', (tester) async {
    tester.view.physicalSize = const Size(360 * 3, 640 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final info = MaintenanceInfo.fromJson(_on(endsAt: DateTime.now().add(const Duration(hours: 3)).toUtc().toIso8601String()));
    await tester.pumpWidget(MaterialApp(home: MaintenanceScreen(info: info, onCheckAgain: () {})));
    expect(find.text('We’ll Be Back Soon'), findsOneWidget);
    expect(find.text('Upgrading the servers.'), findsOneWidget);
    expect(find.text('ESTIMATED RETURN'), findsOneWidget);
    expect(find.text('Check again'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}

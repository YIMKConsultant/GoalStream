import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:goalstream/core/network/api_client.dart';
import 'package:goalstream/core/network/goalstream_api.dart';
import 'package:goalstream/core/services/local_store.dart';
import 'package:goalstream/core/theme/app_theme.dart';
import 'package:goalstream/features/auth/auth_controller.dart';
import 'package:goalstream/features/auth/widgets/otp_input.dart';
import 'package:goalstream/features/favorites/favorites_controller.dart';
import 'package:goalstream/features/profile/change_email_screen.dart';
import 'package:goalstream/features/profile/delete_account_screen.dart';
import 'package:goalstream/features/profile/devices_screen.dart';
import 'package:goalstream/features/profile/edit_profile_screen.dart';
import 'package:goalstream/features/support/support_screen.dart';
import 'package:goalstream/features/support/ticket_screen.dart';
import 'package:goalstream/shared/widgets/primary_button.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

// `flutter test` — Edit profile, Change email, devices and support,
// against a fake server.

Map<String, dynamic> _user({String username = 'messi', String email = 'leo@example.com'}) => {
      'id': 7,
      'username': username,
      'email': email,
      'role': 'user',
      'status': 'active',
      'is_active': true,
      'is_admin': false,
      'is_superuser': false,
      'created_at': '2026-01-01T00:00:00Z',
    };

/// The fake server; records what the app sent.
class _Server {
  final calls = <String>[];
  String username = 'messi';
  String email = 'leo@example.com';

  http.Response _json(Object body, [int status = 200]) =>
      http.Response.bytes(utf8.encode(jsonEncode(body)), status, headers: {'content-type': 'application/json'});

  Future<http.Response> handle(http.Request req) async {
    final path = req.url.path.replaceFirst('/api', '');
    final body = req.body.isEmpty ? <String, dynamic>{} : jsonDecode(req.body) as Map<String, dynamic>;
    calls.add('${req.method} $path');
    switch ('${req.method} $path') {
      case 'PATCH /me/profile':
        if (body['username'] == 'taken') {
          return _json({'code': 'USERNAME_TAKEN', 'field': 'username', 'detail': 'This username is already taken.'}, 409);
        }
        username = body['username'] as String;
        return _json(_user(username: username, email: email));
      case 'POST /me/email/start':
        if (body['password'] != 'right-password') return _json({'field': 'password', 'detail': 'Password is incorrect'}, 400);
        return _json({'email': body['email'], 'ttl_seconds': 120, 'resend_after': 30});
      case 'POST /me/email/verify':
        if (body['code'] != '123456') return _json({'code': 'OTP_INVALID', 'detail': 'That code is not right. 4 tries left.'}, 400);
        email = body['email'] as String;
        return _json(_user(username: username, email: email));
      case 'GET /auth/sessions':
        return _json([
          {'id': 'a', 'client': 'mobile', 'current': true, 'last_used_at': '2026-10-03T10:00:00Z', 'created_at': '2026-10-01T10:00:00Z'},
          {
            'id': 'b',
            'client': 'web',
            'current': false,
            'user_agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537',
            'last_used_at': '2026-10-02T10:00:00Z'
          },
        ]);
      case 'DELETE /auth/sessions/b':
        return http.Response('', 204);
      case 'GET /me/tickets':
        return _json([
          {
            'id': 3,
            'subject': 'Stream keeps buffering',
            'category': 'streaming',
            'status': 'answered',
            'unread': true,
            'preview': 'Try source 2',
            'last_message_at': '2026-10-03T10:00:00Z'
          },
        ]);
      case 'GET /me/tickets/3':
        return _json({
          'id': 3,
          'subject': 'Stream keeps buffering',
          'category': 'streaming',
          'status': 'answered',
          'unread': false,
          'preview': '',
          'messages': [
            {'id': 1, 'author_role': 'user', 'author': 'messi', 'body': 'The match buffers every few seconds.', 'created_at': '2026-10-03T09:00:00Z'},
            {
              'id': 2,
              'author_role': 'admin',
              'author': 'GoalStream Support',
              'body': 'Thanks! Please try source 2.',
              'created_at': '2026-10-03T10:00:00Z'
            },
          ],
        });
      case 'POST /me/delete':
        if (body['password'] != 'right-password') return _json({'field': 'password', 'detail': 'Password is incorrect'}, 400);
        return http.Response('', 204);
      case 'POST /me/tickets':
        return _json({
          'id': 4,
          'subject': body['subject'],
          'category': body['category'],
          'status': 'open',
          'unread': false,
          'preview': body['message'],
          'messages': []
        }, 201);
    }
    return _json({'detail': 'Not found'}, 404);
  }
}

Future<({AuthController auth, LocalStore store, _Server server})> _setup({bool signedIn = true}) async {
  SharedPreferences.setMockInitialValues(signedIn ? {'goalstream_token': 't0ken', 'goalstream_user': jsonEncode(_user())} : {});
  FlutterSecureStorage.setMockInitialValues({});
  final store = await LocalStore.open();
  final server = _Server();
  final api = GoalStreamApi(ApiClient(client: MockClient(server.handle)));
  return (auth: AuthController(api, store), store: store, server: server);
}

Future<void> _pump(WidgetTester tester, Widget screen, ({AuthController auth, LocalStore store, _Server server}) s, {double width = 360}) async {
  tester.view.physicalSize = Size(width, 800);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MultiProvider(
    providers: [
      Provider<LocalStore>.value(value: s.store),
      Provider<GoalStreamApi>.value(value: GoalStreamApi(ApiClient(client: MockClient(s.server.handle)))),
      ChangeNotifierProvider<AuthController>.value(value: s.auth),
      ChangeNotifierProvider<FavoritesController>(
        create: (_) => FavoritesController(s.store, GoalStreamApi(ApiClient(client: MockClient(s.server.handle))), s.auth),
      ),
    ],
    child: MaterialApp(
      theme: AppTheme.dark,
      // A route underneath, so screens that pop have somewhere to go.
      home: Builder(
          builder: (ctx) => Scaffold(
              body: Center(
                  child: TextButton(
                      onPressed: () => Navigator.of(ctx).push(MaterialPageRoute<void>(builder: (_) => screen)), child: const Text('open'))))),
    ),
  ));
  await tester.tap(find.text('open'));
  await tester.pumpAndSettle();
}

void main() {
  setUpAll(() => dotenv.loadFromString(envString: 'API_BASE_URL=https://api.test'));

  testWidgets('edit profile: rules, taken name, and a successful rename', (tester) async {
    final s = await _setup();
    await _pump(tester, const EditProfileScreen(), s);
    final field = find.byType(TextFormField).first;

    // The Save button enables on the frame after typing.
    await tester.enterText(field, 'a b');
    await tester.pump();
    await tester.tap(find.byType(PrimaryButton));
    await tester.pumpAndSettle();
    expect(find.textContaining('letters, numbers'), findsWidgets);
    expect(s.server.calls.where((c) => c.startsWith('PATCH')), isEmpty);

    await tester.enterText(field, 'taken');
    await tester.pump();
    await tester.tap(find.byType(PrimaryButton));
    await tester.pumpAndSettle();
    expect(find.text('This username is already taken.'), findsOneWidget);

    await tester.enterText(field, 'leo10');
    await tester.pump();
    await tester.tap(find.byType(PrimaryButton));
    await tester.pumpAndSettle();
    expect(s.auth.user?.username, 'leo10');
    expect(find.byType(EditProfileScreen), findsNothing); // closed itself
    expect(find.text('Your username is now leo10'), findsOneWidget);
  });

  testWidgets('delete account: needs the password and DELETE, then forgets the account on the phone', (tester) async {
    final s = await _setup();
    await s.store.saveFavorites(['m1', 'm2']);
    await _pump(tester, const DeleteAccountScreen(), s);
    final button = find.text('Delete account for good');

    // Nothing is sent until both fields are right.
    await tester.tap(button);
    await tester.pumpAndSettle();
    expect(find.text('Enter your password'), findsOneWidget);
    expect(find.text('Type DELETE to confirm'), findsWidgets);
    expect(s.server.calls.where((c) => c == 'POST /me/delete'), isEmpty);

    await tester.enterText(find.byType(TextFormField).at(0), 'wrong');
    await tester.enterText(find.byType(TextFormField).at(1), 'delete');
    await tester.tap(button);
    await tester.pumpAndSettle();
    expect(find.textContaining('password is not right'), findsOneWidget);
    expect(s.auth.signedIn, isTrue);

    await tester.enterText(find.byType(TextFormField).at(0), 'right-password');
    await tester.tap(button);
    await tester.pumpAndSettle();
    expect(s.auth.signedIn, isFalse);
    expect(s.store.token, isNull);
    expect(s.store.favorites, isEmpty);
    expect(find.byType(DeleteAccountScreen), findsNothing);
    expect(find.text('Your account has been deleted'), findsOneWidget);
  });

  testWidgets('change email: password, then the code', (tester) async {
    final s = await _setup();
    await _pump(tester, const ChangeEmailScreen(), s);
    await tester.enterText(find.byType(TextFormField).at(0), 'new@example.com');
    await tester.enterText(find.byType(TextFormField).at(1), 'wrong');
    await tester.tap(find.text('Send code'));
    await tester.pumpAndSettle();
    expect(find.text('Password is incorrect'), findsOneWidget);

    await tester.enterText(find.byType(TextFormField).at(1), 'right-password');
    await tester.tap(find.text('Send code'));
    await tester.pumpAndSettle();
    expect(find.byType(OtpInput), findsOneWidget);
    expect(find.textContaining('new@example.com'), findsWidgets);

    await tester.enterText(find.byType(EditableText).last, '123456');
    await tester.pumpAndSettle();
    if (s.auth.user?.email != 'new@example.com') {
      await tester.tap(find.text('Confirm new email'));
      await tester.pumpAndSettle();
    }
    expect(s.auth.user?.email, 'new@example.com');
    expect(find.byType(ChangeEmailScreen), findsNothing);
  });

  testWidgets('devices: lists them and signs another one out', (tester) async {
    final s = await _setup();
    await _pump(tester, const DevicesScreen(), s);
    expect(find.textContaining('This device'), findsOneWidget);
    expect(find.text('Chrome on Windows'), findsOneWidget);
    await tester.tap(find.byTooltip('Sign this device out'));
    await tester.pumpAndSettle();
    expect(s.server.calls, contains('DELETE /auth/sessions/b'));
  });

  testWidgets('support: lists requests', (tester) async {
    final s = await _setup();
    await _pump(tester, const SupportScreen(), s);
    expect(find.text('Stream keeps buffering'), findsOneWidget);
    expect(find.text('Replied'), findsOneWidget);
  });

  testWidgets('support: a conversation shows both sides', (tester) async {
    final s = await _setup();
    await _pump(tester, const TicketScreen(ticketId: 3), s);
    expect(find.text('Thanks! Please try source 2.'), findsOneWidget);
    expect(find.textContaining('GoalStream Support'), findsOneWidget);
    expect(find.text('My issue is solved'), findsOneWidget);
  });

  for (final width in [320.0, 411.0]) {
    for (final scale in [1.0, 1.3]) {
      testWidgets('new screens fit at ${width.toInt()}px, text ×$scale', (tester) async {
        final s = await _setup();
        for (final screen in <Widget>[
          const EditProfileScreen(),
          const ChangeEmailScreen(),
          const DevicesScreen(),
          const SupportScreen(),
          const TicketScreen(ticketId: 3)
        ]) {
          tester.view.physicalSize = Size(width, 700);
          tester.view.devicePixelRatio = 1;
          addTearDown(tester.view.reset);
          await tester.pumpWidget(MultiProvider(
            providers: [
              Provider<LocalStore>.value(value: s.store),
              Provider<GoalStreamApi>.value(value: GoalStreamApi(ApiClient(client: MockClient(s.server.handle)))),
              ChangeNotifierProvider<AuthController>.value(value: s.auth),
            ],
            child: MaterialApp(
              theme: AppTheme.dark,
              builder: (ctx, child) => MediaQuery(data: MediaQuery.of(ctx).copyWith(textScaler: TextScaler.linear(scale)), child: child!),
              home: screen,
            ),
          ));
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull, reason: '${screen.runtimeType}');
        }
      });
    }
  }
}

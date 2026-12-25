import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:goalstream/core/services/local_store.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('a token left in plain prefs by an older build moves to secure storage', () async {
    SharedPreferences.setMockInitialValues({'goalstream_token': 'old-token', 'goalstream_user': '{}'});
    FlutterSecureStorage.setMockInitialValues({});

    final store = await LocalStore.open();
    expect(store.token, 'old-token');

    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getString('goalstream_token'), isNull, reason: 'no plain-text copy may remain');
    expect(await const FlutterSecureStorage().read(key: 'goalstream_token'), 'old-token');
  });

  test('sessions are written to secure storage only, and fully cleared', () async {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});

    final store = await LocalStore.open();
    await store.saveSession('new-token', '{"id":1}');
    await store.saveFavorites(['m1']);

    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getString('goalstream_token'), isNull);
    expect(await const FlutterSecureStorage().read(key: 'goalstream_token'), 'new-token');
    expect((await LocalStore.open()).token, 'new-token');

    await store.clearAccountData();
    expect(store.token, isNull);
    expect(store.favorites, isEmpty);
    expect(await const FlutterSecureStorage().read(key: 'goalstream_token'), isNull);
  });
}

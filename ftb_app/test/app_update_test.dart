import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:goalstream/core/update/app_updater.dart';

/// The rules that decide whether a phone is offered an update, and whether it
/// may say "Later". They run against what `GET /api/app-version` returns.
void main() {
  setUpAll(() => dotenv.loadFromString(envString: 'API_BASE_URL=https://api.goalstream.test/'));

  AppUpdateInfo release({String name = '1.2.0', int code = 10200, int minimum = 0, bool force = false}) =>
      AppUpdateInfo.fromJson({
        'app': 'goalstream',
        'version_name': name,
        'version_code': code,
        'minimum_version_code': minimum,
        'force_update': force,
        'release_notes': ['Faster scores', '', '  New league filters '],
        'file_size': 21000000,
        'sha256': 'ab' * 32,
        'signer_sha256': 'cd' * 32,
        'download_path': '/api/downloads/goalstream/$name/goalstream-$name.apk',
        'download_url': 'http://internal-host:3000/api/downloads/goalstream/$name/goalstream-$name.apk',
      });

  const onOld = InstalledVersion(versionName: '1.1.0', versionCode: 10100);

  test('a higher build is an update; the same or a lower one is not', () {
    expect(release().isNewerThan(onOld), isTrue);
    expect(release(name: '1.1.0', code: 10100).isNewerThan(onOld), isFalse);
    expect(release(name: '1.0.0', code: 10000).isNewerThan(onOld), isFalse); // a rollback never nags newer phones
  });

  test('the same version name is never offered, whatever its code says', () {
    expect(release(name: '1.1.0', code: 10105).isNewerThan(onOld), isFalse);
  });

  test('optional unless below the minimum or forced', () {
    expect(release().requiresUpdateOf(10100), isFalse);
    expect(release(minimum: 10100).requiresUpdateOf(10100), isFalse); // at the minimum is fine
    expect(release(minimum: 10101).requiresUpdateOf(10100), isTrue);
    expect(release(force: true).requiresUpdateOf(10100), isTrue);
    expect(release(force: true).requiresUpdateOf(10200), isFalse); // already on it
  });

  test('downloads come from the app\'s own API address, not a host the server reports', () {
    expect(release().downloadUrl.toString(), 'https://api.goalstream.test/api/downloads/goalstream/1.2.0/goalstream-1.2.0.apk');
  });

  test('release notes are trimmed and blanks dropped', () {
    expect(release().releaseNotes, ['Faster scores', 'New league filters']);
  });

  test('a remembered release survives a round trip (offline required-update check)', () {
    final r = release(minimum: 10150, force: true);
    final back = AppUpdateInfo.fromJson(r.toJson());
    expect(back.versionCode, 10200);
    expect(back.minimumVersionCode, 10150);
    expect(back.forceUpdate, isTrue);
    expect(back.sha256, r.sha256);
    expect(back.fileSize, 21000000);
    expect(back.downloadUrl, r.downloadUrl);
    expect(back.signerSha256, 'cd' * 32); // kept, so a key change is caught offline too
  });

  test('download progress', () {
    expect(const DownloadProgress(received: 50, total: 200).fraction, 0.25);
    expect(const DownloadProgress(received: 50, total: null).fraction, isNull);
    expect(const DownloadProgress(received: 300, total: 200).fraction, 1.0);
  });
}

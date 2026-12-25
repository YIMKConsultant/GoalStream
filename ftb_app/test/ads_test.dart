import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:goalstream/core/network/api_client.dart';
import 'package:goalstream/core/network/goalstream_api.dart';
import 'package:goalstream/core/services/local_store.dart';
import 'package:goalstream/core/theme/app_theme.dart';
import 'package:goalstream/features/ads/ad_deck.dart';
import 'package:goalstream/features/ads/ads_controller.dart';
import 'package:goalstream/features/auth/auth_controller.dart';
import 'package:goalstream/shared/models/models.dart';
import 'package:goalstream/shared/widgets/ad_slot.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// FTB's own ads in the app: what `GET /api/ads` is read as, where in-list
/// ads go, and that a slot reports what was really on screen.

Map<String, dynamic> _ad(int id, {String image = 'https://api.test/api/ads/media/1?v=x', String click = 'https://api.test/api/ads/1/click'}) => {
      'id': id,
      'title': 'Promo $id',
      'advertiser': 'Acme',
      'format': 'banner',
      'width': 320,
      'height': 50,
      'image_url': image,
      'click_url': click,
    };

Map<String, dynamic> _config(Map<String, List<Map<String, dynamic>>> ads, {bool enabled = true, Map<String, dynamic>? popup}) => {
      'enabled': enabled,
      'placements': [
        {'id': 'home_top', 'format': 'banner', 'width': 320, 'height': 50, 'enabled': true},
        {'id': 'list_inline', 'format': 'banner', 'width': 320, 'height': 50, 'enabled': true},
      ],
      'ads': ads,
      if (popup != null) 'popup': popup,
    };

Ad _deckAd(int id, int weight) => Ad(id: id, title: 'Ad $id', advertiser: null, width: 320, height: 50, imageUrl: 'x', clickUrl: 'y', weight: weight);

/// Network images never finish loading in tests (and never fail) — the slot
/// counts as on screen without a real banner.
class _PendingImages extends HttpOverrides {
  @override
  HttpClient createHttpClient(SecurityContext? context) => _PendingClient();
}

class _PendingClient implements HttpClient {
  @override
  Future<HttpClientRequest> getUrl(Uri url) => Completer<HttpClientRequest>().future;

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

void main() {
  setUpAll(() {
    dotenv.loadFromString(envString: 'API_BASE_URL=https://api.test');
    HttpOverrides.global = _PendingImages();
  });

  test('reads the config and drops ads it could not show', () {
    final c = AdConfig.fromJson(_config({
      'home_top': [_ad(1), _ad(2, image: ''), _ad(3, click: '')],
      'list_inline': [_ad(4, image: '')],
    }));
    expect(c.enabled, isTrue);
    expect(c.ads['home_top']!.map((a) => a.id), [1]);
    expect(c.ads.containsKey('list_inline'), isFalse);
    expect(c.slots.first.width, 320);
    expect(c.ads['home_top']!.single.label, 'Acme: Promo 1');
  });

  test('in-list ads go after every 8 rows, counting rows inside league blocks', () {
    final rows = AdCadence();
    expect([for (var i = 0; i < 20; i++) rows.after()], [
      null, null, null, null, null, null, null, 0, //
      null, null, null, null, null, null, null, 1, //
      null, null, null, null,
    ]);
    final blocks = AdCadence();
    expect([blocks.after(3), blocks.after(4), blocks.after(2), blocks.after(9), blocks.after(1)], [null, null, 0, 1, null]);
  });

  group('the ad deck', () {
    List<int> deal(List<Ad> list, int n, {int seed = 1}) {
      final deck = AdDeck(random: Random(seed));
      return [for (var i = 0; i < n; i++) deck.draw(list)!.id];
    }

    test('gives every campaign its weight\'s share: normal 1, high 2, max 4', () {
      final drawn = deal([_deckAd(1, 1), _deckAd(2, 2), _deckAd(3, 4)], 7000);
      expect([for (final id in [1, 2, 3]) drawn.where((d) => d == id).length], [1000, 2000, 4000]);
    });

    test('never shows the same campaign twice in a row while another can be shown', () {
      for (var seed = 0; seed < 20; seed++) {
        final drawn = deal([_deckAd(1, 1), _deckAd(2, 1), _deckAd(3, 1)], 300, seed: seed);
        for (var i = 1; i < drawn.length; i++) {
          expect(drawn[i], isNot(drawn[i - 1]));
        }
      }
    });

    test('is not always in the same order', () {
      final starts = {for (var seed = 0; seed < 30; seed++) deal([_deckAd(1, 1), _deckAd(2, 1), _deckAd(3, 1)], 3, seed: seed).join()};
      expect(starts.length, greaterThan(1));
    });

    test('skips campaigns it may not use, and gives none when nothing is usable', () {
      final deck = AdDeck(random: Random(3));
      final list = [_deckAd(1, 1), _deckAd(2, 1), _deckAd(3, 1)];
      expect([for (var i = 0; i < 6; i++) deck.draw(list, (a) => a.id != 1)!.id], everyElement(isNot(1)));
      expect(deck.draw(list, (_) => false), isNull);
      expect(AdDeck().draw(const []), isNull);
    });

    test('forgets a campaign that stopped running', () {
      final deck = AdDeck(random: Random(4));
      deck.draw([_deckAd(1, 4), _deckAd(2, 4)]);
      expect([for (var i = 0; i < 5; i++) deck.draw([_deckAd(2, 4)])!.id], everyElement(2));
    });

    test('starts after the campaign given as the last one shown', () {
      for (var seed = 0; seed < 20; seed++) {
        expect(AdDeck(random: Random(seed), last: 1).draw([_deckAd(1, 1), _deckAd(2, 1)])!.id, 2);
      }
    });
  });

  test('reads the pop-up timing, within bounds, with defaults for older servers', () {
    final c = AdConfig.fromJson(_config({}, popup: {'every_seconds': 45, 'every_minutes': 1, 'close_after_seconds': 0}));
    expect(c.popupEvery, const Duration(seconds: 45));
    final minutesOnly = AdConfig.fromJson(_config({}, popup: {'every_minutes': 15, 'close_after_seconds': 3}));
    expect(minutesOnly.popupEvery, const Duration(minutes: 15));
    expect(c.popupCloseAfter, Duration.zero);
    final old = AdConfig.fromJson(_config({}));
    expect(old.popupEvery, const Duration(minutes: 10));
    expect(old.popupCloseAfter, const Duration(seconds: 3));
    final wild = AdConfig.fromJson(_config({}, popup: {'every_seconds': 1, 'close_after_seconds': 99}));
    expect(wild.popupEvery, const Duration(seconds: 5));
    expect(wild.popupCloseAfter, const Duration(seconds: 15));
  });

  group('with the backend', () {
    late List<http.Request> requests;
    late Map<String, dynamic> served;
    late AdsController ads;

    Future<void> boot(WidgetTester tester, Widget child) async {
      SharedPreferences.setMockInitialValues({});
      FlutterSecureStorage.setMockInitialValues({});
      final store = await LocalStore.open();
      final api = GoalStreamApi(ApiClient(client: MockClient((req) async {
        requests.add(req);
        if (req.url.path == '/api/ads') return http.Response(jsonEncode(served), 200, headers: {'content-type': 'application/json'});
        if (req.url.path == '/api/ads/impressions') return http.Response('{"counted":1}', 200, headers: {'content-type': 'application/json'});
        return http.Response('{"detail":"not found"}', 404, headers: {'content-type': 'application/json'});
      })));
      ads = AdsController(api, AuthController(api, store));
      await tester.pumpWidget(ChangeNotifierProvider<AdsController>.value(
        value: ads,
        child: MaterialApp(theme: AppTheme.dark, home: Scaffold(body: child)),
      ));
      await ads.refresh();
      await tester.pump();
    }

    setUp(() => requests = []);

    testWidgets('asks for app ads and never repeats one down a list', (tester) async {
      served = _config({'list_inline': [_ad(1), _ad(2)]});
      await boot(tester, const SizedBox());
      expect(requests.first.url.queryParameters['platform'], 'app');
      expect(requests.first.headers['X-GoalStream-Client'], 'mobile');
      expect({ads.adAt(AdPlacement.listInline, 0)?.id, ads.adAt(AdPlacement.listInline, 1)?.id}, {1, 2});
      expect(ads.adAt(AdPlacement.listInline, 2), isNull);
      expect(ads.adAt(AdPlacement.homeTop, 0), isNull);
    });

    testWidgets('every live match card gets an ad, campaigns taking turns', (tester) async {
      served = _config({'live_match': [_ad(1), _ad(2)]});
      await boot(tester, const SizedBox());
      final ids = [for (var i = 0; i < 5; i++) ads.adRotating(AdPlacement.liveMatch, i)?.id];
      expect(ids.toSet(), {1, 2});
      for (var i = 1; i < ids.length; i++) {
        expect(ids[i], isNot(ids[i - 1]));
      }
      served = _config({});
      await ads.refresh();
      expect(ads.adRotating(AdPlacement.liveMatch, 3), isNull);
    });

    testWidgets('an empty slot takes no space', (tester) async {
      served = _config({}, enabled: false);
      await boot(tester, const Column(children: [AdSlot(placement: AdPlacement.homeTop)]));
      expect(find.bySemanticsLabel(RegExp('Advertisement')), findsNothing);
      expect(tester.getSize(find.byType(AdSlot)).height, 0);
    });

    testWidgets('the every-screen banner shows only while a campaign is booked into it', (tester) async {
      served = _config({});
      await boot(tester, const Column(children: [Spacer(), PageBannerAd(safeArea: true)]));
      expect(tester.getSize(find.byType(PageBannerAd)).height, 0);

      served = {..._config({'page_banner': [_ad(5)]})};
      await ads.refresh();
      await tester.pump();
      expect(find.bySemanticsLabel('Advertisement: Acme: Promo 5'), findsOneWidget);
      expect(tester.getSize(find.byType(PageBannerAd)).height, greaterThan(50));
    });

    testWidgets('as a screen\'s bottom bar, the banner takes only its own height', (tester) async {
      // Regression: the banner used to fill the whole screen here and hide the page.
      served = _config({'page_banner': [_ad(5)]});
      SharedPreferences.setMockInitialValues({});
      FlutterSecureStorage.setMockInitialValues({});
      final store = await LocalStore.open();
      final api = GoalStreamApi(ApiClient(client: MockClient((req) async =>
          http.Response(jsonEncode(served), 200, headers: {'content-type': 'application/json'}))));
      ads = AdsController(api, AuthController(api, store));
      await ads.refresh();
      await tester.pumpWidget(ChangeNotifierProvider<AdsController>.value(
        value: ads,
        child: MaterialApp(
          theme: AppTheme.dark,
          home: const Scaffold(body: Text('page content'), bottomNavigationBar: PageBannerAd(safeArea: true)),
        ),
      ));
      await tester.pump();
      final banner = tester.getSize(find.byType(PageBannerAd));
      expect(banner.height, lessThan(120));
      expect(tester.getSize(find.byType(Scaffold)).height - banner.height, greaterThan(400));
      expect(find.text('page content'), findsOneWidget);
    });

    testWidgets('counts an impression once the ad has been on screen for a second', (tester) async {
      served = _config({'home_top': [_ad(7)]});
      await boot(tester, const Center(child: AdSlot(placement: AdPlacement.homeTop)));
      expect(find.bySemanticsLabel('Advertisement: Acme: Promo 7'), findsOneWidget);

      await tester.pump(const Duration(milliseconds: 500));
      expect(requests.where((r) => r.url.path == '/api/ads/impressions'), isEmpty);

      // 1 s on screen, then the 4 s batch window.
      await tester.pump(const Duration(milliseconds: 600));
      await tester.pump(const Duration(seconds: 4));
      final reports = requests.where((r) => r.url.path == '/api/ads/impressions').toList();
      expect(reports, hasLength(1));
      expect(jsonDecode(reports.single.body), {
        'platform': 'app',
        'items': [{'id': 7, 'placement': 'home_top'}],
      });

      // Staying on screen does not count again.
      await tester.pump(const Duration(seconds: 10));
      expect(requests.where((r) => r.url.path == '/api/ads/impressions'), hasLength(1));
    });

    testWidgets('an ad scrolled out of sight is not counted', (tester) async {
      served = _config({'list_inline': [_ad(9)]});
      await boot(
        tester,
        ListView(children: const [
          SizedBox(height: 1500),
          AdSlot(placement: AdPlacement.listInline),
          SizedBox(height: 1500),
        ]),
      );
      await tester.pump(const Duration(seconds: 6));
      expect(requests.where((r) => r.url.path == '/api/ads/impressions'), isEmpty);

      // Scroll it to the middle of the 600px-tall test screen.
      await tester.drag(find.byType(ListView), const Offset(0, -1200));
      await tester.pump(); // the frame that builds the slot
      await tester.pump(const Duration(milliseconds: 1100));
      await tester.pump(const Duration(seconds: 4));
      final reports = requests.where((r) => r.url.path == '/api/ads/impressions').toList();
      expect(reports, hasLength(1));
      expect(jsonDecode(reports.single.body)['items'], [{'id': 9, 'placement': 'list_inline'}]);
    });

    testWidgets('slots rotate every 20 seconds, and a refresh does not jump the ad in front', (tester) async {
      served = _config({'home_top': [_ad(1), _ad(2)]});
      await boot(tester, const SizedBox());
      ads.start();
      final first = ads.adAt(AdPlacement.homeTop, 0)!.id;
      await ads.refresh();
      expect(ads.adAt(AdPlacement.homeTop, 0)!.id, first);
      await tester.pump(AdsController.rotateEvery);
      expect(ads.adAt(AdPlacement.homeTop, 0)!.id, isNot(first));
      ads.dispose();
    });

    testWidgets('the pop-up is due at once, then waits its interval', (tester) async {
      served = _config({'popup': [_ad(5), _ad(6)]}, popup: {'every_seconds': 600, 'close_after_seconds': 2});
      await boot(tester, const SizedBox());
      expect(ads.popupDueIn, Duration.zero);
      expect(ads.popupCloseAfter, const Duration(seconds: 2));
      final first = ads.pickPopup()!.id;
      ads.markPopupShown();
      expect(ads.popupDueIn!.inMinutes, inInclusiveRange(9, 10));
      expect(ads.pickPopup()!.id, isNot(first));
      served = _config({});
      await ads.refresh();
      expect(ads.popupDueIn, isNull);
    });
  });
}
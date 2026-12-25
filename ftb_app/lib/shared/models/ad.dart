import 'json_utils.dart';

/// Ad slot ids — the same on the app, the website and the server
/// (ftb_be/server/ads/placements.ts).
abstract final class AdPlacement {
  static const pageBanner = 'page_banner';
  static const liveMatch = 'live_match';
  static const homeTop = 'home_top';
  static const homeMid = 'home_mid';
  static const matchBelowPlayer = 'match_below_player';
  static const listInline = 'list_inline';
  static const popup = 'popup';
}

/// One of FTB's own ads, as `GET /api/ads` hands it out. The click URL goes
/// through our server, which counts the click and redirects to the advertiser.
class Ad {
  const Ad({
    required this.id,
    required this.title,
    required this.advertiser,
    required this.width,
    required this.height,
    required this.imageUrl,
    required this.clickUrl,
    this.weight = 1,
  });

  final int id;
  final String title;
  final String? advertiser;

  /// The slot's size (320×50, 728×90, 300×250 or 320×480); the image has the same shape.
  final int width;
  final int height;
  final String imageUrl;
  final String clickUrl;

  /// How often a rotating slot picks it: priority normal 1, high 2, max 4.
  final int weight;

  String get label => advertiser == null ? title : '$advertiser: $title';

  factory Ad.fromJson(Map<String, dynamic> j) => Ad(
        id: Json.integer(j['id']),
        title: Json.str(j['title']),
        advertiser: Json.strOrNull(j['advertiser']),
        width: Json.integer(j['width'], 320),
        height: Json.integer(j['height'], 50),
        imageUrl: Json.str(j['image_url']),
        clickUrl: Json.str(j['click_url']),
        weight: Json.integer(j['weight'], 1).clamp(1, 100),
      );
}

/// A slot's size, so an empty slot can show a placeholder of the right shape.
class AdSlotInfo {
  const AdSlotInfo({required this.id, required this.width, required this.height, required this.enabled});

  final String id;
  final int width;
  final int height;
  final bool enabled;

  factory AdSlotInfo.fromJson(Map<String, dynamic> j) => AdSlotInfo(
        id: Json.str(j['id']),
        width: Json.integer(j['width'], 320),
        height: Json.integer(j['height'], 50),
        enabled: Json.boolean(j['enabled']),
      );
}

/// `GET /api/ads?platform=app` — everything the app's slots need in one call.
class AdConfig {
  const AdConfig({
    required this.enabled,
    required this.slots,
    required this.ads,
    this.popupEvery = const Duration(minutes: 10),
    this.popupCloseAfter = const Duration(seconds: 3),
  });

  static const empty = AdConfig(enabled: false, slots: [], ads: {});

  /// False when ads are off, or this viewer's role is ad-free.
  final bool enabled;
  final List<AdSlotInfo> slots;

  /// Per placement, in a weighted-random order. A placement with nothing running is absent.
  final Map<String, List<Ad>> ads;

  /// Time between two pop-ups, counted from when the last one was closed; it
  /// can be closed after [popupCloseAfter].
  final Duration popupEvery;
  final Duration popupCloseAfter;

  factory AdConfig.fromJson(Map<String, dynamic> j) {
    final ads = <String, List<Ad>>{};
    for (final e in Json.map(j['ads']).entries) {
      final list = Json.list(e.value, Ad.fromJson).where((a) => a.id > 0 && a.imageUrl.isNotEmpty && a.clickUrl.isNotEmpty).toList();
      if (list.isNotEmpty) ads[e.key] = list;
    }
    final popup = Json.map(j['popup']);
    return AdConfig(
      enabled: Json.boolean(j['enabled']),
      slots: Json.list(j['placements'], AdSlotInfo.fromJson),
      ads: ads,
      // every_seconds; whole minutes from servers before it.
      popupEvery: Duration(
        seconds: (Json.intOrNull(popup['every_seconds']) ?? Json.integer(popup['every_minutes'], 10) * 60).clamp(5, 86400),
      ),
      popupCloseAfter: Duration(seconds: Json.integer(popup['close_after_seconds'], 3).clamp(0, 15)),
    );
  }
}

import 'dart:math';

import '../../shared/models/models.dart';

/// A shuffled playlist of ads. Each cycle deals every ad as many times as its
/// weight (normal 1, high 2, max 4) in a random order, so over a cycle the
/// shares are exact (a max ad gets four turns to a normal ad's one), nobody
/// waits long, and the order is never predictable. An ad does not come up
/// twice in a row while another can be shown. The website has the same deck
/// (ftb_fe/src/lib/ads.ts).
class AdDeck {
  AdDeck({Random? random, int? last})
      : _random = random ?? Random(),
        _last = last;

  final Random _random;
  int? _last;
  List<int> _cards = [];

  /// The ad dealt last, if any.
  int? get last => _last;

  /// The next ad from [list] that [ok] accepts, or null.
  Ad? draw(List<Ad> list, [bool Function(Ad ad)? ok]) {
    final byId = {for (final a in list) a.id: a};
    _cards.removeWhere((id) => !byId.containsKey(id)); // campaigns that ended meanwhile
    bool usable(int id) => ok == null || ok(byId[id]!);
    for (var fresh = 0; fresh < 2; fresh++) {
      if (_cards.isEmpty) _cards = _deal(list);
      var i = _cards.indexWhere((id) => id != _last && usable(id));
      if (i < 0) i = _cards.indexWhere(usable);
      if (i >= 0) {
        final id = _cards.removeAt(i);
        _last = id;
        return byId[id];
      }
      _cards = []; // nothing usable left in this cycle: deal a new one
    }
    return null;
  }

  List<int> _deal(List<Ad> list) => [
        for (final a in list)
          for (var n = 0; n < max(1, a.weight); n++) a.id,
      ]..shuffle(_random);
}

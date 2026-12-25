import 'package:url_launcher/url_launcher.dart';

/// Opens a link outside the app (the GoalStream website from Me → About).
abstract final class LinkService {
  /// Returns false if nothing on the device could open [url].
  static Future<bool> openExternal(String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null) return false;
    try {
      return await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      return false;
    }
  }
}

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'app.dart';
import 'core/config/app_config.dart';
import 'core/services/crash_reporter.dart';
import 'core/services/local_store.dart';
import 'core/theme/app_theme.dart';
import 'core/update/app_updater.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // Phone UI is portrait; the video player switches to landscape itself.
  await SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  SystemChrome.setSystemUIOverlayStyle(AppTheme.systemOverlay);

  await AppConfig.load();
  // Uncaught errors → Admin → Activity → Crashes (release builds only).
  CrashReporter.install();
  final store = await LocalStore.open();
  // Asks the server for the live build now, so the answer is ready when the splash ends.
  AppUpdater.instance.init(navigatorKey: appNavigatorKey);

  runApp(GoalStreamApp(store: store));
}

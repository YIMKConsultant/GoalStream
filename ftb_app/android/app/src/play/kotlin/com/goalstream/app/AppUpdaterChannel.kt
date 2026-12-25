package com.goalstream.app

import android.app.Activity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

/**
 * The Google Play build's updater channel: deliberately empty.
 *
 * Play installs this build's updates, and its policy forbids an app from
 * installing APKs itself — so the play flavor contains no installer code, no
 * FileProvider and no REQUEST_INSTALL_PACKAGES (src/play/AndroidManifest.xml
 * strips it). The real channel is src/direct/kotlin/.../AppUpdaterChannel.kt,
 * used only by the APK from goalstream.pro/app.
 *
 * Dart never calls these methods in the play build (AppUpdater.fromPlayStore:
 * "Update" opens the Play Store listing); anything that does gets
 * notImplemented instead of a crash.
 */
object AppUpdaterChannel {
    private const val CHANNEL = "com.goalstream/app_updater"

    fun register(activity: Activity, engine: FlutterEngine) {
        MethodChannel(engine.dartExecutor.binaryMessenger, CHANNEL).setMethodCallHandler { _, result ->
            result.notImplemented()
        }
    }
}

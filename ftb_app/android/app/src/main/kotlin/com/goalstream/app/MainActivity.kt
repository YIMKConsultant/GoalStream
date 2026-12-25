package com.goalstream.app

import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // In-app updates: see AppUpdaterChannel.kt.
        AppUpdaterChannel.register(this, flutterEngine)
    }
}

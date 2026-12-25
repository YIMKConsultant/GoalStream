package com.goalstream.app

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.content.FileProvider
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.Executors

/**
 * The native half of in-app updates (lib/core/update/app_updater.dart).
 *
 * All thin wrappers over Android's own APIs:
 *  - updatesDir           the folder downloads go to (app cache, shared via FileProvider)
 *  - signerSha256         the certificates this install is signed with
 *  - canInstall           whether the user allowed this app to install packages
 *  - openInstallSettings  the system page where they allow it
 *  - sha256(path)         the file's SHA-256, computed off the UI thread
 *  - installApk(path)     hand a verified APK to Android's package installer
 *
 * Nothing is installed silently: ACTION_VIEW opens Android's installer, which
 * shows its own confirmation and performs the replacement. The APK is exposed
 * as a content:// URI (Android 7+ refuses file:// across apps), and only
 * files inside cache/updates are accepted.
 */
object AppUpdaterChannel {
    private const val CHANNEL = "com.goalstream/app_updater"
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    private fun updatesDir(activity: Activity): File =
        File(activity.cacheDir, "updates").apply { mkdirs() }.canonicalFile

    /** The file at [path], only if it lives inside the updates folder. */
    private fun updateFile(activity: Activity, path: String?): File? {
        val file = path?.let { File(it).canonicalFile } ?: return null
        val dir = updatesDir(activity)
        return if (file.isFile && file.path.startsWith(dir.path + File.separator)) file else null
    }

    fun register(activity: Activity, engine: FlutterEngine) {
        MethodChannel(engine.dartExecutor.binaryMessenger, CHANNEL).setMethodCallHandler { call, result ->
            when (call.method) {
                "updatesDir" -> result.success(updatesDir(activity).path)

                // SHA-256 of every certificate this install is signed with (its
                // rotation history included). An update signed with a key that is
                // not among them can't be installed over this app.
                "signerSha256" -> {
                    try {
                        val pm = activity.packageManager
                        val certs: Array<Signature>? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                            val info = pm.getPackageInfo(activity.packageName, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo
                            when {
                                info == null -> null
                                info.hasMultipleSigners() -> info.apkContentsSigners
                                else -> info.signingCertificateHistory
                            }
                        } else {
                            @Suppress("DEPRECATION")
                            pm.getPackageInfo(activity.packageName, PackageManager.GET_SIGNATURES).signatures
                        }
                        val digest = MessageDigest.getInstance("SHA-256")
                        result.success(certs.orEmpty().map { sig ->
                            digest.digest(sig.toByteArray()).joinToString("") { "%02x".format(it) }
                        })
                    } catch (e: Exception) {
                        result.success(emptyList<String>())
                    }
                }

                "canInstall" -> result.success(
                    Build.VERSION.SDK_INT < Build.VERSION_CODES.O || activity.packageManager.canRequestPackageInstalls()
                )

                "openInstallSettings" -> {
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            activity.startActivity(
                                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))
                            )
                        }
                        result.success(null)
                    } catch (e: Exception) {
                        result.error("NO_SETTINGS", e.message ?: "Could not open the settings page", null)
                    }
                }

                "sha256" -> {
                    val file = updateFile(activity, call.argument<String>("path"))
                    if (file == null) {
                        result.error("BAD_PATH", "The update file is missing", null)
                        return@setMethodCallHandler
                    }
                    io.execute {
                        try {
                            val digest = MessageDigest.getInstance("SHA-256")
                            file.inputStream().use { input ->
                                val buffer = ByteArray(256 * 1024)
                                while (true) {
                                    val n = input.read(buffer)
                                    if (n < 0) break
                                    digest.update(buffer, 0, n)
                                }
                            }
                            val hex = digest.digest().joinToString("") { "%02x".format(it) }
                            main.post { result.success(hex) }
                        } catch (e: Exception) {
                            main.post { result.error("READ_FAILED", e.message ?: "Could not read the update", null) }
                        }
                    }
                }

                "installApk" -> {
                    val file = updateFile(activity, call.argument<String>("path"))
                    if (file == null) {
                        result.error("BAD_PATH", "The update file is missing or outside the update folder", null)
                        return@setMethodCallHandler
                    }
                    try {
                        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.updates.fileprovider", file)
                        val intent = Intent(Intent.ACTION_VIEW).apply {
                            setDataAndType(uri, "application/vnd.android.package-archive")
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        activity.startActivity(intent)
                        result.success(true)
                    } catch (e: Exception) {
                        result.error("INSTALL_FAILED", e.message ?: "Could not start the installer", null)
                    }
                }

                else -> result.notImplemented()
            }
        }
    }
}

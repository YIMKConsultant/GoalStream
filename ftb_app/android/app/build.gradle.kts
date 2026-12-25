import java.util.Properties

plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// ---------------------------------------------------------------------------
// Version code. Android installs an update only when its version code is
// higher than the installed app's, and the admin console refuses an upload
// that is not higher than the latest release. So the code is never typed by
// hand: it is worked out from the version name in pubspec.yaml, which every
// release changes anyway.
//
//   1.1.0 -> 10100      1.2.3 -> 10203      2.0.0 -> 20000
//
// Minor and patch are capped at 99 so a higher name always means a higher
// code. (The "+n" after the name in pubspec.yaml is ignored on Android.)
// ---------------------------------------------------------------------------
fun versionCodeFor(versionName: String): Int {
    val parts = versionName.substringBefore('+').substringBefore('-').split('.')
    val numbers = parts.map { it.toIntOrNull() }
    if (parts.size != 3 || numbers.any { it == null }) {
        throw GradleException("pubspec.yaml version must look like 1.2.3 (got '$versionName').")
    }
    val (major, minor, patch) = numbers.map { it!! }
    if (minor !in 0..99 || patch !in 0..99) {
        throw GradleException("pubspec.yaml version $versionName: minor and patch must each be 0-99.")
    }
    return major * 10000 + minor * 100 + patch
}

// ---------------------------------------------------------------------------
// Signing. Android only installs an update signed with the SAME key as the
// app already on the phone — any other key fails with "App not installed",
// and the admin console refuses such an upload.
//
// With android/key.properties (git-ignored, see README → Release signing) the
// release build is signed with your release keystore. Without it a release
// build stops (see the task check below); debug builds use the debug key.
// For Google Play this is the UPLOAD key — Play App Signing re-signs with the
// app signing key Google keeps. Back up the keystore and its passwords in the
// team vault: a lost key means the APK channel can never be updated again.
// ---------------------------------------------------------------------------
val keystoreProperties = Properties()
val keystorePropertiesFile = rootProject.file("key.properties")
val hasReleaseKeystore = keystorePropertiesFile.exists()
if (hasReleaseKeystore) {
    keystorePropertiesFile.inputStream().use { keystoreProperties.load(it) }
}

android {
    namespace = "com.goalstream.app"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "com.goalstream.app"
        // video_player / url_launcher / shared_preferences need API 24+.
        minSdk = maxOf(flutter.minSdkVersion, 24)
        targetSdk = flutter.targetSdkVersion
        versionCode = versionCodeFor(flutter.versionName)
        versionName = flutter.versionName
    }

    // Two release channels from one code base, same package name and version:
    //
    //   play    Google Play (flutter build appbundle --flavor play). No
    //           REQUEST_INSTALL_PACKAGES, no self-updater: Play installs updates.
    //   direct  The APK on goalstream.pro/app (flutter build apk --flavor direct),
    //           with the in-app updater (src/direct/AndroidManifest.xml).
    //
    // Dart reads the channel from `appFlavor` (core/update/app_updater.dart).
    flavorDimensions += "store"
    productFlavors {
        create("play") { dimension = "store" }
        create("direct") { dimension = "store" }
    }

    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                storeFile = rootProject.file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            // A store or public build is only ever signed with the release key
            // (the check below stops the build without it). No debuggable flag,
            // R8 shrinks and obfuscates the code and drops unused resources (AND-06).
            signingConfig = if (hasReleaseKeystore) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
            isDebuggable = false
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // Native symbols for readable native crash stacks in Play Console (Android vitals).
            ndk { debugSymbolLevel = "SYMBOL_TABLE" }
        }
    }
}

// ---------------------------------------------------------------------------
// Google Play guards. Play rejects this app if its bundle declares
// REQUEST_INSTALL_PACKAGES, which a library can add without anyone noticing.
//
//  1. Every play build checks its merged manifest (what actually ships) and
//     stops if the permission is in it — src/play/AndroidManifest.xml strips
//     it, this proves it worked.
//  2. The direct flavor is never built as an .aab: it carries the permission
//     on purpose (its self-updater), and an .aab exists only to go to Play.
//     Play bundles come from: flutter build appbundle --flavor play
// ---------------------------------------------------------------------------
val installPermission = Regex("""<uses-permission(-sdk-23)?\b[^>]*android\.permission\.REQUEST_INSTALL_PACKAGES""")

tasks.configureEach {
    if (Regex("""process(Play)(Debug|Profile|Release)MainManifest""").matches(name)) {
        doLast {
            val manifests = outputs.files.asFileTree.matching { include("**/AndroidManifest.xml") }.files
            val bad = manifests.filter { installPermission.containsMatchIn(it.readText()) }
            if (bad.isNotEmpty()) {
                throw GradleException(
                    "The Google Play build declares android.permission.REQUEST_INSTALL_PACKAGES, which Play rejects.\n" +
                        "A library added it. Check src/play/AndroidManifest.xml, and the Merged Manifest tab in Android Studio:\n" +
                        bad.joinToString("\n") { "  " + it.path },
                )
            }
            if (manifests.isEmpty()) logger.warn("verifyNoInstallPermission: no merged manifest found for $name")
            else logger.lifecycle("verifyNoInstallPermission: $name has no REQUEST_INSTALL_PACKAGES ✓")
        }
    }
    if (name.startsWith("bundleDirect")) {
        doFirst {
            throw GradleException(
                "The direct flavor is the self-updating APK (it has REQUEST_INSTALL_PACKAGES) and must never go to Google Play.\n" +
                    "For Play run:   flutter build appbundle --flavor play\n" +
                    "For the APK run: flutter build apk --flavor direct",
            )
        }
    }
}

tasks.configureEach {
    // Any release build (APK or bundle, either flavor) needs the release keystore.
    // Signing with this computer's debug key would make every later update
    // fail to install, so the build stops instead of warning.
    if (name.startsWith("assemble") && name.endsWith("Release") || name.startsWith("bundle") && name.endsWith("Release")) {
        doFirst {
            if (!hasReleaseKeystore) {
                throw GradleException("No android/key.properties: release builds must be signed with the GoalStream release key. See README → Release signing.")
            }
            if (!rootProject.file(keystoreProperties.getProperty("storeFile")).exists()) {
                throw GradleException("Release keystore not found (storeFile in android/key.properties). See README → Release signing.")
            }
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

flutter {
    source = "../.."
}

dependencies {
    // FileProvider, for handing a downloaded update to the package installer.
    implementation("androidx.core:core:1.13.1")
}

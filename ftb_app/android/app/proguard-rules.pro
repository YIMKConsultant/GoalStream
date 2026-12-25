# R8 rules for the GoalStream release build. Flutter's own rules (io.flutter.**)
# are added by the Flutter Gradle plugin; plugins ship theirs in their AARs.

# The in-app updater channel is looked up by name from Dart (MethodChannel).
-keep class com.goalstream.app.AppUpdaterChannel { *; }

# flutter_secure_storage: Keystore-backed ciphers are created reflectively.
-keep class com.it_nomads.fluttersecurestorage.** { *; }

# Play Core is referenced by the Flutter embedding for deferred components,
# which this app does not use.
-dontwarn com.google.android.play.core.**

# Readable crash stacks: keep file names and line numbers (mapping.txt maps
# the obfuscated names back; upload it with each Play release).
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

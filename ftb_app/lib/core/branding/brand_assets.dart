/// The ONLY place that knows where the branding files live.
///
/// To rebrand: replace the files in `assets/branding/` (keep the names), or
/// point these constants at new files. Bundled images are 1024 px copies of
/// the masters in `branding_source/` (not bundled; also the launcher-icon source). Every logo in the app — app bar,
/// sign-in, About — goes through [AppLogo], which reads from here; the launch
/// splash plays [splashVideo].
abstract final class BrandAssets {
  static const String appName = 'GoalStream';
  static const String tagline = 'Live football. Anytime. Anywhere.';

  /// Ball + trail + goal, no text. Used in bars and small spaces.
  static const String mark = 'assets/branding/goalstream_mark.png';

  /// Mark with the wordmark and tagline underneath. Used on splash & sign-in.
  static const String lockup = 'assets/branding/goalstream_logo.png';

  /// Launch video (portrait 1080×1920, 9:16) played as the splash screen.
  static const String splashVideo = 'assets/branding/goalstream.mp4';

  /// First frame of [splashVideo], shown instantly while the video loads so
  /// there is never a black flash.
  static const String splashPoster = 'assets/branding/splash_poster.jpg';

  /// Width / height of [splashVideo].
  static const double splashAspect = 1080 / 1920;

  /// Background sound under the splash. Any .mp3 / .m4a / .wav works (list
  /// it under `assets:` in pubspec.yaml) — '' plays nothing. It fades out
  /// when the splash ends, plays on the media volume, and people can turn it
  /// off in Me → Launch sound.
  static const String splashMusic = 'assets/intro2.mp3';

  /// 0–1 of the phone's media volume. Full: the file's own level is the
  /// loudness (normalise the file itself if it sounds quiet).
  static const double splashMusicVolume = 1.0;

  /// Also play the splash video's own soundtrack (on top of [splashMusic]).
  static const bool splashVideoSound = false;

  /// Wordmark halves: "Goal" in white, "Stream" in the trail gradient.
  static const String wordmarkLead = 'Goal';
  static const String wordmarkAccent = 'Stream';
}

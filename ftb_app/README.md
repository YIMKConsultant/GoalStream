# GoalStream — mobile app (Flutter)

This is the user side of GoalStream as a native app for Android and iOS. It has live scores, fixtures for every league, and live match streams. Admin features are not included. Admins still see app users in the web console: see [Admin tracking](#admin-tracking).

This is a normal, standalone Flutter project. It doesn't depend on the folder it sits in, so you can move `ftb_app/` into its own repository without changing anything.

---

## 1. Run it

**Requirements:** the Flutter SDK (stable, 3.38 or newer; `flutter --version`), the Android SDK or Android Studio, and a device or emulator.

```bash
cd ftb_app
flutter pub get
flutter run                  # picks the connected device / running emulator
```

The app talks to the GoalStream backend (`npm run dev` in `ftb_be`), so start that first.

| You run the app on… | Set `API_BASE_URL` in `.env` to |
|---|---|
| Android emulator | `http://10.0.2.2:3000` (the default; this is your PC's localhost) |
| iOS simulator | `http://localhost:3000` |
| A real phone on your Wi-Fi | `http://<your PC's LAN IP>:3000`, for example `http://192.168.1.20:3000` |

> On Windows, the firewall may block a phone from reaching port 3000. Allow Node.js on private networks when Windows asks.

---

## 2. Point the app at the backend (`.env`)

The app reads one file, `.env` (bundled into the app). It is read in exactly
one place, `lib/core/config/app_config.dart`; no URL appears anywhere else.
`.env.example` documents every key.

```
API_BASE_URL=http://172.12.0.78:3000     # the backend (ftb_be), port 3000
SOCKET_URL=                              # live feed; empty = API_BASE_URL
WEBSITE_URL=http://172.12.0.78:5173      # the website (ftb_fe), Me → About
REQUEST_TIMEOUT_SECONDS=20
```

| Where the app runs | `API_BASE_URL` |
|---|---|
| Real phone on your Wi-Fi | `http://<your PC's Wi-Fi IP>:3000` (`ipconfig` → Wi-Fi → IPv4) |
| Android emulator | `http://10.0.2.2:3000` |
| Production | `https://api.your-domain.com` (your VPS) |

After changing `.env`, rebuild (see the build commands below) or restart `flutter run` —
hot reload does not pick it up, because the file is bundled as an asset.

---

## 3. Build: two release channels

The app ships two ways from one code base, with the same package name and version:

| Channel | Command | Output |
|---|---|---|
| **Google Play** | `flutter build appbundle --release --flavor play` | `build/app/outputs/bundle/playRelease/app-play-release.aab` |
| **Website APK** (goalstream.pro/app) | `flutter build apk --release --flavor direct` | `build/app/outputs/flutter-apk/app-direct-release.apk` |

Always pass `--flavor`. The differences:

- **play** has no `REQUEST_INSTALL_PACKAGES` and no APK-installer code, because Google Play rejects a sports app that has them. `src/play/AndroidManifest.xml` strips the permission even if a plugin adds it, and the build **stops** if it is still in the merged manifest. Its update prompt opens the Play Store listing.
- **direct** has the permission and the in-app updater (`src/direct`). The build refuses to make an `.aab` of it, so it can never go to Play by mistake.

Install on a connected phone with `flutter install --flavor direct`, or copy the APK to the phone and open it.

### Publishing to Google Play

1. Raise `version:` in `pubspec.yaml` (e.g. `1.1.2` → `1.1.3`). The versionCode is worked out from it (`1.1.3` → `10103`, see `android/app/build.gradle.kts`). It must be higher than every versionCode already uploaded to Play Console, on any track.
2. `flutter build appbundle --release --flavor play`
3. Upload `app-play-release.aab` in Play Console. The R8 mapping and native debug symbols are inside the bundle, so crash reports are readable without uploading them separately.
4. Publish the same version to the website channel too (below), so both channels agree on what "latest" is.

Never upload anything from `build/app/outputs/bundle/release/`. That is an old build from before the flavors existed, and it contains `REQUEST_INSTALL_PACKAGES`. Run `flutter clean` to remove it.

### Publishing an update to the website APK (in-app updates)

APK installs update themselves from the admin console.

1. Raise `version:` in `pubspec.yaml`, as above.
2. `flutter build apk --release --flavor direct`
3. On the website: **Admin → App → Publish a new version**, drop in `build/app/outputs/flutter-apk/app-direct-release.apk`. The server reads the version, package and signing key out of the APK and tells you whether phones will accept it.
4. Add "What's new" notes, choose whether it goes live now, and — for a security fix or a breaking change — set a **minimum supported build** or **Force update**. Press **Publish**.

On their next launch, phones get **Update now / Later** (or, when required, a prompt that can't be dismissed), download the APK, check its SHA-256 and open Android's installer. A bad release is rolled back from the version history in one click. The website's **/app** page always offers the live build.

**Play users see these prompts too.** For them "Update" opens the Play Store. So set **minimum supported build** or **Force update** only after that version is live on Google Play, or Play users are blocked with no update to install.

Use the one universal APK for in-app updates (not `--split-per-abi`): each update must fit every phone.

### Release signing

**GoalStream is signed with its release key** since 1.1.1: `android/goalstream-release.jks`, with its passwords in `android/key.properties` (both git-ignored; a copy is in `Documents/GoalStream-signing-backup`). Every future build must use this key — keep both files in a password manager and an offline copy. On a new computer, copy them into `android/` and build as usual.

Android installs an update **only if it is signed with the same key** as the app already on the phone; the admin console refuses any upload signed with a different key.

- **Without setup**, release builds are signed with this computer's debug key (`%USERPROFILE%\.android\debug.keystore`). That works for updates only while every release is built on this computer — back that file up.
- **With a release key** (recommended before you publish widely):
  ```bash
  keytool -genkeypair -v -keystore android/goalstream-release.jks -alias goalstream -keyalg RSA -keysize 2048 -validity 10000
  ```
  then create `android/key.properties` (git-ignored):
  ```properties
  storeFile=goalstream-release.jks
  storePassword=…
  keyAlias=goalstream
  keyPassword=…
  ```
  **Keep the keystore and passwords safe** (password manager + an offline copy): if they're lost, no phone can be updated in place again.

  Switching an app that's already out from the debug key to a release key changes the key, so phones that have the debug-signed build can't update in place: the console will refuse it unless you tick *Override signing-key checks*, and those users must uninstall and reinstall once. Switch before you hand the app out widely.

### iOS (later, on a Mac)

The code is plain cross-platform Flutter with no Android-only hacks. On a Mac with Xcode:

```bash
flutter pub get
cd ios && pod install && cd ..      # flutter build does this for you too
flutter build ios                   # or open ios/Runner.xcworkspace in Xcode
```

Set your Team under Signing & Capabilities in Xcode. The bundle id is `com.goalstream.app`; you can change it in Xcode and in `android/app/build.gradle.kts`.

---

## 4. Project structure

```
lib/
  main.dart                 boot: orientation, .env, storage, runApp
  app.dart                  providers, theme, navigation, splash → shell
  core/
    config/app_config.dart  the only reader of .env
    branding/brand_assets.dart  the only place that knows the logo paths
    theme/                  design tokens: app_colors, app_spacing (spacing, radii, sizes, motion),
                            app_typography, gs_theme (ThemeExtension), app_theme (ThemeData)
    network/                api_client (HTTP + client tagging), goalstream_api (endpoints)
    update/                 in-app updates: app_updater (check, download, verify, install), update_dialog
    services/               feed socket, local storage, presence tracker, links
    routing/                route names, router, typed navigation helpers
    utils/                  date formatting, fixture grouping and sorting
  shared/
    models/                 Fixture (match), League, Team, StreamLink, ApiStatus, User, …
    widgets/                reusable components: one widget per file
  features/
    shell/  home/  live/  upcoming/  leagues/  match/  player/
    teams/  favorites/  search/  auth/  profile/  splash/  feed/
```

**Changing the look.** Edit `lib/core/theme/`. Colours are in `app_colors.dart`, sizes and spacing in `app_spacing.dart`, and fonts in `app_typography.dart`. Widgets read everything through `context.gs`, so there are no colours or font sizes hard-coded inside widgets.

**Changing the logo.** Replace the files in `assets/branding/` and keep the same names:

- `goalstream_mark.png`: the ball, trail and goal, used in bars
- `goalstream_logo.png`: the stacked logo with tagline, used on splash and sign-in
- `app_icon.png`: square, 1024×1024, used for launcher icons
- `assets/intro2.mp3`: the background sound under the launch splash. To use another file, add it to `assets:` in `pubspec.yaml` and point `BrandAssets.splashMusic` at it. It plays on the media volume, fades out when the splash ends, and people can switch it off in **Me → Launch sound**.

Every in-app logo goes through the `AppLogo` widget, which reads `BrandAssets`. To regenerate the launcher icons from the new `app_icon.png`:

```bash
dart pub global activate flutter_launcher_icons
dart pub global run flutter_launcher_icons -f flutter_launcher_icons.yaml
```

---

## 5. What's in the app

- **Home:** greeting and search, the featured match, live matches you can play inline, the next kickoff in each competition, featured matches, and recent results.
- **Live:** matches in play (watchable inline) and everything kicking off later today.
- **Upcoming:** every fixture grouped by day, then by league. League chips and a text filter narrow it down, and the day headers stay pinned while you scroll.
- **Leagues:** every competition with its live and upcoming counts. A league page has **All / Upcoming / Results** tabs, and you can swipe between them.
- **Match:** scoreboard, venue and referee, and the HLS player. The player has a server picker, fullscreen (landscape), mute, auto-recovery when a stream stalls, keeps the screen awake while playing, and plays entirely in the app. Pressing play uses one of the viewer's **daily matches** (see [Daily watch limits](#daily-watch-limits)). Events, Stats, Lineups and H2H appear when the feed has them.
- **Teams:** every club, with its live, upcoming and past fixtures.
- **Favorites:** starred matches, kept on the device and synced with the account when signed in, so the same stars show on the website.
- **Search:** matches, teams and leagues, searched as you type.
- **Accounts:**
  - **Sign-up:** confirmed by a 6-digit code emailed to the user. It's valid for 2 minutes, with a countdown and a Resend button; an email that's already used is refused.
  - **Forgot password:** email → code → new password, typed twice.
  - These flows are the same as on the website.
- **Me:** sign in or sign up, your role and how many matches you have left today, change password, sign out, launch sound on/off, **Check for updates**, and About (website link, version and build). No server or feed internals are shown to users.
- **Updates:** on every launch the app asks the server for the live build and offers it (see [Publishing an update](#publishing-an-update-in-app-updates)).
- **Everywhere:** pull to refresh, live updates pushed over Socket.IO (no polling), swipe between the five tabs, and a friendly banner when the app can't connect. There is no sharing and no "open externally": matches are watched inside the app.

---

## Daily watch limits

These are the same rules as the website, enforced by the backend:

- **How viewers are counted.** Guests are counted per IP. Accounts are counted per user, across the website and the app.
- **Where the limits are set.** The admin sets them for each role (guest, user, superuser) on the website at **Admin → Limits**, and can give one account a personal limit. Admins are unlimited.
- **When the limit is reached.** Pressing play shows **Daily limit reached**, with the time it resets. Guests are also offered sign-up.

The app never receives stream links until the server allows it (`GET /api/matches/:id/streams`).

## Admin tracking

The app shows up in the admin console's **Overview → Right now** section in the same way as the website:

- It holds the same Socket.IO connection and reports the screen it's on as the same path the website uses (`/`, `/live`, `/match/<id>`, …). App users therefore count towards **Online**, and towards **Watching** while they're on a match.
- It tags itself as the mobile client: the socket connects with `?client=mobile`, and HTTP calls carry `X-GoalStream-Client: mobile` and a `GoalStream-Mobile/<version>` User-Agent.
- The backend (`ftb_be/server/presence.ts`) counts mobile and web visitors separately. The Overview shows a **Mobile app** tile (with how many are watching in the app) and a **Website** tile, and each row in the visitor table has an **app** or **app + web** badge.
- The app disconnects while it's in the background, so the counts reflect people actually using it.

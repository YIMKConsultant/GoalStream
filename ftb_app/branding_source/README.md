# Branding masters

Full-resolution originals (6250 px). They are NOT bundled into the app — the
app ships 1024 px copies in `assets/branding/`, which is already more than 3×
the largest size a logo is drawn at, and keeps the download small (AND-22) and
the memory low (a 6250 px PNG needs ~117 MB of RAM to decode).

- `app_icon.png` — 1024+ px master launcher icon, source for
  `flutter_launcher_icons.yaml` (BR-11)
- `goalstream_mark.png` — ball + trail + goal, transparent
- `goalstream_logo.png` — mark with wordmark and tagline

After changing a master, regenerate the bundled copy at 1024 px wide (and the
launcher icons with `dart pub global run flutter_launcher_icons`).

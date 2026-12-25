# GoalStream — Google Play submission pack

Ready-to-paste answers for Play Console, worked out from the code as of
29 October 2026 (checklist GP-03…GP-25, PRIV-14, ADS-04). Anything marked
**OWNER** needs a decision or a fact only the owner has. Re-check every answer
if the app's code changes (Regression rule).

## Store listing (GP-03, GP-15)

- **App name** (≤ 30): `GoalStream: Live Football` (25)
- **Short description** (≤ 80): `Live football scores, fixtures and results, with highlights and news.` (70)
- **Full description** (≤ 4000):

> Follow football as it happens. GoalStream shows live scores and match minutes, today's fixtures in your own time zone, and full-time results from competitions around the world.
>
> • Live now — every match in play, grouped by competition
> • Fixtures — upcoming matches by day, with kickoff in your time zone
> • Leagues and teams — browse competitions and clubs
> • Favourites — star matches; with a free account they sync with goalstream.pro
> • Highlights — official highlight videos from competitions' and broadcasters' channels, where they are available in your country
> • News — headlines from established football outlets, each credited and linked to the full story
>
> GoalStream is free. A free account lets you watch more each day and keep your favourites on the website too. You can delete your account at any time in the app (Me → Delete account) or at goalstream.pro/delete-account.
>
> GoalStream is independent and is not affiliated with any league, club or broadcaster. Team names and badges belong to their owners.

  Do not add "all matches live", "HD", "every league" or similar — the listing must not claim more than the licences cover (RIGHT-08, Gate 8). **OWNER**: if streams stay in the Play build, the description must only mention what is licensed (see the report, section "Decision needed").

- **Category**: Sports. **Tags**: Football, Live scores.
- **Contact email**: support@goalstream.pro · **Website**: https://goalstream.pro · **Privacy policy**: https://goalstream.pro/privacy (GP-06)
- **Graphics (GP-04)**: icon 512×512 (from `ftb_app/branding_source/app_icon.png`); feature graphic 1024×500 (**OWNER/designer**); 4–8 phone screenshots — the Android screenshots in this evidence pack are taken from the real app (01, 03, 07, 08 are suitable; show only licensed content, GP-05).

## App content

| Form | Answer | Why (from the code) |
|---|---|---|
| Privacy policy | https://goalstream.pro/privacy | covers app + website |
| App access (GP-12) | "Some functionality is restricted" → give a reviewer account | Sign-in gives a higher daily viewing allowance. **OWNER**: create `play_reviewer` on PRODUCTION (role superuser so the allowance never runs out) and paste its username/password with the steps: *Me → Sign in*. |
| Ads (GP-09) | **Yes, contains ads** | GoalStream shows its own (house) ads: banners and a pop-up (`server/ads`, `AdSlot`, `AdPopup`). No ad network SDK. |
| Content rating (GP-07) | IARC questionnaire: Reference/News/Sports; no violence, no gambling, no user-to-user chat; "user-generated content": No (support messages are private to the team) | Expected result: Everyone / PEGI 3 |
| Target audience (GP-08) | 16+ (and 18+) only; **not** designed for children | Terms require 16+ for accounts |
| News app (GP-13) | **No** — GoalStream aggregates headlines with links; it is not a news publisher | |
| Government / financial / health apps | No / No / No | |
| Data safety (GP-10) | see below | |
| Account deletion (GP-11) | In-app: yes (Me → Delete account). Web link: **https://goalstream.pro/delete-account** | `POST /api/me/delete` |
| Permissions declarations (GP-14) | None needed: the Play build has INTERNET, ACCESS_NETWORK_STATE and WAKE_LOCK (normal permissions) only — no foreground service, exact alarm, full-screen intent, photos/videos or install-packages | verified with `aapt dump permissions` on the release build (evidence log) |
| Advertising ID | Not used (no ad SDK). Answer "No" to the Advertising ID declaration. | ADS-04 |

## Data safety form (GP-10, PRIV-14)

**Does your app collect or share any of the required user data types?** Yes.
**Is all of the user data collected by your app encrypted in transit?** Yes (release build allows HTTPS only).
**Do you provide a way for users to request that their data is deleted?** Yes (in-app and web URL above).

Data **shared** with third parties: **none** for advertising or analytics. (Playing a highlight loads YouTube's player and playing a stream connects to the stream provider — Google treats a user-initiated connection to a third party chosen by the user as not "sharing", but **OWNER/legal** should confirm.)

| Data type | Collected | Optional? | Purposes | Notes |
|---|---|---|---|---|
| Personal info → Email address | Yes | Optional (only with an account) | Account management | sign-up, sign-in codes, account emails |
| Personal info → User IDs | Yes | Optional | Account management | username |
| App activity → App interactions | Yes | Required | App functionality, Fraud prevention/security | streams opened + minutes (daily allowance), favourites |
| App activity → Other user-generated content | Yes | Optional | Account management (support) | support messages |
| App info and performance → Crash logs | Yes | Required | Analytics (app stability) | anonymous, scrubbed (`/api/crash`) |
| Device or other IDs | No | | | no advertising ID, no Android ID |
| Location → Approximate location | **Yes** | Required | App functionality | derived from IP (ip-api.com) to offer only highlights allowed in the country; Google counts IP-derived location as approximate location |
| Financial info, contacts, photos, files, health, messages, calendar, audio | No | | | |

Data is **not** processed ephemerally only (it is stored). Retention matches the Privacy Policy (security log and viewing records 90 days; crash reports 30 days).

## Releases (GP-16 … GP-23)

1. Internal testing: upload `app-play-release.aab` (tag build), add ≥ 5 testers on different phones (GP-17).
2. If the developer account is a **new personal account**: closed testing with ≥ 12 testers for 14 days before production access (GP-02, check the current rule in Console).
3. Read the pre-launch report; fix or accept every crash/accessibility warning in writing (GP-18).
4. Production: **Managed publishing ON** (GP-22), staged rollout 5 % → 20 % → 50 % → 100 % (GP-21, see LAUNCH_RUNBOOK.md).
5. App signing: enrol in **Play App Signing**. The upload key is `goalstream-release.jks` (SHA-256 below). After enrolment, copy the **app signing key** SHA-256 from Console → Setup → App signing into `ftb_fe/public/.well-known/assetlinks.json` next to the upload key and redeploy the website (GP-24).

   Upload key SHA-256: `B3:ED:74:26:75:D9:1E:EC:52:22:4F:E6:14:91:DD:B9:9E:97:1B:DB:70:AD:63:75:B9:29:08:B1:BE:67:45:65`

6. Release notes ("What's new", GP-20) for 1.1.0:

> • Delete your account from Me → Delete account
> • Privacy Policy, Terms and licences in Me → About
> • Live scores now use much less mobile data
> • Highlights play reliably again
> • Security and stability improvements

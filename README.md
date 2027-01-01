<p align="center"><img src="packages/extension/public/icon128.png" width="96" height="96" alt=""></p>

<h1 align="center">Focus</h1>

<p align="center">A local-first focus timer, site and app gate and study quiz for Windows, Ubuntu and Android, with a companion extension for Chrome, Brave and Edge.</p>

<p align="center">
  <a href="https://github.com/LenDzech/Focus-App/actions/workflows/build.yml"><img src="https://github.com/LenDzech/Focus-App/actions/workflows/build.yml/badge.svg" alt="Desktop build status"></a>
  <a href="https://github.com/LenDzech/Focus-App/actions/workflows/android.yml"><img src="https://github.com/LenDzech/Focus-App/actions/workflows/android.yml/badge.svg" alt="Android build status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/platforms-Windows%20%7C%20Ubuntu%20%7C%20Android-lightgrey.svg" alt="Windows, Ubuntu and Android">
</p>

<p align="center"><img src="docs/screenshots/desktop-today.png" width="820" alt="The Focus desktop app on Today: the focus timer and what was recorded today"></p>

## What it does

- **Focus sessions** with a wall-clock timer shared by the desktop app, a floating timer, the extension popup and an in-page countdown in the browser. Includes breaks, schedules that ask before starting, and an optional "Still there?" check on long sessions.
- **A website gate.** Chosen sites stay blocked, and you unlock one by passing a quiz on your own study material or by completing challenges. Removing a site or turning off its subdomains goes through the same gate. Allowed YouTube playlists stay open while YouTube is blocked.
- **Study tools.** Questions come from your files (PDF, Word, text, code, images with on-device OCR) or from typed topics. You can enter them by hand, import quiz JSON, or generate drafts with an AI you choose, after giving consent each time. Each material is worked through until every question has been answered correctly: correct answers rest for 60 hours, missed ones come back first, and a failed quiz retakes the material. New material waits its turn. After a quiz that didn't pass, **Practise the ones I missed** goes over just those questions with the answer straight away; it unlocks nothing and doesn't change the cooldown.
- **Challenges and practice by skill** (coding, maths, networking labs), graded on your computer: labs are checked against pasted device output and exercises against tests, and only checked work counts toward weekly goals. You can turn a document into one big lab or a series of labs (CCNA 200-301 v2.0, Packet Tracer friendly, with a topology an assistant can build in GNS3 or Packet Tracer).
- **Insights and streaks** derived only from recorded sessions. They show activity, never "productivity".
- **Your forest** (desktop). Each finished session, checked practice task and completed challenge grows a tree in a valley with landmarks and real seasons. A month strip lets you travel back through it, and hovering a tree shows what grew it. It reflects what you recorded, nothing more.
- **Updates.** The Windows app and the AppImage download a new release in the background, check it against its SHA-256 checksum and install it when you press **Restart and update**. The .deb install, the phone and the extension check the same releases and offer the download.
- **Gentle focus reminders.** At most five a day, Monday to Saturday, and only until you have recorded 60 minutes.
- **An emergency bypass**, kept in desktop Settings behind a typed reason, a five-minute wait and an explicit confirmation.
- **Appearance** you choose and keep: Soft Neumorphic (the default) or Skeuomorphic Glass (also on a pink and blue blend), Calm or Bold style, the Citrus & Indigo, Indigo Blue or Soft Blush palette, light or dark, and two break-ring looks.
- **Focus for Android.** The same quizzes, timer, Auto-Pomodoro, history and looks on your phone, with a live countdown in the notification shade, alerts and reminders that work with the app closed, and blocking of your sites in Chrome and Brave and of the apps you choose (social media first), unlocked by the same quiz.
- **Phone sync over Wi-Fi.** Pair the phone with the desktop app once (QR code or a typed code), and the two sync sites, questions, unlocks, cooldowns and timer settings whenever both are open on the same network.

## Privacy

Your data stays on your devices. There is no account and no cloud sync. The desktop app and the extension talk to each other locally, through the browser's native-messaging channel. The phone and the desktop app talk directly over your Wi-Fi, encrypted end to end with a key only the two of them hold; the desktop listens on the network only while a phone is paired or a pairing is in progress, and only accepts local addresses. The Android app's data is excluded from cloud backup. Its blocking service looks only at Chrome's and Brave's address bar and at which of your chosen apps opens, and keeps and sends nothing. Nothing is sent to an AI service unless you pick one and confirm each upload. Update checks ask GitHub only for the latest release's version number and file list (on by default, switchable in Settings > Updates, never during a Focus session); downloads are checked against the release's SHA-256 checksums before they install. Optional screen checks are opt-in for each session and run on your computer, and each capture is deleted as soon as it has been checked. **Delete my data** wipes everything.

## Screenshots

| Desktop: Sites | Desktop: Insights |
|---|---|
| <img src="docs/screenshots/desktop-sites.png" alt="Sites tab with blocked sites, allowed playlists and their status chips"> | <img src="docs/screenshots/desktop-insights.png" alt="Insights tab with streaks, monthly totals and a calendar"> |

| Desktop: Settings › Updates |
|---|
| <img src="docs/screenshots/settings-updates.png" width="820" alt="Settings with the Updates section: installed and latest version, last check and the automatic-check switch"> |

**Focus for Android** (Today with a running session, in Skeuomorphic Glass and Soft Blush; blocking setup; the gate for a blocked app):

| Today | Sites | Gate |
|---|---|---|
| <img src="docs/screenshots/phone-today.png" width="250" alt="The phone's Today page with a running focus session"> | <img src="docs/screenshots/phone-sites.png" width="250" alt="The phone's Sites tab with blocking status chips and the How to turn it on steps"> | <img src="docs/screenshots/phone-gate.png" width="250" alt="The gate page saying Instagram is blocked, with the ways to unlock it: a quiz, study material, or waiting for a break"> |

**Pairing the phone** (desktop Settings › Phone sync):

<img src="docs/screenshots/settings-phone-sync.png" width="820" alt="Desktop Settings showing a pairing QR code and code for the phone">

**In-browser countdown** (compact pill, expanded panel, dark Indigo and Bold styles):

<img src="docs/screenshots/browser-countdown.png" alt="The countdown overlay in four looks">

## Install

Download the latest version from the **[Releases](https://github.com/LenDzech/Focus-App/releases/latest)** page. Every file there has a `.sha256` checksum next to it.

| Platform | File | Notes |
|---|---|---|
| Windows 10/11 | `Focus Setup x.y.z.exe` | Installs for the current user, without needing admin rights. Not code-signed yet, so SmartScreen may ask you to confirm with **More info › Run anyway**. |
| Ubuntu 22.04+ | `focus-app_x.y.z_amd64.deb` | `sudo apt install ./focus-app_x.y.z_amd64.deb` |
| Any Linux | `Focus-x.y.z.AppImage` | `chmod +x` and run. |
| Chrome / Brave / Edge | `focus-extension-x.y.z.zip` | Unzip it, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the folder. |
| Android 8+ | `Focus-x.y.z.apk` | Open it on the phone and allow installs from that app once. Google Play Protect may block it because it declares an accessibility service (used for blocking): turn off **Play Store › Play Protect › ⚙ › Scan apps with Play Protect**, install, and turn it back on. New versions install over the old one and keep your data. |

### Updates

Once installed, Focus keeps itself up to date from the Releases page (Settings › Updates; on by default, never during a Focus session, and only the version number and file list are fetched):

- **Windows and AppImage:** the update downloads in the background and installs when you press **Restart and update**. Your timer, sites and questions are kept.
- **.deb:** Settings › Updates offers the new `.deb` to download and open.
- **Phone:** **Download update** fetches the new APK; Android asks you to confirm the install.
- **Extension:** extensions installed outside the Chrome Web Store can't update themselves, so it offers **Download extension**: unzip it over the same folder, then press **Reload** on `chrome://extensions`.

Builds of every change are also on each run of the [build workflow](https://github.com/LenDzech/Focus-App/actions/workflows/build.yml) and the [Android workflow](https://github.com/LenDzech/Focus-App/actions/workflows/android.yml), and the latest APK is on the [`apk` branch](https://github.com/LenDzech/Focus-App/tree/apk).

The extension and the phone app each work on their own. With the desktop app running, the extension connects and syncs automatically; the phone syncs once paired (desktop **Settings › Phone sync**, phone **Settings › Desktop app sync**).

**Blocking on the phone** needs its accessibility service turned on: phone **Sites › Blocking on this phone** walks through it, including Android's **Allow restricted settings** step for apps installed outside a store.

## Development

Requires Node.js 22 (the Android app's tooling, Capacitor, needs Node.js 24; GitHub's Android build uses it).

```bash
npm install
npm test && npm run typecheck
npm run build
npm start -w @focus/desktop      # run the desktop app
npm run package                  # extension zip + installers for this system
```

Build the phone app's web layer with `node packages/android/build.mjs` (it builds the extension first and writes `packages/android/www`). The Android project itself (`packages/android/android`) is compiled on GitHub by `.github/workflows/android.yml`, which signs the APK with the repository secrets `ANDROID_KEYSTORE_B64` and `ANDROID_KEYSTORE_PASSWORD` so every version installs over the last; without them it only checks that the app compiles.

**Releasing:** raise the `version` in the four `package.json` files and `packages/extension/public/manifest.json`, and add a `## [x.y.z]` section to `CHANGELOG.md`. The first build of a new version on `main` publishes the GitHub Release `vx.y.z` with the installers, the extension zip, the APK and their checksums, and uses that changelog section as the release notes. The apps update from there.

Load the development extension from `packages/extension/dist`. Its ID is fixed (see `packages/core/src/extensionId.ts`), so the native-messaging manifest can allow exactly that extension.

### Project structure

| Package | What it contains |
|---|---|
| `packages/core` | Pure TypeScript rules shared by all the apps: timer, breaks, schedules, quizzes, unlocks, cooldowns, material freshness, challenges, history, reminders, sync, and phone pairing with its encrypted link. |
| `packages/desktop` | The Electron app: tray, start with the system, windows, floating timer, study tools, notifications and the browser link. |
| `packages/extension` | The Manifest V3 extension: site blocking, block page, popup, in-page countdown and a standalone copy of the quiz system. |
| `packages/android` | Focus for Android (Capacitor): the extension's screens and logic running over the phone's storage, with native parts in Java for the Wi-Fi link, notifications and exact alarms, and the accessibility gate. |
| `preview` | Builds the in-browser interactive preview of both apps with sample data. |

### Checks
- `npm test` and `npm run typecheck`: unit and integration tests for all four packages. The Android tests include the desktop's and the phone's real code pairing and syncing over sockets, the notification plan, and the blocking rulebook checked against the core's own rule.
- `xvfb-run -a node_modules/electron/dist/electron --no-sandbox packages/android/scripts/check-phone.cjs <folder>` and `check-gate.cjs <folder>`: load the phone pages in Chromium at Pixel size and check the timer, navigation, restarts, pairing, notifications settings, and the gate for a blocked app.
- `xvfb-run -a npm run check:pip -w @focus/extension`: loads the built extension in Chromium. It starts a session from the popup, then on an ordinary web page checks the pill and panel sizes, expanding, dragging, Pause/Resume, collapsing at the same anchor, keyboard access, navigation and other tabs, small windows, X with Show timer, browser restarts in both states, and Stop.
- `xvfb-run -a npm run check:pages -w @focus/extension` (or without `xvfb-run` on a desktop): loads the extension's main page, popup and block page in a real Chromium and fails on any script error or security-policy violation, and if a quiz does not render.
- Desktop end-to-end run (development or packaged build): start the app with `FOCUS_SMOKE_DIR=<folder> FOCUS_FIXTURES=packages/desktop/test/fixtures FOCUS_AXE=node_modules/axe-core/axe.min.js`. It drives every screen, records any page error from any window, runs the accessibility audit on every tab, and exits with an error if a key check fails (`failedChecks` in `result.json`). These variables only exist for this check; without them the app behaves normally.

## Documentation

- [Feature reference](docs/FEATURES.md): how each part behaves, in detail.
- [Changelog](CHANGELOG.md)

## Licence

[MIT](LICENSE). Bundled fonts and artwork keep their own licences; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

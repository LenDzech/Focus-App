<p align="center"><img src="packages/extension/public/icon128.png" width="96" height="96" alt=""></p>

<h1 align="center">Focus</h1>

<p align="center">A local-first focus timer, website gate and study quiz for Windows and Ubuntu, with a companion extension for Chrome, Brave and Edge.</p>

<p align="center">
  <a href="https://github.com/__OWNER__/__REPO__/actions/workflows/build.yml"><img src="https://github.com/__OWNER__/__REPO__/actions/workflows/build.yml/badge.svg" alt="Build status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/platforms-Windows%20%7C%20Ubuntu-lightgrey.svg" alt="Windows and Ubuntu">
</p>

<p align="center"><img src="docs/screenshots/quiz-feedback.png" width="820" alt="The Focus desktop app showing a quiz question answered correctly"></p>

## What it does

- **Focus sessions** with a wall-clock timer shared by the desktop app, a floating timer, the extension popup and an in-page countdown in the browser. Includes breaks, schedules that ask before starting, and an optional "Still there?" check on long sessions.
- **A website gate.** Chosen sites stay blocked, and you unlock one by passing a quiz on your own study material or by completing challenges. Removing a site or turning off its subdomains goes through the same gate.
- **Study tools.** Questions come from your files (PDF, Word, text, code, images with on-device OCR) or from typed topics. You can enter them by hand, import quiz JSON, or generate drafts with an AI you choose, after giving consent each time. Each material is worked through until every question has been answered correctly: correct answers rest for 60 hours, missed ones come back first, and a failed quiz retakes the material. New material waits its turn.
- **Challenges and practice sessions** (coding, maths, networking labs), graded on your computer.
- **Insights and streaks** derived only from recorded sessions. They show activity, never "productivity".
- **Gentle focus reminders.** At most five a day, Monday to Saturday, and only until you have recorded 60 minutes.
- **An emergency bypass**, kept in desktop Settings behind a typed reason, a five-minute wait and an explicit confirmation.

## Privacy

Your data stays on your computer. There is no account and no cloud sync. The desktop app and the extension talk to each other locally, through the browser's native-messaging channel. Nothing is sent to an AI service unless you pick one and confirm each upload. Optional screen checks are opt-in for each session and run on your computer, and each capture is deleted as soon as it has been checked. **Delete my data** wipes everything.

## Screenshots

| Desktop: Insights | Desktop: Settings |
|---|---|
| <img src="docs/screenshots/desktop-insights.png" alt="Insights tab with streaks, monthly totals and a calendar"> | <img src="docs/screenshots/settings-bypass-reminders.png" alt="Settings with focus reminders and the emergency bypass confirmation"> |

**In-browser countdown** (compact pill, expanded panel, dark Indigo and Bold styles):

<img src="docs/screenshots/browser-countdown.png" alt="The countdown overlay in four looks">

## Install

Download the latest files from the [Releases](https://github.com/__OWNER__/__REPO__/releases) page.

| Platform | File | Notes |
|---|---|---|
| Windows 10/11 | `Focus Setup x.y.z.exe` | Installs for the current user, without needing admin rights. Not code-signed yet, so SmartScreen may ask you to confirm with **More info › Run anyway**. |
| Ubuntu 22.04+ | `focus-app_x.y.z_amd64.deb` | `sudo apt install ./focus-app_x.y.z_amd64.deb` |
| Any Linux | `Focus-x.y.z.AppImage` | `chmod +x` and run. |
| Chrome / Brave / Edge | `focus-extension-x.y.z.zip` | Unzip it, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the folder. |

The extension works on its own. With the desktop app running, the two connect and sync automatically.

## Development

Requires Node.js 22.

```bash
npm install
npm test && npm run typecheck
npm run build
npm start -w @focus/desktop      # run the desktop app
npm run package                  # extension zip + installers for this system
```

Load the development extension from `packages/extension/dist`. Its ID is fixed (see `packages/core/src/extensionId.ts`), so the native-messaging manifest can allow exactly that extension.

### Project structure

| Package | What it contains |
|---|---|
| `packages/core` | Pure TypeScript rules shared by both apps: timer, breaks, schedules, quizzes, unlocks, cooldowns, material freshness, challenges, history, reminders and sync. |
| `packages/desktop` | The Electron app: tray, start with the system, windows, floating timer, study tools, notifications and the browser link. |
| `packages/extension` | The Manifest V3 extension: site blocking, block page, popup, in-page countdown and a standalone copy of the quiz system. |
| `preview` | Builds the in-browser interactive preview of both apps with sample data. |

### Checks
- `npm test` and `npm run typecheck`: unit and integration tests for all three packages.
- `xvfb-run -a npm run check:pip -w @focus/extension`: loads the built extension in Chromium. It starts a session from the popup, then on an ordinary web page checks the pill and panel sizes, expanding, dragging, Pause/Resume, collapsing at the same anchor, keyboard access, navigation and other tabs, small windows, X with Show timer, browser restarts in both states, and Stop.
- `xvfb-run -a npm run check:pages -w @focus/extension` (or without `xvfb-run` on a desktop): loads the extension's main page, popup and block page in a real Chromium and fails on any script error or security-policy violation, and if a quiz does not render.
- Desktop end-to-end run (development or packaged build): start the app with `FOCUS_SMOKE_DIR=<folder> FOCUS_FIXTURES=packages/desktop/test/fixtures FOCUS_AXE=node_modules/axe-core/axe.min.js`. It drives every screen, records any page error from any window, runs the accessibility audit on every tab, and exits with an error if a key check fails (`failedChecks` in `result.json`). These variables only exist for this check; without them the app behaves normally.

## Documentation

- [Feature reference](docs/FEATURES.md): how each part behaves, in detail.
- [Changelog](CHANGELOG.md)

## Licence

[MIT](LICENSE). Bundled fonts and artwork keep their own licences; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

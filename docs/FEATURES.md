# Focus: feature reference

How each part of Focus behaves, in detail. For an overview, installation and development, see the [README](../README.md).

## Using the extension on its own
The extension is a complete replica of the quiz system: add sites, enter or import questions, take quizzes and unlock sites from its own
page (click the toolbar icon, or Options). If the desktop app is also running, the two merge their data automatically (sites, questions,
unlocks, cooldown). Merging can extend a cooldown or unlock but never shorten one. The emergency bypass is only in the desktop app (see below);
a bypass started there is honoured by the extension too.

## Auto-Pomodoro, break access, sounds and "Still there?"
- **Auto-Pomodoro** is off by default. The switch is on the Focus tab, in the extension popup and in the extension's Settings, and it syncs. When it is on, a completed focus session starts its break by itself, using the existing sequence (a 5-minute break after the first session, the longer break after the second). When the break ends, the next focus session starts by itself with your session length. There is no separate Break or Long Break button.
  - **Stopping:** Stop ends the cycle, whether a session or a break is on.
  - **Turning it off:** the current part finishes, then nothing starts automatically and the existing behaviour applies (a break is offered after a session).
  - **Missed transitions:** a transition the app didn't see happen (Focus was closed or the computer asleep for more than 2 minutes past it) isn't chained.
- **Gated sites during breaks.** As before, a break you take from the offer lifts the gate until it ends. An automatic break lifts it only while it is actually running:
  - Pausing it (Pause works during an automatic break) puts the gate back at once; Resume lifts it again for the time left.
  - Ending it early, stopping, or starting focus puts the gate back.
  - When the break ends, the gate returns with the next focus session.
- **Sounds** are on by default at 35% volume.
  - **Cues:** a gentle rising cue marks the start of focus, and a gentle falling cue marks the start of a break.
  - **Lead-in beats:** before an automatic change, soft beats count down the last seconds, one per second (6 by default, 0-10). A session you start yourself begins at once with only its cue.
  - **Settings › Sounds** (desktop Settings tab and extension Settings, synced): on/off, volume, a cue for each kind (Soft chime, Warm bell, Wooden marimba, or an imported clip of up to 200 KB), the lead-in length, and Preview buttons. Sounds never change session or break lengths.
  - **Who plays them:** the desktop app plays them from a hidden window. The extension uses an offscreen page, and only when the desktop app isn't connected, so you never hear them twice.
- **"Still there?" for auto-Pomodoro** (desktop Settings, on by default). While auto-Pomodoro runs, focus or an automatic break, the existing "Still there?" prompt appears after 90 minutes without keyboard or mouse input; you can change this to 5-240 minutes or turn it off.
  - **Activity:** an attempt to open a gated site, reported by the extension, also counts as activity and resets the clock. It never brings up the prompt by itself, and the site stays gated.
  - **The prompt:** it behaves as before. Any input keeps going; no answer within 5 seconds stops the session or break, so sites are gated again.
  - **Unchanged:** the existing check (5 minutes idle in sessions of 90+ minutes) still applies.

## Floating timer and in-browser countdown
- **The desktop floating timer, expanded:** the time sits in a dial with the countdown ring, a raised bezel and a recessed centre, with the tagline beside it. During an automatic break it shows the break. Compact mode is unchanged.
- **In-browser countdown in side-by-side panes:** each pane (each tab) keeps its own place, size and compact/expanded state, so dragging or expanding it in one pane leaves the other alone. They share the session, the timer and its controls, and hiding or showing. New tabs, and the browser after a restart, use the last-used layout.
- **The extension popup** no longer has a Pop out button.
- **Focus length under the timer** (desktop Today card and extension popup): 25 min, 45 min or Custom (25–180 minutes, the same rule as the Focus tab field, which stays in step). The choice also sets the floating timers. The Auto-Pomodoro control there is a switch.
- **Breaks on every timer:** during a break (offered or automatic, running or paused) the desktop Today ring, the floating timer (compact and expanded), the extension popup and the in-browser countdown all show the break countdown with a Break label, in the break-ring colour. The floating dial keeps its Focus size, with the countdown and BREAK centred in the ring; the break buttons share the controls row. The in-browser countdown stays from a session it was showing for into that session's break, and into the next session that Auto-Pomodoro starts. Focus rings are unchanged.
- **Break ring** (Settings > Appearance, desktop and extension, with a preview of each): Green accent (the app's current green, the default) or Green blend (soft aqua, mint and leaf greens that flow into each other like the Focus ring). Style, accent palette, light/dark/system and the break ring are saved and used as the default on the next launch, on every window and page.
- **The floating timer** shows the extension's logo file in its header.
- **Quiz cards:** "Unlock with a quiz" shows the usable-question count, a site picker, the pass rule and a large Start quiz button; at 0 usable questions the button greys out with a padlock and points to a red box saying what to add. "Last quiz" shows the verdict and time, Right / Score / Unlock, and the result in a green, amber or red note.
- **Quiz completion** comes forward as a dialog over a blurred page, with the same result card. Close or Esc puts it back in place on the Quiz tab.

## Quizzes, unlocks and duplicate questions
- **Duplicates.** Two items are the same when their question and their correct answer match after removing harmless differences: capitalization, accents, extra spaces, punctuation and trailing dots or dashes. Explanations, sources, the wrong options and the order of options don't matter, and a different correct answer makes a different item. There is no fuzzy or "similar subject" matching.
- **At most 10 copies.** Each question-and-answer pair may have up to 10 items, counting the questions you already have and the incoming ones together. An import refuses only the incoming items beyond that, lists them by number with the reason, and adds everything else from the same material. Existing questions are never changed or removed. A quiz shows each pair at most once.
- **Materials are worked through in order.** Each uploaded file's activated questions, typed topic or JSON import is one material; questions typed one by one on the Study tab join the newest material still open. The oldest open material is the current one and quizzes come only from it. Newer material waits (staged) until the current one is passed and its missed questions are cleared; then the old material is retired (its questions leave the bank) and the next one is released. Material on a similar subject counts as new material.
- **Question state.** A question answered correctly in a passing quiz stays out for 60 hours. A wrong answer in a passing quiz stays due (missed questions come first in the next quiz) and must be answered correctly before the next material is released. Questions not answered or not reached stay eligible with no cooldown. A failed quiz (retry, cooldown, or the harder quiz not reached) makes the whole material due again, including the answers that were right in that attempt, and the material is retaken. Copies of the same question-and-answer pair share one state and cooldown.
- **No expiry.** An unpassed material never expires: the old 2.5-day freshness rule and the 6-reuse limit no longer apply to quizzes. After 2.5 days without a pass, the desktop app sends a reminder every 2 hours between 8 AM and 8 PM (8, 10, 12, 2, 4, 6 and 8 o'clock, local time), never overnight, never as a burst of catch-ups, and not during a quiz. Clicking one opens the Quiz tab. They stop when the material is passed, when new material is added, or when you turn them off in Settings > Reminders.
- **Check marks:** the browser extension shows no green check marks (on Bold's green chips or on a correct quiz answer).
- **Fresh material.** Only after answering every question of a material correctly (100% across it) does the app invite you to add fresh material.
- **Sets of fewer than 30 eligible questions.** The quiz length stays as set (20 by default). With fewer eligible questions left in the material, a quiz uses exactly those, with no padding, and is graded against their number: pass at 85% rounded up to a whole question, retry above 75%, cooldown at 75% or less, and a perfect score unlocks every site. For example, 12 questions need 11 right.
- **Finishing the set.** When the set is longer than the quiz length (for example 25 questions with a 20-question quiz), after the first 20 the app pauses if every answer was right. You can **answer the last 5**, where at least 22 of 25 gives the normal unlock and all 25 unlocks every site. Or you can **stop**, which gives only a 30-minute grace unlock for that site. While you choose, no timer runs. Questions never shown stay new and aren't revealed. If not every answer was right, the set simply continues. During Focus Mode there is no grace unlock: only a perfect full set unlocks.
- **Harder quiz after a cooldown.** It uses 30 questions needing 28. With fewer eligible questions it uses all of them and needs 28/30 of them, rounded up: 25 need 24, 20 need 19, and 10 need 10.
- **A perfect score replaces a running site unlock.** If a perfect score comes while a normal-pass unlock (or a grace or challenge unlock) is still running, that unlock is replaced by the perfect-score unlock and its duration: one unlock, never two, and the times don't add up. This holds across sync between the desktop app and the extension.
- **Unlock times.** The normal site unlock (a quiz pass or a challenge set) is at least 1 hour, up to 3; it was 10 minutes, and older saved settings are raised to an hour. The grace unlock is 30 minutes. A perfect score keeps its own setting (default 30 minutes for every site).

## Focus timer, schedules and the idle check
- One saved timer (a wall-clock deadline) is shared by the desktop window, the floating widget, the extension popup and the in-browser countdown.
- A due schedule asks first (window, notification, popup, widget, tray): nothing starts until you press Start now. Skip today, or ignore it for 10 minutes, and it does not ask again that day. A computer that was off at the time is not asked later.
- Sessions planned for 90+ minutes show "Still there?" after 5 minutes without OS keyboard/mouse input (needs Windows or an Ubuntu X11 session).

## History, insights and milestones
Insights (desktop tab and extension tab) are derived only from recorded events: sessions, blocked-site visits, quiz results and emergency-bypass uses.
A day or month without records shows "no data". Active days and streaks need a completed session of 25+ minutes. Milestones: 3, 7 and 15-day streaks, and a
full calendar month. Each milestone shows its rule, and celebrating one (fire emoji + brief confetti, skipped under reduced-motion) happens once, on any device.
Accessibility is checked with axe-core in the real app (the audit is built into the headless smoke run: `FOCUS_AXE=<path to axe.min.js> FOCUS_SMOKE_DIR=<dir>`).

## Study material and AI
- **Files:** PDF (text and scanned), Word (.docx), text, Markdown, source code and images. Scans and images are read with OCR that runs on this computer; the English language data ships in the app, so nothing is downloaded.
- **Questions:** generated as drafts you can preview, edit or remove, with file/page/section references. They join the quiz bank only when you press Activate.
- **AI is optional and your choice:** none (manual entry), a model on this computer (Ollama or any OpenAI-compatible server), or an online service. Online use needs your explicit consent for each upload (or typed topic), every time. A "what was sent" log lists every request. The API key is encrypted with the operating system's secure storage and is never written to the app's data files.
- **Delete my data** (desktop Materials tab and extension Settings tab) wipes everything, and the other side adopts the empty state when they sync.
- The browser extension has no AI or file reading; the questions you activate in the desktop app sync to it.

## Allowed YouTube playlists
- **Up to 4 playlists stay open while YouTube is blocked** (Sites tab, shown when youtube.com is on your list): the playlist page, and its videos when you play them inside the playlist (clicking in its list, Next, or autoplay to its next video). Regular playlists only: YouTube Mixes are refused.
- **Everything else on YouTube stays blocked:** the home page, search, Shorts, channels, videos outside the playlist, and links that leave it. YouTube moves between pages without reloading, so the extension checks every move; it also checks the video playing is really in the playlist (long playlists included), so adding the playlist's ID to another video doesn't get around it. When the playlist ends, autoplay stops. Links to other websites open normally unless that site is blocked.
- **On allowed pages,** recommendations, end screens and pop-up cards are hidden; comments stay, and ads are left alone.
- **When changes take effect:** the first playlist opens at once; ones added after that take effect 3 hours later (with a Cancel button until then). No adding during Focus Mode; removing works any time and takes effect at once. Quiz and challenge unlocks still open all of YouTube for their time.
- **Where:** Chrome, Brave and Edge with the Focus extension, synced across your browsers. On the phone, YouTube stays blocked (app and browser), since Focus can't see which playlist is playing.

## Challenges and practice sessions
- **Challenges are opt-in per material.** On the Materials tab, press "Challenges" on a material, pick the kinds (coding, math, networking labs, other) and turn it on. Nothing is switched on for you, and you can turn it off again.
- **When done challenges come back:** never-done challenges always come first. A done one returns on its own only to fill a gap: from a material added in the last 14 days, after 7 days (3 if you struggled: a wrong answer or failed check before getting it right, or 3+ failed test runs for code), at most 1 per set, struggled ones first. Settings > Challenges changes all four numbers.
- **Challenge pool by material:** one folding group per material (newest first, only the newest open, choices remembered) with ready/done counts, Copy chatbot prompt and Paste challenges, and READY then DONE sections; older materials fold away at the bottom. Remove asks first and isn't offered for challenges in the set you're doing.
- **Make a variant:** on a done challenge, copies a chatbot prompt with the challenge and its material; the chatbot's variant (same skill, different details, strictly inside the material, with its working) is pasted back into review, and refused if it has the same answer, output lines or test cases. One variant per challenge, and none of a variant.
- **Challenge reminder:** every hour from 8 AM to 8 PM while a set you started is unfinished or new challenges are ready; never during a focus session; on by default, with a switch and "Pause for today".
- **Challenges from any chatbot (no AI needed in the app):** for each material switched on for challenges, "Copy chatbot prompt" copies a prompt with the material's text (cut to a sensible length; hover for the steps), and "Paste challenges" reads the chatbot's answer without AI into the review list, where you remove what you don't want and add the rest. Challenges that can't be checked are left out, with a count. The app sends nothing: you choose the chatbot. You can still write challenges yourself or use the AI helper.
- **Grading:** code runs your solution against test cases on this computer in a separate process (JavaScript always; Python if installed) with a 10-second limit. Math is a short exact answer (5 attempts). Networking labs check that expected lines appear in output you paste (this checks the text, not that the work was done live). Open-ended tasks ask for a description and an optional file and are recorded as **self-reported (unverified)**.
- **Unlock:** all challenges in a set (3 by default, up to 10) must be done. It unlocks only the requested site, for the normal unlock time. Not available during Focus Mode, a cooldown, before a due harder quiz, or with stale material. Work finished during Focus Mode waits ("Unlock now") instead of being lost.
- **Reuse:** a used challenge comes back only after you add something new to it, from fresh material, at most one per set.
- **Practice by skill:** skills (for example "CCNA labs" or "Python"), each with its own tools, an optional weekly goal counted in checked labs or exercises, and its own history. Add, rename, archive and delete skills; existing practice history sits under "General". Insights shows, per skill and week, checked work against the goal, active time, and the weeks in a row the goal was met, plus the monthly practice line.
- **What counts as done (checked only):** a code exercise when all its tests pass (run on your computer, as in Challenges), and a networking lab when all its checks pass on output you paste from the device (text found or absent, a pattern, ping success rate, an interface up/up, a VLAN's name and ports, a route and its code). Each check shows pass or fail and the line that decided it. A lab without checks is kept as notes ("Not checked: add checks to count it"). Time alone never counts as done.
- **Practice sessions:** pick a skill, a length (25, 45 or 90 minutes or your own; remembered per skill), an optional goal and an optional task. Active time counts only while one of the skill's tools is the front window, and pauses after 5 minutes without keyboard or mouse. No unlocks and no streaks from sessions. A wrap-up after each session: check your task ("Check now"), "What did you do?" and "What's next?"; "What's next" becomes that skill's next goal and the wrap-up is kept in the history.
- **Tasks:** your own ordered list per skill. Add or edit tasks (notes, steps, checks, code tests), "Paste a task" (read without AI, from any text or the Focus task format), "Copy chatbot prompt" (for any chatbot, which answers in a format Focus reads), import and export task packs, and starter packs (networking labs for Packet Tracer or GNS3, beginner Python and JavaScript) that are all checkable. "Suggest tasks" drafts checkable tasks with your AI provider, under the same consent step as materials, and only if you choose to.
- **Practice reminder** (Settings, off by default): "Remind me to practise until my weekly goals are done", 1 or 2 checked labs or exercises a day, at the focus reminder times (Monday to Saturday, 8, 11, 14, 17 and 20 h), naming the skill furthest behind. It stops for the day or the week once the checked work is done, never fires during a focus or practice session, and can be paused for today. Separate from focus reminders; the phone has its own switch, also off by default.
- **Optional extras:** link a skill to quiz material to see the questions you missed there; let checked work unlock a site once per lab or exercise (off by default); the phone shows skills, tasks and checked results read-only under Insights.
- **Platform limits:** the front window is read with a built-in PowerShell helper on Windows and `xprop` on Ubuntu X11 (package x11-utils). **Wayland** does not allow this, so practice sessions are switched off there with an explanation. Website tools rely on the browser extension, which reports only "the front tab is one of your chosen sites" and only while a session runs.

## Screen checks, compatibility and installers
- **Screen checks are optional and off by default.** Switch them on from the Focus tab for one Focus or practice session at a time; they end with that session. While on, "Screen checks on" shows in the main window, the floating widget and the tray icon (a blue dot).
  Every 5, 10, 15 or 30 minutes the screen is captured **in memory**, read by the on-device text recognition, compared with words from the study material you picked (or task words you type), and the picture is wiped at once. Only a label is kept: related, possibly unrelated, or unreadable. You can mark any label right or wrong. It is a hint about task relevance, not proof of anything, and nothing else in the app depends on it. Nothing is sent anywhere.
  Works on Windows and Ubuntu X11. Wayland asks you to pick the screen every time, so automatic checks are off there.
- **Compatibility check** (Focus tab): every computer-dependent feature with its status and what to do about it: start with the system, tray, widget on top, "Still there?", notifications, practice sessions, screen checks, scan reading, Python challenges, key storage, browser links and the extension.
- **Installers:** `npm run package` builds the extension zip and the installers for the current system in `packages/desktop/release/dist`: a `.deb` and an AppImage on Ubuntu, `Focus Setup <version>.exe` on Windows. The Windows installer can also be built on Linux with `npm run package -w @focus/desktop -- win` (no Wine needed): Windows versions of the native libraries are installed, the Focus icon and version are written into `Focus.exe` by `scripts/win-resources.cjs`, and `scripts/win-installer.nsi` is compiled with NSIS. The installer is per-user (no administrator prompt), lets you choose the folder, adds Start menu and desktop shortcuts, closes a running Focus first (timer and data are kept), and adds an uninstaller to Settings > Apps that also removes the browser-connection and start-at-login entries. Your Focus data is kept on uninstall; use Delete my data in the app to remove it. The installer is not code-signed, so Windows SmartScreen may warn on machines that downloaded it from the web.
- **One copy at a time:** opening Focus while it is running brings the running copy to the front; the second launch exits at once (checked in the automated test run).
  An AppImage is started through the AppImage file itself, so "start with the system" and the browser link keep working after updates and reboots.
- **Extension store note:** for "Load unpacked" (self-use) the extension keeps its fixed ID, which the browser link relies on. If you ever publish it to a store, the store assigns a new ID that must be added to the app's allowed list.

## Encouragement, celebrations and the floating timer

- **Short messages** appear at relevant moments: starting a session, finishing one, two completed sessions in a row on the same day ("Congratulations!" with a brief burst), and starting a break. Each moment is shown once, on one screen only: the floating timer when it is showing, otherwise the main window (the extension popup shows them when the desktop app is not connected). Messages vary, stay out of the way and hide by themselves.
- **Quizzes** always end with a short completion message; only a perfect score gets a visual celebration. **Challenges** show a progress message as each one is completed and celebrate once when the whole set is done (retries never repeat it).
- **Milestones:** 3-, 7-, 15- and 30-day streaks and a full calendar month. 3, 15 and 30 days get confetti and fireworks; 7 days and a full month get a smaller burst. Only a milestone reached just now is celebrated; one found in older history is recorded quietly, and nothing is celebrated again after a restart.
- **Reduced motion:** no moving confetti or bursts; a static badge and text instead.
- **Floating timer:** a compact pill (timer ring, remaining time, "FOCUS", expand chevron) or an expanded panel (timer, a short tagline, Pause/Resume, Rewind, Stop, collapse and X). The chevron expands, the collapse button returns to the pill; switching never affects the timer. X hides the floating timer while Focus keeps running; only Stop ends Focus Mode. The pill has a fixed preset size; both modes remember their own position, and the panel its size. On Linux the rounded corners need a desktop compositor (standard on Ubuntu).

## Blocked sites, the website gate and the emergency bypass
- **Turning a site off uses the website gate.** Removing a blocked site, or switching its subdomains off, works only while that site is unlocked by the gate: a passing quiz for it, its challenges, or a perfect score that unlocks every site. The rules are the ones that apply to visiting the site. Breaks and the emergency bypass don't count. If the site isn't unlocked, the Sites tab says so and offers **Unlock … with a quiz** for that site. Adding sites and covering subdomains again stay free. The rule is enforced in the shared core, so the desktop app and the extension both apply it.
- **Emergency bypass: desktop Settings only.** It is no longer on the Quiz tab, the block page or anywhere in the extension. The extension refuses bypass requests. Its eligibility hasn't changed (available at any time, up to 3 hours, logged). Using it now needs all three of these:
  - a typed reason;
  - a five-minute wait;
  - an explicit confirmation ("Turn off blocking for every site for 30 minutes? … Yes, suspend blocking / Keep blocking").

  The core rejects activation without the confirmation.

## Focus reminders (desktop app)
- **When:** Monday to Saturday at 8 AM, 11 AM, 2 PM, 5 PM and 8 PM local time. Never on Sunday and never after 10 PM.
- **Only under 60 minutes.** They are sent only while today's recorded focus time (sessions counted on the local day they ended, as on the Today tab) is under 60 minutes, and they stop for the day once it reaches 60.
- **Not during a session.** A reminder time that falls during a Focus session is dropped. It is not sent when the session ends; the next reminder time is checked as usual.
- **Catch-up.** If Focus was closed or the computer was asleep at a reminder time, you get at most one catch-up a day, sent as soon as Focus is running again. It is sent only between 8 AM and 10 PM, only with reminders on and not paused, with no session running, and while still under 60 minutes. Later reminder times continue as usual.
- **Settings › Focus reminders** has the on/off switch and **Pause for today**. Both apply to regular and catch-up reminders.
- **Messages.** There are eleven short, kind messages, never repeated on the same day. Each has its own emoji. Windows and Linux notifications can show images, so there each message carries a 3D emoji picture (Microsoft Fluent Emoji, MIT licence, in `packages/desktop/renderer/reminders`). Elsewhere, or if the picture is missing, the standard emoji goes in the title. Clicking a reminder opens Focus.

## Countdown on web pages (extension)
- **What it is.** A countdown drawn inside web pages by a content script, in a closed shadow root that the page can't restyle or script. It is not a window or a tab.
- **When it appears.** Start a session from the toolbar popup, and the compact pill (ring, time, "FOCUS", expand chevron) is over the page as soon as the popup closes.
- **Controls.**
  - One click on the chevron expands it to the panel: timer, tagline, Pause/Resume, Rewind, Stop, collapse and X.
  - Collapse returns to the pill. Switching modes never touches the timer.
  - Pause and Rewind behave as everywhere else, and Stop alone ends Focus Mode.
  - X hides the countdown and the timer keeps running.
  - While a session runs, the toolbar popup offers **Show timer**, which restores the countdown in the mode, size and place it had.
- **Moving and resizing.** Drag it anywhere, or focus it and use the arrow keys (Shift for bigger steps). The pill has a fixed size; the panel can be resized from its corner, and that size is kept. Both modes share one top-left anchor.
- **What is remembered.** Position and panel size are saved across pages, tabs and browser restarts. When the window is too small, the countdown is moved just enough to stay on screen, then returns to its saved place when the window grows again.
- **After a browser restart.** If the session is still running, the countdown comes back only if it was visible before the restart. If you hid it with X, it stays hidden until Show timer.
- **Sessions from the desktop app.** A session started in the desktop app doesn't open it by itself, because the app has its own floating timer. Show timer still works.
- **Where it can't appear.** Browsers don't let extensions draw on their own pages: chrome://, edge:// and brave:// pages, the new-tab page, the extension stores, the built-in PDF viewer, and file:// pages unless "Allow access to file URLs" is on. The countdown also can't sit above a video while it is in full screen.
- **Look.** It follows the extension's Settings › Appearance (Calm/Bold, Citrus & Indigo/Indigo Blue/Soft Blush, Light/Dark/System, not the glass looks). The extension logo isn't used in the countdown.

## Answering quizzes and importing quiz files
- **One click answers.** Clicking a choice, or pressing its number key, counts right away. Typed answers count when you press Enter or Submit answer. There is no separate submit step for choices, so a misclick counts.
- **Right or wrong after each answer.** Focus shows only ✓ Correct or ✗ Wrong. The correct answers, explanations and sources still come at the end, in Show answers. This replaces the original rule that nothing is revealed during the quiz. You chose right/wrong only so that the full review still waits for the end.
- **Auto-advance.** The result stays for 1.5 seconds, then the next question appears. That question's 30 seconds start once it is on screen, so the pause never uses up your time. The timer still runs on the wall clock: leaving the window doesn't pause it.
- **Importing.** Quiz › Import questions accepts Focus's own layout and the common layouts from other tools:
  - Choices can be under `question` + `answerOptions` with `isCorrect`/`rationale`/`hint`, or `choices`/`options` with `correctAnswer`/`answer` given as an index, a letter or the answer's text.
  - Short answers can be a `question` with an `answer` and no choices.
  - The list can stand alone or sit under `questions`, `quiz` or `items`.
  - Simple LaTeX like `$2^{128}$` is turned into plain text.
  - A question with no correct answer marked, or with more than one, is refused with its number and the reason.

## Appearance

Settings > Appearance is the only place to change the look, in the desktop app and in the extension's own page:

- **Surface look:** Soft Neumorphic (default, the original solid panels with soft raised depth), Skeuomorphic Glass (frosted, translucent panels with a lit top edge, an inner bevel and a real shadow, over a gently tinted background), or Glass, pink and blue (the same glass on a lavender-blue to pink blend, with lightly iridescent panels). Glass panels stay at least 66% opaque with the normal text colours, keep a hairline edge, and turn fully opaque when the system asks for reduced transparency. Glass applies to the desktop windows, Settings, the extension pages and the gate screen; the floating timer and the in-page countdown keep their own solid look.
- **Style:** Calm (default) or Bold (brighter fields, rounder shapes, small celebratory details).
- **Accent palette:** Citrus & Indigo (default; orange, yellow, indigo and teal; called "Default" before), Indigo Blue, or Soft Blush (Soft Blush #FFE5EC and Pastel Pink #F7C2D1 in both styles; Deep Pink #F53DBE only for Bold highlights such as the ring's end, switches, focus outlines and the selected marker; deeper rose tones derived from them keep text and links readable). Used for buttons, selection, focus outlines, links, charts and the timer ring; the in-page countdown follows it too.
- **Appearance:** Light, Dark or System.

Settings sections: General stays at the top and always open; the others follow in alphabetical order and start folded. Clicking a section's header opens or closes it, and opening one closes any other.

Changes apply at once. The desktop app saves them with its settings and every Focus window (main, floating timer, "Still there?", scheduled-session prompt) follows them. The extension saves its own choice in the browser, and its popup, pop-out and block page follow it. The two are not synced with each other.

The shared look lives in `packages/desktop/renderer/styles.css` (tokens on a 4px spacing scale, soft depth with visible edges, at most two cards per row) and `appearance.js` (applies the choice on first paint).

## Focus for Android and phone sync

The Android app (packages/android) is the browser extension's screens and logic in a Capacitor app: a Today page with the timer, and Sites, Study, Quiz, Insights and Settings, with a bottom bar. Data lives in the app's own storage and is excluded from cloud backup and device transfer. Builds run on GitHub (`.github/workflows/android.yml`), signed with the owner's key from repository secrets, and are published to the `apk` branch.

**Pairing.** Desktop Settings > Phone sync > Pair a phone shows a QR code and a 20-character code (about 100 bits) that works once for 10 minutes. On the phone, Settings > Desktop app sync: Scan the QR code (camera, asked only when scanning) or Type a code. The desktop then gives the phone its own random 256-bit key; the code is spent.

**Syncing.** Whenever both apps are open on the same network, the phone connects by itself (last known address first, then a broadcast that only the paired desktop answers) and syncs both ways exactly like the browser extension does: sites, questions, unlocks, cooldowns and timer settings. Every message is AES-256-GCM encrypted with the phone's key and bound to that connection, its direction and its position, so it cannot be read, changed or replayed. The desktop listens on the network only while a phone is paired or a pairing is in progress, and accepts only local addresses. Forget a phone on either side to stop; nothing is deleted.

**Android 17 and newer** ask for the local network permission at pairing. Windows may ask once whether Focus can use the network: allow it on private networks.

**Notifications (phone Settings > Notifications).** While a session or break runs, a live countdown sits in the notification shade and on the lock screen. Alerts arrive when a session or break ends and when a scheduled session is due; focus reminders follow the desktop's schedule (Monday to Saturday at 8, 11, 14, 17 and 20 h until 60 minutes of focus that day, none during a session, pausable for today) and material reminders come every two hours from 8 to 20 h once the current material is 2.5 days old. Each can be switched off. They work with the app closed: the app works out the coming phases (following Auto-Pomodoro with the core's own rules) and reminder times, and Android follows that plan with exact alarms, re-arming it after a restart; alerts missed while the phone was off are not sent late. When the app opens again it applies the Auto-Pomodoro changes those alarms stood in for, so the app and the notifications agree. The phone asks once for notification permission. Reminders on the phone and the desktop are separate switches, so turn them off on whichever device you prefer. A timer changed on the computer while the phone app is closed shows on the phone when the app is opened.

**Blocking on the phone (Sites tab).** An accessibility service, *Focus site and app gate*, which you turn on in Android settings (Sites tab > Blocking on this phone walks through it, including Android's *Allow restricted settings* step for apps installed outside a store) and can turn off at any time. It gates the synced sites in Chrome and Brave (reading only the address bar) and the apps you choose under *Apps on this phone* (social media apps are suggested first). When one is blocked, Focus opens its gate page, as in the browser extension: a quiz unlocks that site or app (a perfect score opens everything), and breaks, all-site unlocks and the emergency bypass open everything, all under the same rules and synced. Apps are gated on the phone only, never added to the synced site list, and like sites can be removed only while unlocked. With the app closed, Android decides from a rulebook the app keeps up to date: the listed sites and apps, each one's unlock end, and the stretches when everything is open, including the Auto-Pomodoro breaks planned ahead; blocking returns on time when an unlock ends. The service looks only at Chrome, Brave and the listed apps, keeps nothing and sends nothing. An unlock earned on the computer while the phone app is closed reaches the phone when Focus is opened there.

## Updates

- **Desktop app (Windows installer and AppImage):** checks the project's public GitHub Releases every 6 hours (Settings > Updates > "Check for updates automatically", on by default), downloads a newer version in the background, verifies it against its SHA-256 checksum file in the release, and installs it when you press **Restart and update**. Settings shows Installed, Ready and Last checked, an "Update ready" chip, and the release notes under **What's new**. No check runs during a Focus session.
- **Desktop app (.deb):** a .deb install can't replace itself, so Settings > Updates offers the new .deb to download and open.
- **Phone:** checks the same releases and offers **Download update** for the new APK; Android asks you to confirm the install. Your data stays on the phone.
- **Extension:** extensions installed outside the Chrome Web Store can't update themselves, so Settings > Updates offers **Download extension** with the steps (unzip over the folder, then Reload).
- Only the version number and file list are fetched. You can still download every build directly.

## Practise the ones I missed

- **Practise the ones I missed:** after a quiz that didn't pass, practise just the questions you got wrong, with the right answer and explanation straight away. A missed one comes back later in the round. Practice has no time limit, unlocks nothing and does not change your cooldown.

## Redo for practice

- On the desktop app, a challenge you completed and that was checked has a **Redo** button in the challenge list, and a checked task on the Practice tab has one too. Redo checks your work as usual, with unlimited tries, but nothing counts: no unlock, nothing in your history or Insights, and no change to the challenge or task. Self-reported challenges have no Redo; a challenge in the set you're doing can't be redone until that set is finished or abandoned.

# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.8] - 2027-01-01

### Added
- Your forest. Every finished focus session, checked practice task and completed challenge grows a tree. Sessions stopped early and self-reported challenges don't grow anything.
  - On Today, a forest card shows the month's trees in that month's season. Arrows step back through past months, and "How it grows" explains the rules.
  - "Open forest" opens your whole forest in its own window. The month strip at the bottom is a time machine: scroll, drag or use the arrow keys, and the valley regrows to that day. "Beginning" shows the bare valley and "Today" brings it back. The sky follows your clock, or you can pick Day or Night.
  - Hovering a tree or landmark shows what grew it and when.
  - Landmarks appear as it grows: a campsite, a footbridge, your cabin, a hot air balloon, a windmill, a treehouse and an observatory.
  - A forest holds 300 trees. After that a new one starts: forests 1 and 2 are sunny valleys, then a comic ink valley seen from three views in turn.
  - Seasons follow the calendar. Everything stays on this computer.

### Changed
- Today: while the extension isn't connected, a notice bar at the top replaces the "Extension not connected" and "features are limited" chips, with a Connect extension button.
- Today: the Focus timer ring is bigger and fills its card. In a wide window the ring is also thicker.

## [0.2.7] - 2026-12-23

### Added
- Labs from your material (desktop, Practice tab). Pick a document or topic, choose **Networking** or **Code**, and choose **One big lab** (one full lab covering the whole material) or **A series of labs** (one lab per topic, in order, with no repeats; later labs give a starting configuration for what's already covered). Copy the prompt into a chatbot and paste its answer back with **Paste a task**. Networking labs are configure-and-troubleshoot labs built around CCNA 200-301 v2.0, with v1.1 topics where they fit, using devices and commands that work in Packet Tracer. Each lab includes a topology section (devices, links, addressing), so an assistant with a GNS3 or Packet Tracer tool can build it. Labs are checked on output you paste, as before.
- Paste a task now accepts several tasks at once and adds them all ("Add all N").

### Removed
- The "Write a challenge" form on the Challenges tab. Challenges can still be pasted as JSON or made with the AI helper.

## [0.2.6] - 2026-12-22

### Added
- Redo for practice (desktop). A challenge you completed and that was checked gets a **Redo** button in the challenge list; it opens the challenge at the top of the Challenges tab, checked as usual, with unlimited tries. A checked task on the Practice tab gets **Redo** too, with fresh inputs. Practice doesn't count: it unlocks nothing, isn't saved to your history or Insights, doesn't change a challenge's "struggled" mark or when it comes back, and leaves a task's result and date as they were. Self-reported challenges have no Redo, and a challenge in the set you're doing shows Redo greyed out ("In your current set") until the set is finished or abandoned.

## [0.2.5] - 2026-12-18

### Changed
- Floating timer (desktop), expanded: compact again. It opens at 260 × 180 and everything (dial, time-of-day picture, line, greeting and buttons) scales with the window down to 220 × 154. A timer left at 0.2.4's 460 × 290 goes back to the usual size once.
- The time-of-day pictures use the app's palette colours, like the ring.
- The floating timer's Pause, Rewind and Stop are the app's own buttons, in every style and look.

### Reverted
- The extension's expanded timer on pages is back to its 0.2.3 design and size.

## [0.2.4] - 2026-12-18

### Changed
- The expanded floating timer (desktop) and the extension's expanded timer on pages have a new Soft UI look: the status with round collapse and hide buttons, a large dial with a glowing ring and a knob, a picture for the time of day (rising sun, sun, setting sun, moon) with a short line and a greeting, and wide Pause, Rewind and Stop buttons (Stop in red). The compact timers are unchanged.
- The expanded floating timer opens larger by default (460 × 290); a timer still at the old default size grows once. When made narrow, the picture and greeting hide first.

## [0.2.3] - 2026-12-17

### Removed
- Get started (desktop Today, extension Sites, phone Today) and its Settings switch.

## [0.2.2] - 2026-12-16

### Changed
- Less clutter: no date chip on Last quiz, no chips under Settings > Updates, no "25-min session" chip on the Focus timer, no goal chip on Recorded today (the streak chip stays), no sample JSON in the import box, and no numbers in the side menu.
- Browser connection: one "N browsers connected" chip, browser names without version numbers, and "How to add the extension to Chrome, Brave or Edge".
- No ✓ text marks anywhere. A right quiz answer and a checked task on the phone get a bold green tick that draws itself in instead.
- Allowed playlists: "open" opens the playlist (desktop: in your default browser; extension: in a new tab).

## [0.2.1] - 2026-12-16

### Changed
- Settings > Updates is now the first section under General on the desktop app, extension and phone, without a picture. It stays folded and opens by itself when an update is ready.

## [0.2.0] - 2026-12-16

### Added
- Updates. The desktop app (Windows installer and AppImage) downloads a newer release in the background, checks it against the release's SHA-256 checksums, and installs it on "Restart and update" (Settings > Updates: Installed / Ready / Last checked, "What's new", and a switch for automatic checks). A .deb install, the phone and the extension check the same releases and offer the download. Only the version number is checked, never during a Focus session.
- Get started: three steps worked out from your own setup, on the desktop app's Today, the extension's Sites tab and the phone's Today, with "Hide this" and a Settings switch to bring it back.
- Practise the ones I missed: after a quiz that didn't pass, a practice round of just the missed questions with instant feedback (your pick in red, the right answer in green, the explanation); a missed one comes back later in the round. No time limit, no unlock, no change to the cooldown.
- The desktop app's Today, Focus, Sites, Materials, Practice and Insights cards in the same style as Quiz and Study: chips under the title, a thin line, tinted notes, ⓘ boxes for "how it works" (closed until opened), number boxes, even columns, and a small picture on each tab's main card (smaller on narrow windows instead of hidden).
- Phone: Recorded today as number boxes with goal and streak chips; Blocking on this phone with status chips and a "How to turn it on" ⓘ box; an app count on Apps on this phone. Extension popup: today's numbers as boxes.
- Block page (extension and phone): each way to unlock in its own row with an icon and a line on how it works, including "Wait for a break".
- Redesigned Study tab in the same style as the quiz cards: the question bank shows Questions / Never used / Usable now and the material chips, and "About questions and fresh material" opens and closes from its ⓘ button (closed when the app opens). Add a question and Import questions get the same headers and larger buttons; the question list runs the full width with a count, and each question shows its type and source, a "locked" chip or Edit and Remove. Cards are only as tall as their content.

### Changed
- The new Quiz and Study cards use the app's usual small round title badges (same size, colours and icons as Challenges and Practice), with the title beside the badge and the chips on the line below.
- The new Quiz and Study cards use the app's usual type sizes: 17-pixel card titles, 14-pixel labels and fields, the usual stat numbers, chips and buttons.
- Even columns on the Quiz and Study tabs: cards side by side end on the same line. On Quiz, Active unlocks moves up under Last quiz; on Study, Add a question and Import questions end together, with the extra room going to the Question and Import boxes.
- The extension popup no longer shows "Focus and breaks run on by themselves." under Auto-Pomodoro.
- Redesigned "Unlock with a quiz" card (desktop app, extension and phone): a large badge, the usable-question count as a chip, a small checklist-and-padlock picture, a rounded site picker with a globe, the pass rule in a tinted box with the minutes in bold, a larger Start quiz button, and the reason it can't start in a red box. At 0 usable questions Start quiz greys out with a padlock, like Start challenges, and points to that box.
- Redesigned "Last quiz" card: a badge and chip for the verdict with the time, Right / Score / Unlock boxes, and the result in a note coloured by how it went (green passed, amber close, red cooldown). It is only as tall as its content, and the same card is the "Quiz complete" dialog.

### Fixed
- An open Remove question or paste box in the challenge pool no longer disappears when the pool refreshes.
- Challenge pool grouped by material, newest first: each material folds open with "N ready" and "N done" chips, its own Copy chatbot prompt and Paste challenges buttons, and READY and DONE sections. Rows show a kind icon (a green check once a variant is added), the grading, and "struggled". Materials older than "recent materials" fold into "Older materials · no longer come back". Open and closed groups are remembered.
- Removing a challenge or a blocked site now asks first, in place.

### Fixed
- A challenge in the set you're doing can't be removed (it used to cancel the set); removing a variant frees its original for a new one.
- Removing a blocked site also clears its unlock and countdown everywhere (Challenges, Quiz, Sites).
- Unlock countdowns: a site opened by challenges shows a green strip with a live countdown on the Challenges tab ("youtube.com is open · blocked again at 10:21 AM", time left, a shrinking bar); quiz unlocks stay in the Quiz tab's Active unlocks. On the Sites tab, unlocked sites move to the top with "unlocked · 58:17 left" under the name, then return to their place.
- Challenges: done challenges come back on their own, only to fill a gap when there aren't enough new ones: from materials added in the last 14 days, after 7 days (3 if you struggled), at most 1 per set, struggled ones first. All four numbers can be changed in Settings > Challenges.
- "Make a variant" replaces "Add something new": copies a chatbot prompt with the done challenge and its material; the pasted variant (same skill, different details, with the chatbot's working) goes to review and is refused if it isn't really different. One variant per challenge.
- Challenge reminder: every hour from 8 AM to 8 PM while challenges are waiting, never during a focus session; on by default, with a switch and "Pause for today".
- Redesigned "Unlock with challenges" card: one plain line (with "Get challenges"), a tinted panel for the site and the number, a centred start button that greys out with a padlock, and the rules on hover. Checked for readability in every look.
- Allowed YouTube playlists: while youtube.com is blocked, up to 4 playlists you choose stay open (the playlist page and its videos played inside it); everything else on YouTube stays blocked, including moves inside YouTube that don't load a new page and videos that aren't really in the playlist. Recommendations, end screens and cards are hidden; comments stay. The first playlist opens at once, later ones after 3 hours; no adding during Focus Mode; removing works any time. Synced across browsers; on the phone YouTube stays blocked.
- Challenges from any chatbot, with no AI set up in the app: each material switched on for challenges has "Copy chatbot prompt" (the prompt includes the material's text, cut to a sensible length; steps on hover) and "Paste challenges", which reads the answer without AI into the review list. Challenges that can't be checked are left out, with a count.
- Practice by skill: skills with their own tools, weekly goals counted in checked work, and history; tasks you write, paste (no AI needed), import, export or take from starter packs; labs checked against pasted device output and exercises against tests, with the deciding line shown; time-boxed sessions (25, 45, 90 minutes or custom) with a wrap-up whose "What's next" becomes the next goal; per-skill Insights; an optional practice reminder (off by default, also on the phone with its own switch); optional AI task suggestions with consent, a quiz link, and an optional unlock from checked work (off by default). Only checked work counts as done.
- Android: blocking. An accessibility service you turn on gates your synced sites in Chrome and Brave and the apps you choose (social media apps suggested first), opening Focus's gate page with the quiz to unlock, under the same unlock, break and bypass rules as on the computer. Works with the app closed from a rulebook the app keeps current.
- Android: the timer as a live countdown in the notification shade and on the lock screen, alerts when sessions and breaks end and when a scheduled session is due, and focus and material reminders, all working with the app closed (exact alarms, kept across restarts). Auto-Pomodoro continues on time while the app is closed. Settings > Notifications has a switch for each, and Pause reminders for today.
- Focus for Android (packages/android): the extension's screens and logic in a phone app, with a Today page, a bottom bar and every Appearance choice. Built and signed on GitHub; app data never goes to cloud backup.
- Phone sync over Wi-Fi: pair a phone in desktop Settings > Phone sync by QR code or a typed one-time code. After that the two sync automatically whenever both are open on the same network, encrypted end to end (AES-256-GCM with a per-phone key). The desktop listens only while a phone is paired or a pairing is in progress, and only accepts local addresses.
- Settings > Appearance > Surface look: Skeuomorphic Glass and a pink and blue glass variant, alongside the original look (now named Soft Neumorphic, still the default). Saved like the other appearance choices; not used on the floating timer or the in-page countdown.
- Soft Blush accent palette for Calm and Bold, with Deep Pink kept for Bold highlights.
- Breaks on every timer surface (desktop Today ring, floating timer compact and expanded, extension popup, in-browser countdown): break countdown and label in the ring, in the break-ring colour. The in-browser countdown now stays through a break.
- Settings > Appearance > Break ring: Green accent (default) or Green blend, with previews, saved and applied everywhere.
- Focus length choices under the timer (desktop Today card and extension popup): 25 min, 45 min or Custom (25–180), synced with the Focus tab field and the floating timers.
- Material reminders (desktop, on by default, Settings > Reminders): after 2.5 days without passing the current material, every 2 hours from 8 AM to 8 PM local time, skipped overnight and during a quiz, with no catch-up bursts. Clicking opens the Quiz tab.
- The Quiz tab shows the current material, how many of its questions are cleared, missed ones to answer again, staged materials and when cooling questions return.
- Auto-Pomodoro (off by default, synced): focus, the scheduled short/long breaks and the next focus session run by themselves. Gated sites open only while an automatic break is running, and the gate returns as soon as it is paused, stopped or over.
- Sounds: gentle start cues for focus and breaks, and soft lead-in beats before automatic changes. Synced settings (volume, cue choice or an imported clip, lead-in length, previews) are in the desktop Settings tab and the extension.
- "Still there?" for auto-Pomodoro: the existing prompt after 90 minutes of inactivity (adjustable, can be turned off). Attempts to open gated sites count as activity.
- The expanded floating timer shows a countdown dial with depth.
- In side-by-side browser panes, each countdown keeps its own position, size and mode.

### Fixed
- Countdown beats and phase sounds could stay silent at automatic changes (break coming, focus about to start): they are now planned a few seconds ahead on a fresh audio output instead of minutes ahead on one kept for hours, which could go silent after sleep or an output-device change. New "Test the timer sounds" button in Settings > Sounds plays through the same player. On the phone, the app now plays the same sounds while it is open on screen.
- Windows: the Python challenge runner starts from a script file instead of a long command-line argument.
- Floating timer in a break: the dial no longer shrinks or shifts off-centre, the countdown sits centred in the ring, and manual breaks no longer show the focus length. The expanded dial's ring progress updates again.

### Changed
- Desktop: help text moved into small windows that open on hover or keyboard focus: the blocked-sites line (on the ring and Start Focus), the Auto-Pomodoro description, and the steps for "Copy chatbot prompt" on the Practice tab. A running or paused break and an emergency bypass still show under the ring.
- Settings: General stays first and open; the other sections are alphabetical and fold, one open at a time (desktop and extension).
- The "Default" accent palette is now labelled Citrus & Indigo; its colours are unchanged.
- The gate screen shows the extension logo in place of the old ring mark.
- A perfect score while a site unlock is running replaces that unlock instead of stacking with it.
- The floating timer shows the extension logo.
- The extension no longer shows green check marks.
- Quizzes now work through one material at a time. Correct answers in a passing quiz rest for 60 hours; wrong ones stay due and must be answered correctly before the next material is released; unanswered ones stay eligible. A failed quiz makes the whole material due again and it is retaken. A finished material is retired and the next staged one released. This replaces the 2.5-day freshness rule and the 6-reuse limit for quizzes; unpassed material never expires. Existing questions become materials in the order they were added (the oldest is current).
- Questions typed on the Study tab join the newest open material.
- With fewer eligible questions than the quiz length, a quiz uses exactly those, graded at 85% rounded up; you are invited to add fresh material only after a whole material is answered correctly.
- Quiz completion appears as a dialog over a blurred page (Close or Esc).
- The Auto-Pomodoro control is a clearly styled switch and now sits under the timer on the desktop Today card.
- The Bold style no longer shows a check mark on "unlocked" and "Completed" chips.
- The Bold style no longer shows a check mark on the "Sites gated" and "Extension connected" chips.
- The extension popup no longer has a Pop out button.
- Duplicates are now matched on the question plus its correct answer, ignoring capitalization, spacing, accents and trailing punctuation. Each pair may have up to 10 items; imports refuse only the extra items, say which and why, and keep the rest.
- The fuzzy "too similar to earlier material" check is removed. Similar material counts as new material.
- With fewer than 30 eligible questions, a quiz uses the whole set and grades against its size, and the harder quiz scales its 28-of-30 rule the same way.
- A set longer than the quiz length pauses after the presented questions when they were all right. Finishing the set earns the normal unlock; stopping earns a 30-minute grace unlock.
- The normal site unlock is now at least 1 hour (it was 10 minutes).

## [0.1.0] - 2026-12-03

First public release.

### Desktop app (Windows 10/11, Ubuntu)
- Focus sessions with Pause, Rewind and Stop, breaks, schedules that ask before starting, and a "Still there?" check on long sessions.
- A floating timer with a compact pill and an expanded panel.
- A website gate: blocked sites unlock by passing a quiz on your own material or by completing challenges. Removing a site or turning off its subdomains uses the same gate.
- Study material from PDF, Word, text, code and images, with OCR on your computer. Optional AI question drafts use the model you choose, after consent for each upload.
- Quiz import accepts common JSON layouts (`question`/`answerOptions`/`isCorrect`, `choices` with `correctAnswer`, and others).
- Click-to-answer quizzes that show right or wrong after each answer. The full review comes at the end.
- Challenges (coding, maths, networking labs), practice sessions and optional on-device screen checks.
- Insights, streaks and milestones built only from recorded activity. Encouragement messages and celebrations.
- Focus reminders: Monday to Saturday at 8, 11, 14, 17 and 20 h, only until 60 minutes are recorded that day, with one catch-up at most. On/off switch and "Pause for today" in Settings.
- Emergency bypass in Settings, with a typed reason, a five-minute wait and an explicit confirmation.
- Appearance options: Calm or Bold, Default or Indigo Blue, Light, Dark or System.

### Browser extension (Chrome, Brave, Edge)
- Site blocking with a block page that offers the unlock routes, plus a complete standalone copy of the quiz system.
- Syncs with the desktop app through native messaging.
- An in-page countdown: a compact pill or an expanded panel, draggable and resizable. It is remembered across pages and restarts, and can be hidden and shown again from the toolbar popup.

[0.1.0]: https://github.com/__OWNER__/__REPO__/releases/tag/v0.1.0

# Progress

_Current state on top (keep it true, rewrite it each session); the session log is append-only at the bottom. Finished
stories go to [docs/HISTORY.md](docs/HISTORY.md). The long version of this file as it was on 2026-11-30 (every old check,
build and bug story) is [docs/PROGRESS-ARCHIVE.md](docs/PROGRESS-ARCHIVE.md): look things up there, don't read it whole._

## Current state

- **Working, live:** web app https://jesseracine.github.io/interstitial-diary/ at **build 20** (2026-11-30; deploy run
  46433000218 green; the later commits are docs only). Built: journal, search, calendar (Month, Year, Week review, Events), tags,
  people, places, restaurants, events, Tracking, notes on people and places, photos, export, three storage modules (folder,
  browser files, Dropbox), installable PWA, data-safety features, the Manual, **catch-up entries** (Yesterday / date switch,
  "Write for this day"). 543 tests, `npx tsc -b` clean, lint 0 errors (5 old warnings).
- **Code review, 2026-12-17** (both repos, whole history; nothing pushed): 10 findings. Fixes 1 to 3 are **committed
  locally, not pushed, build number not raised**. Fix 1: an entry stays in the day file it was written to when devices are in different time
  zones (local-only `fileDay`, `homeDay` in `lib/entry.ts`; DESIGN.md "Time zones"; decision in docs/DECISIONS.md, not yet
  confirmed by the user). Tested only in the suite (two zones are simulated by a day file holding an entry of the next
  day); **not verified on two real devices in different zones**. Fix 2: choosing another storage while a sync
  runs now waits for that sync (`adopt` runs through `exclusive` in `manager.ts`), each sync pass reads the store and its
  id together, and a sync that ends after Disconnect changes nothing; tested in the suite only (a held sync, then a
  switch), not by hand in the app. Fix 3: sync no longer removes a day file that has
  text but no entry it can read (`sync.ts`). Known and not changed: when the app has an entry for that same day, the file
  is still rewritten and text outside entries is dropped. Still open, in this order: (4) tag rename skips `#tag-` and `#a/#b` (`replaceTag`); (5) a double Save can add an entry
  twice (`Capture.tsx`); (6) a `tombstones.json` that is not an object stops every sync; (7) Export sets the backup date
  even if no file was saved, and Export in the Android app is unchecked; (8) `last:1m` is cut short on the 29th to 31st
  (`query.ts`); app repo: (9) a read-only `journal-data` is not detected (`lib.rs`), (10) the uncommitted app id change
  installs a second, empty Android app, the README says "nothing in AppData" without the fallback, and `MainActivity.kt`
  has British spelling in two comments (lines 16 and 63). Also noted: renaming a tag skips deleted entries.
- **Native apps** (repo `interstitial-diary-app`, `origin/main` = `9e0eb90`): **build 20**, rebuilt 2026-11-30 (run 46467377075 green; the
  bundle checked for Build 20 and the catch-up text; APK 10,402,495 bytes and `.exe` 6,540,288 copied to `builds\`; the `.exe` started
  from a scratch copy: window "Interstitial Diary", its own `journal-data`; the APK **installed on the user's Pixel 9a with `adb install -r`**,
  Success, data kept). Copying the new `.exe` over their real Windows copy (keep `journal-data`) is the user's, not confirmed. The user's
  own uncommitted edits in the app repo change the app id to `net.alpacatech.interstitialdiary` (a different Android app with its own
  data): do not commit or build them without asking.
- **Next step:** the next review fix (4, above), one per turn, asking first; then ask about pushing (build 25). After that, ask which: the update-banner test, a new backup zip (the last is from build 12), the separate Dropbox app
  for development, or whatever the user brings. (Edit-twice glitch: canceled by the user, 2026-11-30.)
- **Waiting on the user** (built and pushed; not verified until they say so; full wording of each check: the same number in the archive):
  - **43 Photo scroll (Android app only):** FIXED and confirmed by the user on the Pixel, build 24 (`5481f16`, app run 46756056457), 2026-12-01.
    Cause: `html[data-native] * { overscroll-behavior: none }` on every element made a scroll that started on a photo stick (found by
    test builds 22 and 23: both rules off scrolled; overscroll alone stuck). Now the rule is only on `html`, `body`, `.chat`,
    `.photos-scroll` and `textarea`; `touch-action: pan-x pan-y` is back (it was not the cause). Build 21's `pointer-events: none` on
    the photo image stays (harmless). `builds\` has the build 24 APK and `.exe`. Open: the `.exe` on Windows (a new scrollable pane
    needs `overscroll-behavior: none` added to that selector list in `index.css`).
  - **42 Catch-up** (build 20): "seems to work great" on the PC web version (a general OK). Still open: phone (the Pixel now has build 20: typing mode should keep the "Writing for" bar visible), Dropbox on the other device, the `.exe`.
  - **41 The Manual** (builds 18, 19): website "looks good"; open: the Android app and the Windows `.exe` (Settings > Manual > Show scrolls to the top).
  - **40 Make this a place** (build 17): on a restaurant's page, the question, Cancel, confirm, merge into an existing place, Dropbox on the other device.
  - **39 Restaurants** (build 16): "it seems to work" (general OK); open: the Android app and `.exe`.
  - **35 to 38 Native-shell checks** (builds 14, 15; `.exe` and phone): no browser keys or right-click menus, the app's own question boxes
    (Back on Android cancels one), photo drops onto the entry box in the `.exe`, Text size and no page zoom.
  - **25 Portable Windows app:** Export (Save dialog) and Dropbox sign-in inside the window were never confirmed individually.
  - **29 Rebuilt apps / 31 Typing mode / 32 Editing an old entry / 33 US conventions and the 12/24-hour clock / 34 Hide the time
    between entries:** general OKs only ("much better", "happy with it"); not confirmed point by point.
  - **30, 26, 23, 22, 21, 20 to 10, 1 to 9:** older checks (notes, Tracking, Manual, Delete permanently, Android quick capture, photo
    filters, events, weekly review, Dropbox real checks, real-folder photos): see the archive for which parts were confirmed.
- **Stuck on "Saving…" (Android, 2026-11-15):** cause was Dropbox photo uploads without a timeout; fixed in build 2 (45 s limits, step
  text in Settings). Not confirmed on the phone since. Story: archive.
- **Git:** web repo `main` is pushed (2026-11-30: build 20 `c6846d0`, then docs-only commits: the reorganization and the app rebuild
  notes). Check `git status -sb` for anything newer; `scratch/` is gitignored and temporary. The spelling hook is on
  (`git config core.hooksPath .githooks`; a fresh clone needs that line once).
- **Backup:** newest is `Interstitial-Diary-archive-2026-11-19b.zip` in the Claude session folder (build 12, both repos plus the
  app repo's uncommitted edits as a patch; restore tested; it sits on the same disk, the user was advised to copy it elsewhere,
  not confirmed). Offer a new dated one after big changes. The user was also advised to do one Settings > Export.
- **Not built, decided:** pCloud (stopped 2026-11-17; if picked up again they want pCloud's own login), HEIC conversion (LGPL).

## Where the details are

| File | What it holds |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Always loaded: commands, never-break rules, gotchas |
| [DESIGN.md](DESIGN.md) | The contract: data model, file format, sync rules, storage modules, search syntax, photos, data safety |
| [docs/DECISIONS.md](docs/DECISIONS.md), [docs/SPEC.md](docs/SPEC.md) | Decisions with dates and reasons; scope |
| [docs/CODE-MAP.md](docs/CODE-MAP.md), [docs/PUSHING.md](docs/PUSHING.md), [docs/TESTING-IN-PANE.md](docs/TESTING-IN-PANE.md) | Where code lives; pushing, deploying, rebuilding the apps; checking in the Browser pane |
| [docs/HISTORY.md](docs/HISTORY.md) | The commit table and how each finished piece was built and checked |
| [docs/PROGRESS-ARCHIVE.md](docs/PROGRESS-ARCHIVE.md) | The old long PROGRESS.md (builds 1 to 20, every check's full wording) |
| [docs/CLOUD-STORAGE.md](docs/CLOUD-STORAGE.md), [docs/LIMITS-AND-IDEAS.md](docs/LIMITS-AND-IDEAS.md) | Dropbox (built) and pCloud (stopped); known limits and the ideas backlog |
| Plan files at the root | `images-plan`, `tracking-plan`, `person-notes-plan`, `catch-up-plan`, `restaurants-plan`, `pcloud-plan`, `android-capture-plan`, `heic-plan` |
| The app repo's `README.md` | The native apps: how the build works, releasing, the signing key, the Windows folder |

## Session log

_Append only, newest at the bottom, one or two lines each._

- 2026-11-12 to 2026-11-27: builds 1 to 19 (journal, photos, Dropbox, notes, Tracking, restaurants, the native apps, the Manual): see the archive and docs/HISTORY.md.
- 2026-11-30: catch-up entries in three steps, pushed as build 20 (`c6846d0`); checked by the user on the PC web version.
- 2026-11-30: reorganized to the standard layout: `CLAUDE.md` cut from 356 lines to about 55, rules in `.claude/rules/`, code map, push and
  pane notes in `docs/`, `docs/DECISIONS.md` and `docs/SPEC.md` added, this file trimmed from 443 lines (old text: `docs/PROGRESS-ARCHIVE.md`).
- 2026-11-30: native apps rebuilt with build 20 and the APK installed on the Pixel 9a; the Edit-twice glitch canceled.
- 2026-12-01: builds 21 to 24 chased the Android photo-scroll bug (test builds 22, 23); fixed in build 24 (see check 43). Ideas added: collapse
  the notes on a person's page; photos on notes (docs/LIMITS-AND-IDEAS.md).
- 2026-12-17: code review of both repos (10 findings, listed in Current state); fix 1 committed locally:
  entries stay in the day file they were written to across time zones (`fileDay`, `homeDay`). Fix 2 committed locally:
  a storage switch waits for a running sync. Fix 3 committed locally: a day file with no readable entry is not removed.

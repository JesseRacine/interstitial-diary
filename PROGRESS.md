# Progress

_Current state on top (keep it true, rewrite it each session); the session log is append-only at the bottom. Finished
stories go to [docs/HISTORY.md](docs/HISTORY.md). The long version of this file as it was on 2026-11-30 (every old check,
build and bug story) is [docs/PROGRESS-ARCHIVE.md](docs/PROGRESS-ARCHIVE.md): look things up there, don't read it whole._

## Current state

- **Working, live:** web app https://jesseracine.github.io/interstitial-diary/ at **build 20** (2026-11-30; deploy run
  46433000218 green; `origin/main` = `c6846d0`). Built: journal, search, calendar (Month, Year, Week review, Events), tags,
  people, places, restaurants, events, Tracking, notes on people and places, photos, export, three storage modules (folder,
  browser files, Dropbox), installable PWA, data-safety features, the Manual, **catch-up entries** (Yesterday / date switch,
  "Write for this day"). 529 tests, `npx tsc -b` clean, lint 0 errors (5 old warnings).
- **Native apps** (repo `interstitial-diary-app`, `origin/main` = `9e0eb90`): newest built are **build 19** (APK on the user's Pixel 9a,
  `.exe` in `builds\`). **Not rebuilt with build 20.** The user's own uncommitted edits in the app repo change the app id to
  `net.alpacatech.interstitialdiary` (a different Android app with its own data): do not commit or build them without asking.
- **Next step: rebuild the apps with build 20** (steps in `docs/PUSHING.md`, "Native apps"): `gh workflow run 'Build apps' --ref main`,
  download into an empty scratch folder, replace `builds\`, check the new `.exe` starts from a scratch copy (never the user's real
  copy or its `journal-data`), install the APK with `adb install -r` (`D:\scoop\scoop\shims\adb.exe`), update the session
  folder's `CLAUDE.md` builds line. Ask before starting; the user has not said to run it yet. Copying the `.exe` to their real copy is theirs.
  Other candidates, ask which: the Edit-button-twice glitch, the update-banner test, a new backup zip, the separate Dropbox app for development.
- **Waiting on the user** (built and pushed; not verified until they say so; full wording of each check: the same number in the archive):
  - **42 Catch-up** (build 20): "seems to work great" on the PC web version (a general OK). Still open: phone (typing mode keeps the "Writing for" bar visible), Dropbox on the other device, the apps.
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
- **Open, not being worked on** (the user, 2026-11-19: "we will not deal with it now"): the **Edit button of an older entry sometimes
  needs two presses** (device not stated; not reproduced). Guesses: on a phone, tapping Edit while the cursor is in the entry box
  ends typing mode so the list moves between touch and click; or the virtualised journal re-measuring after the first tap.
  Listed in `docs/LIMITS-AND-IDEAS.md`.
- **Stuck on "Saving…" (Android, 2026-11-15):** cause was Dropbox photo uploads without a timeout; fixed in build 2 (45 s limits, step
  text in Settings). Not confirmed on the phone since. Story: archive.
- **Git:** web repo `main` is ahead of `origin/main` by local docs commits (this reorganization too once committed): check `git status -sb`.
  The files in `scratch/` are temporary (gitignored).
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

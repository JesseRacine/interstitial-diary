# Progress

_Current state on top (keep it true, rewrite it each session); the session log is append-only at the bottom. Finished
stories go to [docs/HISTORY.md](docs/HISTORY.md). The long version of this file as it was on 2026-11-30 (every old check,
build and bug story) is [docs/PROGRESS-ARCHIVE.md](docs/PROGRESS-ARCHIVE.md): look things up there, don't read it whole._

## Current state

- **Working, live:** web app https://jesseracine.github.io/interstitial-diary/ at **build 33** (pushed 2026-12-24 as `fae197d`:
  the fixes C1 to C8 of the code review, listed below; deploy run 51627616593 green, the live script shows 33). Build 32 (`e393777`, 2026-12-24:
  the sync and photo fixes of 2026-12-24, listed below; deploy run 51611195186 green). Build 31 (`e31bf27`, 2026-12-23:
  notes fold under one line; deploy run 51498783280 green, the live script has it). Build 30 (`fc601ac`, 2026-12-23) had
  text before photos (O3), O4 and the start-over marker, tag rename in deleted entries, "Photo hasn't arrived", unsaved new notes;
  (`BUILD_NUMBER` in `src/build.ts`). Build 29 (`b8f6dd7`, 2026-12-23) had O1. Build 28 (`595c252`, 2026-12-23) had R4 to R7. Build 27 (`baa3daa`, 2026-12-23) had F1 to F4 and R1 to R3. Build 26 (`41beb1e`, 2026-12-17) had the Android export save. Build 25
  (`0ffc376`) had seven review fixes. The native apps are build 33 too (see Native apps). Built: journal, search, calendar (Month, Year, Week review, Events), tags,
  people, places, restaurants, events, Tracking, notes on people and places, photos, export, three storage modules (folder,
  browser files, Dropbox), installable PWA, data-safety features, the Manual, **catch-up entries** (Yesterday / date switch,
  "Write for this day"). 997 tests pass, `npx tsc -b` clean, lint 0 errors (4 old warnings).
- **Code review, 2026-12-24** (both repos, build 32; C1 to C9 are fixed since): nine findings, C1 to C9, seven reproduced then (C8 later, C9 only read), plus minor notes. Two to
  fix soon, C1 and C2, both about two windows open on one device. Details: [docs/REVIEW-2026-12-24.md](docs/REVIEW-2026-12-24.md); the queue is under Next steps.
- **C9 fixed, 2026-12-24, app repo `510b13e`, pushed, in the build 33 apps.** When closing an export file fails in the Android app, `finish()` in
  `MainActivity.kt` now deletes the half-written file itself (it forgot which file it was before `abort()` could). It compiles in
  Actions; that repo has no tests, and the failure itself was never seen on a phone. Seen while reading, not fixed: when Android makes the file but it cannot be
  opened, an empty zip can stay (deleting it could remove an older file the person picked). The
  user's app id edits are still uncommitted and are not in this commit.
- **C8 fixed, 2026-12-24, pushed in build 33** (930 tests). Deleting, restoring, changing photos or a note, renaming an event and Star / Done / Track again
  each read and write the entry in one transaction (`lib/db.ts`), so a version that a sync brings in at that moment is no longer overwritten unseen: the sync is
  told it was not taken and merges it at the next one. Reproduced first: a test per function has `applySynced` land right after the read; all six failed before
  and pass now. `npm run simulate`: 2,000 runs, 0 failed. In the pane on 127.0.0.1:5173 each of them still did its work in a real browser database (called from the console, no
  sync at the same moment). Not tried with real Dropbox, on a phone or in the native apps.
- **C7 fixed, 2026-12-24, pushed in build 33** (924 tests). The same new photo twice in one batch is attached once and the box says "… is already
  attached" instead of a raw `ConstraintError`. `attachImage` looks again when it writes: a copy that arrived meanwhile stays as it is, a different file under
  the same name is still refused, and a copy that was removed meanwhile is written again (before, the entry would have been left without its photo). Failing-then-passing
  tests; `npm run simulate`: 2,000 runs, 0 failed (it does not attach photos this way). Tried in the pane on 127.0.0.1:5173 with a made-up drop of one picture
  twice; not on a phone or in the native apps.
- **C5 and C6 fixed, 2026-12-24, pushed in build 33.** Canceling Delete on a tracked item's page keeps the page open (`TrackingView.tsx`). The Journal
  tab opens at the newest entry again after a day was opened from the calendar, a search or a page (`App.tsx`: that day is forgotten when the journal leaves the
  screen). No automated test (the repo has no component tests): both were reproduced in the pane on 127.0.0.1:5173 before the fix and gone after it; opening
  an old entry with its highlight, "Back to results" and a real Delete still worked. Not tried on a phone or in the native apps.
- **C4 fixed, 2026-12-24, pushed in build 33** (922 tests). When two devices add the same photo and make thumbnails of different sizes, the one in
  storage stays and there is no error any more; also when the other device's arrives between the check and the write. An empty thumbnail file still
  gives the error, and so does a different full photo under the same name. Failing-then-passing tests with made-up files, mutation-checked; `npm run simulate`:
  2,000 runs, 0 failed. Not tried on two real devices or with real Dropbox.
- **C3 fixed, 2026-12-24, pushed in build 33** (918 tests). A photo pasted or dropped while writing a Note is not taken any more, and the box says
  "A note is text only, so 1 was left out." Text copied together with a picture of itself (from Word, say) pastes as text there. An unsaved
  note from build 32 or older that has a photo keeps the photo in the box when the note is saved. The rule is tested (`fitImageLimit`); the box itself was
  tried in the pane on 127.0.0.1:5173 with made-up paste and drop events. For the user: check 60.
- **C2 fixed, 2026-12-24, pushed in build 33** (917 tests). Stop, or another storage chosen, in one window now counts for the other windows of
  that device: each looks before every sync and when it comes back into view (`changedElsewhere` in `storage/manager.ts`; DESIGN.md "Two windows of one
  device"). Found along the way and fixed too: a window that could not open the newly chosen storage went on writing to the old one, and Start over in a window
  that missed Stop would have emptied the stopped storage; now it refuses. The two-window tests failed before and pass now; the safeguards were
  mutation-checked. `npm run simulate`: first 1 of 2,000 failed, a flaw of the simulation (it put older app data back under a running app); corrected, the same
  2,000 seeds have 0 failures. Tried in the pane on 127.0.0.1:5173 with two tabs and "Files inside this browser". Not tried: the installed app next to a
  browser tab, real Dropbox, the native apps. A sync already running in the other window when Stop is pressed is still finished (docs/LIMITS-AND-IDEAS.md).
- **C1 fixed, 2026-12-24, pushed in build 33** (909 tests). Two windows of one device take turns at syncing, so an
  entry saved in one is no longer left out of the storage by the other (`storage/turns.ts`; DESIGN.md "Two windows of one device"). Text does not wait
  for the other window's photos. The two-window test failed before and passes now; the safeguards were mutation-checked; `npm run simulate` had 2,000 runs, 0 failed (its devices have one window each).
  Tried in the pane on 127.0.0.1:5173 with two tabs and "Files inside this browser", one tab's write held back: the other waited, and both entries were in the file. Not tried: the installed app next to a browser tab, real Dropbox, the Windows app started twice, Android. An
  entry left out by an earlier build is not looked for: it goes to the storage when that day's file is next rewritten. A window still running
  build 32 or older takes no turns, so the fix counts once every window has the new build.
- **Code review, 2026-12-17** (both repos, the whole code; 10 findings). **Seven fixes are pushed as build 25**
  (2026-12-17, on the user's request; docs/HISTORY.md "Code review fixes"). All seven are tested in the suite; only fix 5
  was also tried in the Browser pane; none on real devices or in the native apps yet:
  - `f5e6046` **Time zones:** an entry stays in the day file it was written to when devices are in different time zones
    (local-only `fileDay`, `homeDay` in `lib/entry.ts`; DESIGN.md "Time zones"). The design choice (remember the file on
    each device, no file format change) was **confirmed by the user** on 2026-12-17 (UTC was weighed and rejected; docs/DECISIONS.md).
    The photo cleanup, left as it was then, looks in other years too since 2026-12-24 (`99b9e60`).
  - `f8dddb6` **Storage switch during a sync:** `adopt` in `manager.ts` runs through `exclusive` (waits for the sync), each
    sync pass reads the store and its id together, and a sync that ends after Disconnect saves and shows nothing. Side
    effect: "Choose again" waits for a hung sync (Dropbox requests time out; a folder that stops answering does not).
  - `7bcb034` **Unreadable day file:** sync no longer removes a day file that has text but no entry it can read
    (`sync.ts`). Left as it was: when the app has an entry for that same day the file is rewritten and text outside
    entries is dropped.
  - **Tag rename** (fix 4): `replaceTag` in `lib/entry.ts` now renames `#wip-` and `#before/#after` the way
    `extractTags` reads them (a trailing run of `-` or `/` is not part of the name); `#wip-x` is still another tag.
  - **Double Save** (fix 5): `save` in `Capture.tsx` runs through `oneAtATime` (`lib/oneAtATime.ts`, tested there; the
    repo has no component tests). In the pane on 127.0.0.1:5173, two submits in a row added one entry; with the guard
    taken out they added two.
  - **Bad `tombstones.json`** (fix 6): `parseTombstones` in `lib/merge.ts` (used by `syncOnce`) keeps only a plain
    object's number values; `null`, a list, a string or a number count as empty instead of stopping every sync.
  - **`last:1m` / `last:1y` at a month's end** (fix 8): `relativeFrom` in `search/query.ts` uses the shorter month's last
    day (March 31, `last:1m` now starts March 1, not March 4). DESIGN.md search table says so.
- **Review fixes still open** (one per turn: a failing test first, fix, checks, local commit, then ask; the numbers are
  this list's own):
  7. **Fixed in build 26** (`19bfd0c`): it was first closed too early (in the Android app "Export as Markdown" saved
     nothing but set the backup date). Now `exportText` returns whether a file was saved and the date (and Start over's
     "Downloaded.") is set only then. See "Android Export" under Waiting on the user.
  9. **Fixed in the build 26 apps** (`3d258c8`, app repo): see Waiting on the user.
  10. **App repo, the user's own uncommitted app id change** (see Native apps below): it installs a second, empty Android
      app next to the old one and renames the Windows AppData fallback folder. The user's decision; before installing,
      the old Android app must have synced or exported. Small things in the same repo, offered once and not taken up:
      the README still says "nothing in AppData". (The British spelling in `MainActivity.kt` was fixed in `be3a5c5`.)
  - Also seen, not in the list: renaming a tag skipped deleted entries, so restoring one brought the old tag back. **Fixed
    2026-12-23, pushed in build 30** (`renameTag` in `lib/db.ts`; tests, and tried on the Tags page in the pane on
    127.0.0.1:5173). Only on the device where the rename is done (docs/LIMITS-AND-IDEAS.md).
- **Native apps** (repo `interstitial-diary-app`, `origin/main` = `510b13e`): now **build 33** (2026-12-24, app run 51634055145 from web `fae197d`, all jobs
  green, so the C9 Kotlin compiles; the bundle shows 33). `.exe` 6,297,600 bytes and APK 10,320,575 (same size as build 32, contents differ) copied to `builds\`; the
  `.exe` started from a scratch copy (own `journal-data`) and closed. Same signing certificate and app id as build 32, so the APK installs over it; **installed on the
  Pixel 9a** with `adb install -r` on the user's request (2026-12-24 12:36, Success, first install date kept, so data kept; it had build 26 before). Still the
  user's: open it there, one normal export on the phone (C9 touched that code), and copying the `.exe` to their real Windows copy. Before it: build 32 (2026-12-24, app run 51611210038 from web `e393777`, all jobs
  green; the bundle shows 32). `.exe` 6,297,088 bytes and APK 10,320,575 copied to `builds\`; the `.exe` started from a scratch copy (own empty
  `journal-data`) and closed. The APK has the same signature and app id as build 26, so it installs over it; **not installed on the Pixel, and the `.exe`
  not copied to the user's real Windows copy: both are the user's.** Before it: build 26 (app run 50207510918,
  2026-12-17, all jobs green, so the new Kotlin and Rust compile; the bundle shows Build 26 and has `InterstitialSaver`).
  APK 10,308,287 bytes and `.exe` 6,321,152 copied to `builds\`; the `.exe` started from a scratch copy (window
  "Interstitial Diary", its own `journal-data`, no `.write-test` left behind), then closed and deleted. **Installed on
  the Pixel 9a** with `adb install -r` on the user's request (2026-12-17 21:21, Success, first install date kept, so data
  kept); not yet tried by the user. Copying the `.exe` to their real Windows copy is the user's. Build 25 before it: the
  user copied that `.exe` over their real Windows copy ("works"), and it was installed on the Pixel 9a with
  `adb install -r` (Success, same package `io.github.jesseracine.interstitialdiary`, data kept). adb is
  no longer on PATH (the user's Scoop folder was moved and its `current` link is broken): the full path to a working
  `adb.exe` is in Claude's local memory, not in this public repo.
  The build 24 run was 46756056457 (check 43 below). The build 20 rebuild of 2026-11-30, for the record (run 46467377075 green; the
  bundle checked for Build 20 and the catch-up text; APK 10,402,495 bytes and `.exe` 6,540,288 copied to `builds\`; the `.exe` started
  from a scratch copy: window "Interstitial Diary", its own `journal-data`; the APK **installed on the user's Pixel 9a with `adb install -r`**,
  Success, data kept). Copying the new `.exe` over their real Windows copy (keep `journal-data`) is the user's, not confirmed. The user's
  own uncommitted edits in the app repo change the app id to `net.alpacatech.interstitialdiary` (a different Android app with its own
  data): do not commit or build them without asking.
- **Dropbox sync interview, 2026-12-23** (build 26; F1 to F4, R1 and R1b fixed since, see below): two agents playing users asked
  "what happens if" for three rounds, one with the code answered, the moderator checked. 4 problems confirmed (3 by a
  failing test, 1 tried on localhost:5173), 7 read in the code without a test, 4 open. What goes wrong, the evidence, fix
  ideas and the three proof tests: [docs/DROPBOX-SYNC-FINDINGS.md](docs/DROPBOX-SYNC-FINDINGS.md) (the ids below are its
  headings). Known before and not found by the interview: the tag rename that skips deleted entries, "Choose again"
  waiting for a hung sync.
- **F1 fixed, 2026-12-23, ``58f01c2``, pushed in build 27** (582 tests). When a synced day file is gone from storage, that device checks all its photos and sends the missing ones again;
  and before a full copy is dropped to stay under the cache limit, storage is asked whether it still has the file
  (DESIGN.md "Images in a sync run"). Tried in the pane with "Files inside this browser" (storage emptied: day file,
  photo and thumbnail came back) and in tests with the fake Dropbox; not on real Dropbox or in the native apps. What
  it does not cover: docs/LIMITS-AND-IDEAS.md (only photo files deleted; another device wrote the day files back first).
- **F2 fixed, 2026-12-23, ``36b89e9``, pushed in build 27** (606 tests). The unsaved new entry (text, Track, Note,
  catch-up day, photos) survives Settings, tabs, search, a reload and a restart (`lib/draft.ts`; DESIGN.md "The unsaved new
  entry"). The user chose "also after a restart" and "new entries only": open edits go with R1. With it: the cleanup of
  deleted entries' photos leaves the draft's photos alone, and Start over forgets the draft (a device that follows keeps
  it). Tried in the pane on 127.0.0.1:5173: Settings, search, tabs, leaving while a photo was being prepared and while
  saving, reload with shared text, Track, Note, Start over. Not tried: a real Dropbox sign-in, the native apps, a phone.
- **F3 fixed, 2026-12-23, ``4717c42``, pushed in build 27** (616 tests). After "Delete permanently" on one device,
  the others no longer send that entry's photos, and remove them from themselves and from storage at their next sync, unless
  a live or restorable entry uses them; a failed removal is tried again (`erasePhotos` in `storage/cleanup.ts`; DESIGN.md
  "Delete permanently"). The user chose this over never deleting from storage; `.claude/rules/data-safety.md` says so now.
  Tried in the pane with "Files inside this browser" (`purged.json` written by hand as the other device), and in tests; not
  on real Dropbox or with two real devices. Photos left behind by earlier erases are not looked for.
- **F4 fixed, 2026-12-23, ``54ab4ed``, pushed in build 27** (627 tests). When this device changed time zone, an
  edit (text, photos, tag or event rename, tracking) no longer writes the entry to a second day file: it stays in the
  file it was in (`editEntry` in `lib/db.ts`; DESIGN.md "Time zones"). Tested with the real edit functions, a real zone
  change and the sync on a store in memory (`storage/zoneChange.test.ts`); not in the pane, on real Dropbox or on a device.
  Second copies already left by builds up to 26 are not looked for; they go when that day's file is next rewritten.
- **R1 fixed, 2026-12-23, ``efb0187``, pushed in build 27** (638 tests). When an entry or note was changed
  somewhere else while its edit box was open, Save writes nothing and shows the newer version: "Keep the newer one" or
  "Save mine instead" (`saveEdit`, `saveNote` in `lib/db.ts`, `NewerVersion.tsx`; DESIGN.md "An edit box and a newer
  version"). The user chose "warn". Tried in the pane on 127.0.0.1:5173 with the other device's version written into the
  database by hand (journal and a note, both buttons, phone width, light and dark); not with a real sync between two devices.
- **R1b fixed, 2026-12-23, ``06bb0a6``, pushed in build 27** (659 tests). An unfinished edit of an entry or note
  is kept on the device (also after a restart): "Continue editing" on the entry, and a notice above the search with "Go to
  it" / "Discard"; if the entry was deleted meanwhile, its text can be saved as a new entry (`lib/openEdits.ts`,
  `UnfinishedEdits.tsx`; DESIGN.md "Unfinished edits"). Tried in the pane on 127.0.0.1:5173 (Settings, reload, a newer version
  or a deletion written into the database by hand, a photo still being prepared, a note, phone width); not with two real
  devices or in the native apps. What it left out, a new note typed with "+ Add note", was done later the same day (below).
- **R2, first half, 2026-12-23, ``c0951b6``, pushed in build 27** (672 tests). When a sync replaces an entry's text
  or photos, the old version is kept on that device for 30 days: Settings > Replaced versions, and "Older version" on the
  entry (`lib/versions.ts`, `applySynced` in `lib/db.ts`, `OldVersions.tsx`; DESIGN.md "Replaced versions"). The database
  goes to version 4 (a new table, nothing converted). Tried in the pane on 127.0.0.1:5173 with the replacement made by
  calling `applySynced` by hand (show, bring back, delete, phone width, light and dark), and in tests with the real sync on
  a store in memory; not with two real devices, real Dropbox or in the native apps.
- **R2, second half, 2026-12-23, ``bd3fb0b``, pushed in build 27** (679 tests). "This device hasn't synced since …"
  above the journal when no sync has worked for a day or more (`lib/behind.ts`, `BehindNotice.tsx`; DESIGN.md has the
  rules); the time of the last sync now survives a restart, and Settings shows it next to a problem. Tried in the pane on
  127.0.0.1:5173 with the folder module on a throwaway folder in the browser's private storage (missing folder, Try again
  failing and working, Hide, no flash on a good start, phone width light, desktop dark); not with real Dropbox or in the native apps.
- **R3, first part (a, b, c), 2026-12-23, ``c39cf7d``, pushed in build 27** (700 tests). A failed sync says why in the pill and
  keeps counting what waits ("No connection · 3 changes waiting", "Dropbox is full", "Dropbox isn't answering", else
  "Problem saving"); on a phone the typing bar shows a warning while the keyboard is up, only when there is trouble (a tap
  opens Settings, or signs in / reconnects) (`storage/statusText.ts`, `TypingTrouble` in `StorageCard.tsx`; DESIGN.md "The
  status pill when a sync fails"). The user chose "only trouble" and "reason + count". No retry after a refused sign-in: it
  cannot work without signing in. Tried in the pane on 127.0.0.1:5173 at phone width with a folder that fails: the warning
  while typing, the tap to Settings, the count, "No connection" with the browser's online flag forced off, back to "Saved"
  when the folder returned. Not tried: "Sign in to Dropbox again" in the typing bar, a really full Dropbox, a real phone
  without signal, the native apps. "No connection" depends on what the browser reports; in the Android app's WebView that is untried.
- **R3, last part (d), 2026-12-23, `0b45d23`, pushed in build 27** (702 tests). The backup reminder
  now shows with Dropbox or a folder too, every 14 days, with its own words: "Your last backup was … / You haven't made a
  backup yet. Export makes a copy that is separate from Dropbox / your folder." (`backupReminderDue`, `backupStorageWord`,
  `backupReminderText` in `lib/dataSafety.ts`; DESIGN.md "Backup reminder"). The user chose the short wording and "right
  away": a device that never exported shows it on first open (oldest entry 3+ days old). The Settings switch now reads
  "Remind me to back up every 14 days"; the Manual says so. Tried in the pane on 127.0.0.1:5173 with the folder module on
  a throwaway folder in the browser's private storage (no backup yet, an old backup, a recent one, Later, the Settings
  label); the Dropbox words only in tests; not in the native apps.
- **R4 done, 2026-12-23, `add3bbc`, pushed in build 28** (725 tests). The user chose "limit + clock warning": the limit is in
  docs/LIMITS-AND-IDEAS.md, and with Dropbox a notice says "This device's clock is about 3 hours ahead" (or behind) from 5
  minutes on (`FileStore.clockOff`, measured in `backends/dropbox-store.ts`; `lib/clockCheck.ts`, `ClockNotice.tsx`; DESIGN.md
  "This device's clock"). Who wins is unchanged; two sync tests pin it (a fast clock, equal stamps). "Never stamp an edit lower
  than the version it replaces" was there already (`nextStamp`). Tried in the pane on 127.0.0.1:5173 with the fake Dropbox
  (ahead, set right, behind, Hide, phone width light, desktop dark); not with the real Dropbox, whose `server_modified` in the
  upload answer is from its docs and untested here, nor in the native apps.
- **R5 fixed, 2026-12-23, `2d53f5c`, pushed in build 28** (736 tests). Signing in with a different Dropbox account than this
  device used before now asks first ("Use this account" / Cancel); nothing reaches the new account before a yes, and the old
  storage goes on meanwhile. The user chose "stop and ask" and "also after Stop": the last account's id stays on the device
  (`account:dropbox`). `isOtherAccount`, `askOtherAccount`, `replaceSaved` in `storage/manager.ts`; DESIGN.md "A different
  account". Tried in the pane on 127.0.0.1:5173 with two fake Dropbox accounts and a made-up sign-in return (after Stop:
  Cancel, Back, yes, the same account again, phone width light, desktop dark); not with real Dropbox accounts or in the native apps.
- **R6 fixed, 2026-12-23, `1ee58a5`, pushed in build 28** (756 tests). Signing in again to the same Dropbox account no longer brings
  the old journal back after Start over on another device: the old entries here are cleared, and what Dropbox never got is kept
  and sent. A device that stayed signed in now keeps its unsent entries too. After Stop (or another storage in between) it asks:
  "Clear this device", "Keep everything" or Cancel. All three are the user's choices (`unsentTo`, `compareAccount`,
  `startedOverMeanwhile`, `askStartedOver` in `storage/manager.ts`, `choiceDialog` in `lib/dialog.ts`; DESIGN.md "Start over").
  Found while testing and fixed too: Stop pressed during a sync could still clear the device or send entries. Tried in the pane on
  127.0.0.1:5173 with a fake Dropbox (after Stop: all three buttons, phone width dark, desktop light); signing in again without
  Stop only in tests; not with the real Dropbox, two real devices or in the native apps.
- **R7 fixed, 2026-12-23, `5a94581`, pushed in build 28** (780 tests). Clear damage in a day file is repaired instead of taken as an
  edit: an entry whose text is gone (no photos either) is written back, and a broken heading line that still shows its id is
  read as that entry's heading (`isBlank` in `storage/sync.ts`, `brokenHead` in `lib/markdown.ts`; DESIGN.md "File format",
  "Sync rules"). The user chose "only clear damage" and no new notice: changed or shortened text is still taken as an edit, the
  old text stays 30 days under "Older version". Tested with the real sync on a store in memory; not in the pane (only the
  Manual's wording shows), on real Dropbox or in the native apps.
- **O1 fixed, 2026-12-23, `b5547d7`, pushed in build 29** (785 tests). Dropbox's docs don't rule out a damaged upload and recommend a
  checksum, so every upload now carries its `content_hash`: Dropbox refuses a file that arrived cut off or changed, what was
  there stays, and it is sent again at the next sync (`contentHash`, `upload` in `backends/dropbox-store.ts`; DESIGN.md
  "Dropbox notes"). The hash was checked against openssl; the refusal only with the fake Dropbox. Not tried: real Dropbox
  accepting the hash (check 55), the native apps.
- **O3 fixed, 2026-12-23, pushed in build 30** (788 tests). A sync now sends the text first, then the photos
  (the user's choice), so a slow photo no longer holds back text; what the text sync did is saved before the photos start
  (`syncAll.ts`, `onText` in `manager.ts`; DESIGN.md "Images in a sync run"). Tried in the pane on 127.0.0.1:5173 with the fake
  Dropbox and a photo upload that hangs: the text was there, the pill said "Saving…", then the photo followed. Not tried: closing the
  app during a real upload, real Dropbox, two real devices, the native apps.
- **O4 tested, 2026-12-23, committed locally** (792 tests, no app code changed). Files restored in Dropbox after Start over are read in again, photos
  too, and entries written since stay; one rare problem found (see Next steps). With the real Dropbox module on the fake Dropbox;
  not on dropbox.com. Details: findings doc, O4.
- **O4 leftover fixed, 2026-12-23, pushed in build 30.** An old start-over marker put back in Dropbox no longer clears the devices
  (`seenAfter`, `eraseStorage` in `storage/startOver.ts`, `readSeen` / `saveSeen` in `manager.ts`; DESIGN.md "Start over"). Tested with the
  real Dropbox module on the fake Dropbox; nothing to see in the pane; not on dropbox.com, two real devices or in the native apps.
- **Message for photos that never arrive, 2026-12-23, pushed in build 30.** After 3 days "Not synced yet" becomes "Photo hasn't
  arrived"; tapping it and Settings say what to do (`lib/latePhotos.ts`, `showMissing` in `manager.ts`; DESIGN.md "Images in a sync run").
  Tried in the pane on 127.0.0.1:5173 with a throwaway folder and the date set back by hand (phone width dark, desktop light); not with two
  real devices, real Dropbox or in the native apps.
- **Unsaved new notes kept, 2026-12-23, pushed in build 30.** What is typed in "+ Add note" survives leaving the page and a
  restart: "Continue note" on the page and a notice above the search (`lib/newNotes.ts`; DESIGN.md "Unfinished edits"). Tried in the pane
  on 127.0.0.1:5173 (tab change, reload, place made a restaurant with the box open, last entry deleted, save, cancel, discard; phone width
  dark, desktop light); not in the native apps.
- **Notes fold under one line, 2026-12-23, pushed in build 31.** "📝 3 notes ▸" on a person's or place's
  page, folded at the start with 3 or more (`NotesSection.tsx`; DESIGN.md "Notes on people, places and restaurants"). Tried in the pane on
  127.0.0.1:5173 (phone width dark, desktop light); no component tests in this repo.
- **Sync simulation, 2026-12-24, pushed with build 32 (`7f13832`)** (tests only, no app code changed; asked for by the user, idea from LogNotes). Up to 4 devices at random on
  the real manager and database, checked against a separate account of what was typed (`storage/simulate.ts`, rules in
  `.claude/rules/testing.md`). 40 runs in `npm test`, thousands with `npm run simulate`. Broke 13 safeguards on purpose: all caught. It does
  not cover: the screens, unsaved drafts, folders that a sync app delivers late, a switch between storages, two windows on one device, the native apps, the real Dropbox.
  It found four problems, **all fixed since** (what is left of them: docs/LIMITS-AND-IDEAS.md):
  **S1.** devices in different time zones rewrite the same day files for ever: **fixed 2026-12-24, see below**; **S2.** a photo moved across New Year can end up in the wrong year's folder: **fixed 2026-12-24, see below**;
  **S3.** a full photo that only an older version uses is dropped without asking the storage first, also when an entry on
  another device still has it: **fixed 2026-12-24, see below**;
  **S4.** the old journal comes back when another device syncs just while Start over is emptying the storage: **fixed 2026-12-24, see below**.
  Last round: 5,000 new seeds, none failed. An odd failure in a big batch can still be the simulation's own account (most were, while
  it was built); some rounds of 5,000 had one to three. It makes no exception for S1 to S4 any more.
- **S3 fixed, 2026-12-24, pushed in build 32** (852 tests). Before a full photo is dropped to make room, the storage is now
  also asked when only an older version uses it; if the file is gone, this device keeps its copy and sends it when that version is
  brought back (`trimOriginals` in `storage/manager.ts`). The allowance is out of `simulate.ts`; seed 19000507 passes. Of 12,000 new runs one failed,
  **seed 1798120583, also without the fix, not S3**: a false alarm, corrected the same day. A device followed a Start over while an edit
  box was open, and the simulation's own edit box was unknown to the app, so the app could not keep its photo. The simulation now uses
  `openEdits.ts`, as the app does, and a test in `manager.test.ts` shows that the app keeps and sends that photo. With the safeguard taken
  out, the test and the seed fail. 5,250 runs after that, that seed included: none failed.
  Nothing to see in the pane; not tried with real Dropbox, two real devices or in the native apps.
- **S4 fixed, 2026-12-24, pushed in build 32** (865 tests). Start over puts a note in the storage before it empties it; a device that syncs
  meanwhile waits ("Another device is starting over") instead of sending the old journal again (DESIGN.md "Start over"; docs/DECISIONS.md).
  A note left by a crash is believed for 10 minutes. Eight safeguards broken on purpose, all caught. The simulation now lets a device sync right after every
  emptying; without the note 35 of 300 runs fail. Of 3,000 new runs one failed, **seed 1798122400: not S4**, the old code fails the
  same way (docs/LIMITS-AND-IDEAS.md, a photo file deleted by hand). `npm test` now uses seeds 41 to 80, which cover all rare situations. Tried in the pane on
  127.0.0.1:5173 with a throwaway folder (phone width, dark): the pill, the text in Settings, nothing sent, "Saved" after 10 minutes. Not tried with real Dropbox, two real
  devices or in the native apps. **Every device needs this build before anyone starts over.**
- **S2 fixed, 2026-12-24, pushed in build 32** (873 tests). When a photo is not in its entry's year folder, the viewer now also looks in the
  other years (`otherYears` in `storage/originals.ts`, `loadOriginal` in `manager.ts`; DESIGN.md "Images in a sync run"); nothing is moved or deleted. When
  storage stops answering it gives up at once instead of trying every year. The allowance is out of `simulate.ts`: its last check now opens every
  photo with the app's own `loadOriginal`. Without the fix 10 of 400 runs fail, with it none. Of 2,000 new runs one failed: seed 1798122400, the known one, fixed right after (below).
  Still open: docs/LIMITS-AND-IDEAS.md. Not tried in the pane, with real Dropbox, on two real devices or in the native apps.
- **Lost photo after its file was deleted by hand: fixed 2026-12-24, pushed in build 32** (877 tests; seed 1798122400). Cause: a device that had
  taken the photo out of its entry had nothing left that named it, and then took it as "in storage" without asking, so making room dropped the last full
  copy; another device then brought the photo back from an older version. Now storage is asked at the paths this device confirmed earlier (`isStored` in
  `storage/originals.ts`); if the file is gone the copy stays, and is sent when an entry has the photo again. That is one more storage request in a sync, so
  every seed is now another run; the old run, repeated with that request kept out of the random choices, passes. 2,000 new runs: none failed. Not tried in
  the pane, with real Dropbox, on two real devices or in the native apps.
- **S1 fixed, 2026-12-24, pushed in build 32** (887 tests). A day file is left alone when only the times in its headings differ (the user's
  choice; `sameDayFile` in `lib/markdown.ts`, used in `sync.ts`; DESIGN.md "File format"). A real change is still written, once. The simulation's exception is
  gone, and its check is stricter: at the end nobody may write any file, for without that it did not notice when the fix was taken out (now most runs
  fail then). 2,000 new runs: none failed. The Manual has a few words about it, not looked at in the pane. Not tried with real Dropbox, two real devices or
  in the native apps. It stops as soon as one of the two devices has the fix (reasoned, not tested).
- **Erased photo left in another year's folder: fixed 2026-12-24, pushed in build 32** (896 tests). "Delete permanently" (on this
  device and on the others) and "Photos of deleted entries" now look for the photo in every year folder the viewer would try (`inEveryYear` in
  `storage/cleanup.ts`, with `otherYears`; DESIGN.md "Delete permanently"). It deletes only that exact photo, and only when no entry uses it; six safeguards
  broken on purpose, all caught. It costs a few more storage requests for each photo removed. The simulation now checks that erased photos are gone
  from storage: without the fix 1 of 2,000 runs fails, with it none of 2,000, that seed included. What is left: docs/LIMITS-AND-IDEAS.md. Not tried in the pane, with real
  Dropbox, on two real devices or in the native apps.
- **Old copy of an entry in another day's file: fixed 2026-12-24, pushed in build 32** (902 tests). Cause: a sync only rewrote the files it
  had just read, so when an entry turned out to be moved or deleted, a file that had not changed kept the old copy, readable also after a deletion. Now
  the file this device had the entry in is rewritten too; and when the entry was changed here during that sync, the file is read again at the next
  (`sync.ts`, `applySynced` returns what it skipped; DESIGN.md "Sync rules"). The simulation's exception for these copies is gone: every entry must be in
  exactly one file. Before the fix 2 of 2,000 runs failed that, with it none of those, nor of 6,000 new ones. A false alarm in the simulation ("Delete
  permanently" refused during a start-over) is corrected too. Copies left behind earlier are not looked for (docs/LIMITS-AND-IDEAS.md). Not tried in the
  pane, with real Dropbox, on two real devices or in the native apps.
- **Sync interview, 2026-12-24** (build 33; no code changed): two agents playing users asked 26 questions in three rounds, one with the code answered, the moderator checked with
  tests. Eleven problems confirmed (N1 to N11; 15 failing tests, controls pass), some smaller ones only read, four questions open. Tests use stores in memory: nothing was tried
  with real Dropbox, on devices or in the native apps. Details: [docs/SYNC-FINDINGS-2026-12-24.md](docs/SYNC-FINDINGS-2026-12-24.md); the queue is under Next steps.
- **N1 fixed, 2026-12-24, not pushed** (937 tests). A photo that was never sent, and that another device took out of the entry, is no longer deleted after 30 days: the
  old version with it stays, says why (Settings > Replaced versions, and "Older version"), and goes when the person brings it back (then it is sent) or deletes it (the question
  warns). Removing a photo that has not arrived says that it will not be sent any more, instead of "The photo file itself is kept". Failing-then-passing tests (database, and
  with the real sync on a store in memory), mutation-checked; `npm run simulate`: 2,000 runs, 1 failed (seed 1798137478), and that seed fails the
  same way without this change (see N4 under Next steps); the simulation hardly reaches the 30 days, so the tests are what covers this. In the pane on 127.0.0.1:5173 with made-up data, "Files inside this
  browser" and a version 40 days old: it stayed after a reload, one whose photo was stored went; all wordings at phone width, dark. Not tried with two real devices, real
  Dropbox or in the native apps. A photo already deleted by the old rule cannot come back. It counts on a device once that device has the new build.
- **N11 fixed, 2026-12-24, not pushed** (938 tests). Each photo's thumbnail is sent right after the photo, no longer all thumbnails last, so when the app is closed halfway other
  devices show "Not synced yet" only for photos that did not get through (`wantedFiles` in `storage/attachments.ts`). What is left: closed between a photo and its own thumbnail, that one
  photo still looks missing until the next sync of the device that added it, or until it is opened. Failing-then-passing test with stores in memory; `npm run simulate`: 2,000 runs, 1 failed, the known seed 1798137478
  (see N4). Not tried in the pane (nothing on screen changed), with real Dropbox, on two real devices or in the native apps. It counts once the sending device has the new build.
- **N2 fixed, 2026-12-24, not pushed** (945 tests). When another device erased an entry for good that has changes here that were never sent, or an open or unfinished edit box, the text
  stays on this device and the notice above the search asks: Save as a new entry, or Erase (`keepErased` in `lib/openEdits.ts`, `applySynced` in `lib/db.ts`, `UnfinishedEdits.tsx`; DESIGN.md
  "Unfinished edits"). The erased entry stays erased; photos are sent again when saved as new. Failing-then-passing tests with the real sync on a store in memory, mutation-checked. The
  simulation answers the question now too; `npm run simulate`: 2,000 runs, 1 failed, the known seed 1798137478 (see N4). In the pane on 127.0.0.1:5173 with "Files inside this browser"
  and `purged.json` written by hand: both questions after a restart, Save as new, Erase, phone width, dark. Not tried with two real devices, real Dropbox or in the native apps.
  What is left: docs/LIMITS-AND-IDEAS.md (this device synced between the deletion and the erase: no question). It counts once the device with the unsent writing has the new build.
- **N3 fixed, 2026-12-24, not pushed** (954 tests). "Delete permanently" writes the entry's photos down, erases the text and this device's copies, then removes the files from storage; what
  fails is said ("1 photo could not be removed from Dropbox yet …") and every later sync goes on until it is gone, also after a restart (`purgeDeleted` in `storage/manager.ts`, `purgeLocal` in
  `lib/db.ts`; DESIGN.md "Delete permanently"). "Nothing was erased" is now said only when it is true, also with a full storage. Found along the way: with Dropbox the quick "anything
  changed?" check would have skipped the retry until something else changed; now a full sync follows while photos are left. Failing-then-passing tests, mutation-checked.
  `npm run simulate`: 2,000 runs, 1 failed, the known seed 1798137478 (see N4). In the pane on 127.0.0.1:5173 with "Files inside this browser" and a deletion made to fail: the message, phone
  width, and an ordinary sync finishing it. Not tried with real Dropbox, on two real devices or in the native apps.
- **N5 fixed, 2026-12-24, not pushed** (959 tests). "Delete permanently" after Stop, or with another storage in use: the photos are written down for the storage used before too, and the
  first sync after connecting it again removes them there. Until then the question and the message say that a copy can still be there and on other devices (`usedBefore` in
  `storage/manager.ts`, `elsewhereNote` in `lib/purge.ts`; DESIGN.md "Delete permanently"). It warns, it does not refuse. Failing-then-passing tests, mutation-checked. The simulation now
  also erases between Stop and connecting again; `npm run simulate`: 2,000 runs, 0 failed (the known seed 1798137478 still fails, see N4). In the pane on 127.0.0.1:5173 with "Files inside this
  browser": question, message, phone width, and the photo gone after connecting again. Not tried with real Dropbox, on two real devices or in the native apps.
  What is left: docs/LIMITS-AND-IDEAS.md (another account or folder of the same kind).
- **N4, part 1 fixed, 2026-12-24, not pushed** (960 tests). When an erase arrives from another device, photos that only an old version of the entry had on this device are removed from
  storage too, thumbnail included (`syncOnce` in `storage/sync.ts`, `addOldPhotos` in `lib/db.ts`; DESIGN.md "Delete permanently"). One that another entry uses stays. Failing-then-passing
  test with the real sync on a store in memory, mutation-checked. `npm run simulate`: 2,000 runs, 0 failed; the known seed 1798137478 still fails, so this was not its cause. Not tried in the
  pane (nothing on screen changed), with real Dropbox, on two real devices or in the native apps. It only helps when a device still has that old version (30 days); the rest is part 2.
- **N4, part 2 fixed, 2026-12-24, not pushed** (968 tests). Each device remembers which photos were taken out of an entry, here or through a sync (`had:<entryId>` in `meta`, `rememberTakenOut` and
  `withEveryPhoto` in `lib/db.ts`; DESIGN.md "Delete permanently"). An erase, here or arriving, removes those too, from storage and from the device; one that another entry uses stays.
  Failing-then-passing tests, mutation-checked. The simulation now also checks that photos taken out before the erase are gone; `npm run simulate`: 2,000 runs, 0 failed (the known seed
  1798137478 still fails). In the pane on 127.0.0.1:5173 with "Files inside this browser" (called from the console): the photo taken out went, the shared one stayed. Not tried with real Dropbox, on
  two real devices or in the native apps. Photos taken out before this build stay unknown (docs/LIMITS-AND-IDEAS.md), so it counts for what is taken out once a device has it.
- **N6 fixed, 2026-12-24, not pushed** (976 tests). Start over keeps the list of entries erased for good: `eraseStorage` writes the ids back before the marker, and every device keeps
  the empty rows of those entries (`eraseLocalJournal`; DESIGN.md "Start over"). So an old file put back later, or "Keep everything" on a device that was stopped, no longer brings them back. What stays
  after a Start over is each erased entry's id and times, no text. The "Only in this browser" badge ignores those rows. Failing-then-passing tests, mutation-checked. The simulation now expects erased entries and
  their photos to stay gone after a Start over: 2,000 runs, 0 failed (the known seed 1798137478 still fails). It never puts old files back after a Start over, so it does not notice when this fix is
  taken out; the tests do. In the pane on 127.0.0.1:5173 with "Files inside this browser" (called from the console): the old day file put back brought only the other entry back. Not tried with real
  Dropbox, on two real devices or in the native apps. A Start over from a device with an older build still loses the list in storage, until a device with this build syncs.
- **N7 fixed, 2026-12-24, not pushed** (980 tests). A date that is wrong for a moment no longer deletes the older versions: `expireVersions` (`lib/db.ts`) notes on the version when it first found
  the 30 days over (`overSince`) and deletes at a look at least 24 hours later; a look at the right date forgets the note (DESIGN.md "Replaced versions"). The note is on the row, not in `meta` as
  planned, so it goes with the version. Failing-then-passing tests, mutation-checked; 2,000 simulation runs, 0 failed. Not looked at in the pane (nothing in the UI changed), not tried on a real
  device or in the native apps. A clock that stays wrong for a day or more still deletes them (docs/LIMITS-AND-IDEAS.md).
- **N8 fixed, 2026-12-24, not pushed** (988 tests). After a Start over on another device, the old journal no longer comes back without a question when the same folder is chosen again (after Stop, after another
  storage, or while it is in use), or when an account is used again after another one (first the question about the account, then the one about the start-over). What a device knows is now kept per account, so "Clear this
  device" keeps what that account never got (DESIGN.md "Start over"; limits in docs/LIMITS-AND-IDEAS.md). Failing-then-passing tests, mutation-checked; 2,000 simulation runs, 0 failed. The simulation now also starts over while a
  device is stopped, answers the question, and no longer takes a start-over that broke off right after the emptying for a finished one (seed 1798142133). In the pane on 127.0.0.1:5173, with a throwaway folder inside the browser in
  place of the folder picker: the question came, nothing was sent before the answer, "Clear this device" kept and saved only the new entry. The account half was only tested with a fake sign-in. Not tried with real Dropbox,
  a real folder, on two real devices or in the native apps.
- **N9 fixed, 2026-12-24, not pushed** (990 tests). Stop pressed while a sync is writing day files or sending photos ends it there: the sync gets the store through `whileOurs`
  (`storage/manager.ts`), which refuses every request once this window has let go of it (DESIGN.md "Start over", last lines). Nothing of that sync is saved as sent: the entries stay
  unsent and no photo counts as stored. Two failing-then-passing tests (day files, photos), mutation-checked. `npm run simulate`: 2,000 runs, 1 failed, seed 1798143810, the same
  message as the known seed 1798137478, and it fails the same way without this change. Not looked at in the pane (nothing on screen changed); not tried with real Dropbox, on a
  device or in the native apps. What is left: the one file or photo being sent at that moment can still arrive (docs/LIMITS-AND-IDEAS.md). Another storage chosen during a sync
  still waits for that sync to finish, as before.
- **The small messages done (item 11), 2026-12-24, not pushed** (997 tests). (a) When the database refuses a new entry, the box says "Not saved: this device is full. Free some space, then
  try again. What you typed is still in the box."; a failed Delete or a failed save of an edit says it in a message box (`lib/failure.ts`, tested; `Capture.tsx`, `EntryItem.tsx`). The edit was not in
  the queue, it is the same three lines. (b) When the unsaved entry can't be written down (localStorage full or blocked), the box says that it is lost if the app is closed (`draftKept` in
  `lib/draft.ts`, failing-then-passing tests). (c) A Start over that this device began and that was cut short shows "Start over didn't finish" in the header and in Settings at the next sync
  (`startOverBrokeOff`, set in `waitForStartOver` in `storage/manager.ts`; failing-then-passing tests, one for when it must not show; not mutation-checked, it only sets a notice). The notice is in
  memory only: closed before OK, it is gone. `npm run simulate`: 2,000 runs, 1 failed, the known seed 1798143810 again. In the pane on 127.0.0.1:5173, with the writes made to fail by hand and
  "Files inside this browser": all five messages, the retry that saves, the badge, the notice and its OK; desktop width, dark only. Not tried on a really full device, at phone width, on a phone
  or in the native apps.
- **The words done (item 12), 2026-12-24, `5819b6b`, not pushed** (997 tests, no logic changed). The question about another account now says that the two become one journal and that going back
  does not separate them (N10; `askOtherAccount` in `storage/manager.ts`). The hint under "Delete permanently" names the version history of the day file for the text and "Deleted files" for the
  photos (`DeletedEntriesCard.tsx`). The Manual (`ManualCard.tsx`): the website and the web app installed from the same browser are one journal; after "Use this account"; the way back from a wrong
  account; putting an export back (the folder module on a computer); a lost or stolen phone. The user read all wordings and said yes. Only the Manual was looked at in the pane (127.0.0.1:5173,
  desktop, dark); the question and the hint need Dropbox to show. **Reasoned from the sync rules, never tried:** the way back from a wrong account, and putting an export back. From memory, not looked
  up: Dropbox keeping versions "30 days or longer, depending on your plan", and where it lists connected apps. Seen in the pane: 127.0.0.1:5173 has a storage connected from an earlier session ("Saved"); left alone.
- **Next steps** (one per turn: a failing test first where logic changes, checks, local commit, then ask).

  **1. The sync interview queue is finished** (all queued by the user, 2026-12-24; N1 to N11 and items 11 and 12 are done, not pushed). **Start here: ask about pushing build 34** (raise `BUILD_NUMBER`), then the small things left under item 6, or "Mentioned together with" below. Evidence and fix ideas: [docs/SYNC-FINDINGS-2026-12-24.md](docs/SYNC-FINDINGS-2026-12-24.md).
     Failing tests, same ids: [docs/SYNC-FINDINGS-2026-12-24-tests.txt](docs/SYNC-FINDINGS-2026-12-24-tests.txt) (its top says how to run them; move each into the real test file with its fix). The approaches are Claude's
     recommendations: the user queued the fixes, but did not choose between the options in that doc one by one. For those marked **(say first)**, tell them in a line or two what will change before building.
     Read `.claude/rules/data-safety.md` first; after each fix run `npm test` and `npm run simulate`.
     1. to 5. **N1, N11, N2, N3 and N5: done, not pushed** (see Current state). A push would be build 34: ask first, and raise `BUILD_NUMBER`.
     6. **N4: done, both parts, not pushed** (see Current state).
        - Still open, not looked into: simulation seed 1798137478, `.thumbs/0000000000000002.webp was deleted for good, but is still in storage`. From the steps it looks like two entries had the photo: one was
          erased, and the other lost the photo later. Then the photo may have left the erase list because the other entry still used it (a guess: `erasePhotos` drops such photos from the list). Not caused by N1
          (build 33's code fails it too); still fails after N3, N4, N5, N7, N8 and N9 (the same message). A second seed with the same message: 1798143810 (found with N9, fails without it too). Repeat it: `SIM_SEED=1798137478 npx vitest run simulation`. `npm run simulate` starts at the current time in seconds, so one that
          passes does not mean it is fixed.
        - Proposed, small: `npm run simulate` took 102 seconds with its 8 parts of 250. The same 2,000 runs as 16 parts of 125 took 43 to 58 seconds on this PC (5 runs; 32 threads, 15 GB in WSL). `SIZE` in `scripts/simulate.mjs`.
          Also proposed: a time limit for each part there. A seed that hangs (2026-12-24, a mistake in the simulation) now holds up the whole run for ever and is not named.
        - Proposed, small: let the simulation put an old day file back after a Start over, so that it covers N6 too.
     7. **N6: done, not pushed** (see Current state).
     8. **N7: done, not pushed** (see Current state).
     9. **N8: done, not pushed** (see Current state).
     10. **N9: done, not pushed** (see Current state).
     11. **Small, together: done, not pushed** (see Current state).
     12. **Words only: done, not pushed** (see Current state).
     **Not queued, on purpose** (now in docs/LIMITS-AND-IDEAS.md): code against N10, a clock that is set right before the first upload, a date change that loses against a text edit. Too rare for what they would add to the sync.

  **2. The code review of 2026-12-24 is finished:** C1 to C9 are fixed, pushed and in build 33, web and apps ([docs/REVIEW-2026-12-24.md](docs/REVIEW-2026-12-24.md)). A window still
     on an older build takes no turns, so C1 and C2 count once every window has build 33. The minor notes at the end of that doc have no fix decided: ask first.

  **Then:**
  3. **"Mentioned together with"** (it only reads entries, no sync or file format change): a person's or place's
     page shows the people and places that appear most in the same entries; a tap opens that one's page. Start in
     `src/components/TagPage.tsx` (`hits` already holds the page's entries) with a new tested helper in `src/lib/`, run
     `npm test`, then look at it in the pane (docs/TESTING-IN-PANE.md). **Ask before building:** Claude proposed the top 5 people and top 5 places, without
     events and plain tags. The user said "Not now" earlier on 2026-12-24; asked again after the two fixes, they wrapped up without answering.

  Proposed, not picked by the user (ask first):
  1. **Month review**, like the Week review (docs/LIMITS-AND-IDEAS.md).
  2. **Share a photo into the app** from the phone's gallery (text sharing exists: `pwa-manifest.ts`; needs a look at what
     the service worker must do).
  3. **Photos on notes** (docs/LIMITS-AND-IDEAS.md): touches sync, so read `.claude/rules/data-safety.md` first.
  4. **A new backup zip**: the newest is build 26 (2026-12-17), seven builds behind.

  Standing:
  - **O2 checked by the user on the website, 2026-12-23** (build 31, incognito, no Dropbox): text typed in a new entry was still
    there after Back and returning; for an edit they said "looks good". Which device was not said; not tried in the Android app
    (build 33 is installed there since 2026-12-24, with the kept drafts).
  - **Real Dropbox is untested since build 29** (check 55, the upload checksum), now in the apps too. The user skips the Dropbox checks (2026-12-23,
    worried about their files): don't press for them. Checks 44 to 59 can be done on the website now.
  - Smaller things seen are listed in the findings doc ("Smaller, also seen").

  Then the older list:
  1. **Ask the user** (once, not pressing): whether they copied the build 33 `.exe` to their real copy, and whether the phone (build 33) shows their entries, syncs and exports. Export on the
     Pixel: "Saves with right name" (2026-12-17).
  2. **Fix 10:** on hold: the user chose "leave it for later" (2026-12-17). Their app id edits stay uncommitted in the
     app repo; commit around them (stage with the committed package line / app id, as for `be3a5c5`). Don't raise it
     again unless the user does.
  3. Proposed, after the review: the update-banner test, the separate
     Dropbox app for development, or whatever the user brings. (New backup zip: done 2026-12-17.)
  (Edit-twice glitch: canceled by the user, 2026-11-30.)
- **Waiting on the user** (built and pushed; not verified until they say so; full wording of each check: the same number in the archive):
  - **60 A photo in a note** (C3, build 33, live since 2026-12-24): Journal > Note, paste a screenshot. The box should say "A note is text only, so 1
    was left out.", and no photo should appear.
  - **59 Folded notes and 58 Unsaved note: passed on the website**, 2026-12-23 (the user, build 31, incognito: "I see the 3
    notes thing", "looks good"). Not tried: the unsaved note after closing and opening the app; the native apps.
  - **All checks below that need Dropbox: skipped by the user** (2026-12-23), so still not verified. Don't ask again.
  - **57 Photo hasn't arrived** (build 30; only if it comes up): if a photo from the other device is still missing after
    3 days, its box should say "Photo hasn't arrived", and tapping it should say what to do.
  - **56 Text before photos** (build 30; with Dropbox): on the phone save an entry with a big photo and close the app right
    away, while it says "Saving…". The other device should show the text, with "Not synced yet" for the photo. Open the phone app
    again and wait for "Saved": the photo should follow.
  - **55 Saving still works** (build 29; with Dropbox): save an entry with a photo. The pill should go to "Saved",
    and the entry and photo should open on the other device. (Every upload now carries a checksum Dropbox compares.)
  - **54 Start over and Stop** (build 28; **test data only, never the real journal: Start over erases everything in
    Dropbox**; needs a second Dropbox account and two devices or browsers): sync both, press Stop on B and write an entry there,
    Start over on A, then connect B again. B should ask; "Clear this device" should leave only the new entry, on both.
  - **53 Another Dropbox account** (build 28; only if you have a second Dropbox account, on a device with test data):
    Settings > Stop, then connect Dropbox signed in as the other account. The app should ask; press Cancel. The other
    account should have no journal files. Then connect your own account again: no question.
  - **52 Wrong clock** (build 28; with Dropbox, on one device): turn off automatic time and set the clock 1 hour
    ahead, save a test entry and wait for "Saved". A notice should say "about 60 minutes ahead". Set the
    time back to automatic and save another: it should go. Delete the test entries.
  - **51 Backup reminder with Dropbox** (build 27): on a device that hasn't exported for 14 days (or
    never), a notice above the journal should say "Export makes a copy that is separate from Dropbox". "Back up now" opens
    Settings; after an Export it should be gone for 14 days; "Later" hides it for 7.
  - **50 Trouble with saving** (build 27, on the phone): airplane mode on, write and save an entry. While
    the keyboard is up a red "No connection" should show at the top; after "Done typing" the pill should say "No connection ·
    1 change waiting". Airplane mode off: it should go back to "Saved".
  - **49 Not synced notice** (build 27): sync once, put the phone in airplane mode and open the app a day
    or more later. The notice should name the day; back online, "Try again" should make it go away.
  - **48 Replaced version** (build 27, on both devices): change an entry's text on the PC and let it sync,
    then open the phone. On the phone the entry should have "Older version" with the old text; "Bring back" should bring the old
    text back on both. Settings > Replaced versions should list it too.
  - **47 Unfinished edit is kept** (build 27): press Edit on an entry, type something, open Settings, then
    close the app (Android: swipe it away) and open it again. A notice at the top should lead back to it, and "Continue
    editing" should show what you typed. Also: delete that entry on the other device and sync; the text should be offered back.
  - **46 Edited in two places** (build 27, on both devices): open an entry with Edit on the PC and type
    something; on the phone change the same entry and let it sync; wait until the PC has synced, then press Save there. It
    should show the phone's version and ask which one to keep.
  - **45 Erased photos** (build 27, on both devices): phone in airplane mode, add a photo to a test entry;
    on the PC delete that entry and "Delete permanently"; phone online again. The photo should be in neither
    `<year>/images` nor `.thumbs` in Dropbox, and other photos should still open.
  - **44 Unsaved entry is kept** (build 27): type without saving, then open Settings and come back; close
    the app (Android: swipe it away) and open it again; "Sign in to Dropbox again". The text and photos should still be there.
  - **Build 26 (2026-12-17), pushed both repos:**
     - **Fix 9 (read-only `journal-data`):** app repo `3d258c8`: `portable_data_dir` writes and deletes a probe file
       (`.write-test`). Compiles; a normal start leaves no probe file. The read-only case itself is untried.
     - **Android Export** (found by the user on build 25, 2026-12-17): "Export with photos" saved as `invalid.zip` (the
       browser save dialog, `showSaveFilePicker`, reaches wry's `onShowFileChooser`, which passes no name; the Pixel's
       WebView is 158), and "Export as Markdown" (`<a download>` on a `blob:` URL) did nothing at all: neither wry nor
       Tauri sets a DownloadListener. Fix, option A chosen by the user: app repo `be3a5c5` adds
       `window.InterstitialSaver` in `MainActivity.kt` (`onWebViewCreate` + `addJavascriptInterface`; Android's Save
       dialog via `CreateDocument("application/zip")` with the name filled in; base64 chunks; only `tauri.localhost`);
       web repo `19bfd0c` adds `src/lib/saveFile.ts` (tested), used by both Export buttons and Start over's backup.
       In an Android app without the saver the Markdown export falls back to the save dialog. Desktop is unchanged
       (checked in the pane on 4173: the download is named `interstitial-diary-<date>.zip`, the backup date is set).
       It compiles (Actions). **Confirmed by the user on the Pixel, build 26 (2026-12-17): "Saves with right name"**, so
       the saver is there on the first launch (`onWebViewCreate` runs early enough). Not reported point by point: which
       button(s), Cancel (no file, backup date unchanged), a big photo export.
     The commits left the user's uncommitted app id edits (fix 10) unstaged: `MainActivity.kt` and `README.md` were
     staged from the working copy with the committed package line / app id put back. They are still uncommitted.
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
- **Git:** web repo `main` is pushed up to build 33 (`fae197d`, 2026-12-24); 27 commits after it are local (N1 to N9, N11, the small messages, the words of item 12 and notes): a push would be build 34, ask first and raise `BUILD_NUMBER`. App repo `main` is pushed up to `510b13e`; the user's app id edits are uncommitted there. Check `git status -sb` for anything newer; `scratch/` is gitignored and temporary. The spelling hook is on
  (`git config core.hooksPath .githooks`; a fresh clone needs that line once).
- **Backup:** newest is `Interstitial-Diary-archive-2026-12-17.zip` in the Claude session folder (build 26, made on the
  user's request: both repos' source and full history bundles, the app repo's uncommitted app id edits as a patch, Claude's
  notes and memory; no signing key; about 1.9 MB). Restore tested: each bundle verified and cloned (HEAD and source
  match), the web clone's `npm ci && npm test` passed (561). It sits on the same disk as the repos: the user should copy
  it elsewhere. The 2026-11-19b zip is no longer in the session folder (the user moved or removed it). Offer a new dated
  one after big changes.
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
| [docs/DROPBOX-SYNC-FINDINGS.md](docs/DROPBOX-SYNC-FINDINGS.md) | The 2026-12-23 interview: each queued Dropbox sync problem with evidence, fix ideas and proof tests |
| [docs/SYNC-FINDINGS-2026-12-24.md](docs/SYNC-FINDINGS-2026-12-24.md) | The 2026-12-24 sync interview: N1 to N11 with evidence and fix ideas; its proof tests are in the `-tests.txt` beside it |
| [docs/REVIEW-2026-12-24.md](docs/REVIEW-2026-12-24.md) | The 2026-12-24 code review: C1 to C9 with evidence, how to prove each and fix ideas |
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
  Wrapped up for a new session: the open fixes are queued in Current state with where to start each.
- 2026-12-17: fix 4 committed locally: renaming a tag now catches `#wip-` and `#before/#after` (`replaceTag`).
- 2026-12-17: fix 5 committed locally: a double Save adds one entry (`oneAtATime`), checked in the pane too.
- 2026-12-17: fix 6 committed locally: a `tombstones.json` that is not an object no longer stops sync (`parseTombstones`).
- 2026-12-17: fix 8 committed locally: `last:1m` / `last:1y` at a month's end use the shorter month's last day (`relativeFrom`).
- 2026-12-17: pushed as build 25 on the user's request (the seven review fixes, deploy green); apps rebuilt with it (run
  50201206094) and copied to `builds\`. Wrapped up: the next steps are queued in Current state.
- 2026-12-17: the user confirmed the time zone design (UTC weighed, rejected) and that the build 25 `.exe` works on their
  real Windows copy. Build 25 installed on the Pixel (adb, data kept); trying it and the Android Export check are theirs.
- 2026-12-17: Android Export works but saves as `invalid.zip`: fix 7 closed with no change, the name fix queued for the
  app repo with fix 9.
- 2026-12-17: Markdown export does nothing in the Android app, so fix 7 was reopened. Built option A (the user's choice):
  an Android save function (app `be3a5c5`) and `saveFile.ts` (web `19bfd0c`; backup date only when saved); fix 9 in the
  app repo (`3d258c8`). All local, not pushed; 561 tests.
- 2026-12-17: pushed as build 26 on the user's request (web `41beb1e`, deploy 50207328648; app `be3a5c5`, run
  50207510918, all green); APK and `.exe` copied to `builds\`, the `.exe` started from a scratch copy.
- 2026-12-17: build 26 installed on the Pixel (adb, data kept); the user: Export "saves with right name".
- 2026-12-17: app id change put on hold by the user. New backup `Interstitial-Diary-archive-2026-12-17.zip` (restore tested).
- 2026-12-23: interview on Dropbox sync (no code changed): 4 problems confirmed, 7 read in the code, 4 open; written up
  in docs/DROPBOX-SYNC-FINDINGS.md and queued in Current state on the user's request.
- 2026-12-23: F1 fixed and committed locally: photos are sent again when a day file vanished from storage, and storage is
  asked before a full copy is dropped (`forgetStored`, `isStored`). Next in the queue: F2 (unsaved draft).
- 2026-12-23: F2 fixed and committed locally: the unsaved new entry survives leaving the journal and a restart (`lib/draft.ts`).
  Next in the queue: F3 (a photo left in storage after "Delete permanently").
- 2026-12-23: F3 fixed and committed locally: "Delete permanently" removes the photos on the other devices and in storage too
  (`erasePhotos`). Next in the queue: F4 (time zone change plus a text edit).
- 2026-12-23: wrapped up for a new session: F4 is queued with where to start. Nothing pushed (F1 to F3 wait for build 27).
- 2026-12-23: F4 fixed and committed locally: an edit after a time zone change keeps the entry in its one day file
  (`editEntry`). Next in the queue: R1 (the edit box saves over a newer version; the user decides how first).
- 2026-12-23: R1 fixed and committed locally ("warn", the user's choice): Save stops and shows the newer version (`saveEdit`,
  `saveNote`). Next in the queue: R1b (an open edit is lost; the user decides first).
- 2026-12-23: R1b fixed and committed locally: unfinished edits are kept and offered back when the entry was deleted
  (`lib/openEdits.ts`). Next in the queue: R2 (a design question for the user first).
- 2026-12-23: R2, first half, built and committed locally: replaced versions are kept for 30 days (`lib/versions.ts`; the
  user chose the list, the places in the app and the 30 days). Next: the "not synced since" hint, after asking.
- 2026-12-23: R2, second half, built and committed locally: the "hasn't synced since" notice (`lib/behind.ts`). Next: R3.
- 2026-12-23: Session wrapped up (F4, R1, R1b, R2 done; nothing pushed). The user starts R3 in a new session.
- 2026-12-23: R3, first part, built and committed locally: the pill says why a sync failed and counts what waits; a warning
  in the phone's typing bar (`storage/statusText.ts`). Next: the backup reminder with Dropbox (every 14 days, decided).
- 2026-12-23: Session wrapped up (R3's first part done, `c39cf7d`; nothing pushed). The user starts R3 (d) in a new session.
- 2026-12-23: R3 (d) built and committed locally: the backup reminder shows with Dropbox or a folder too, every 14 days
  (short wording and "right away", the user's choices). R3 is done. Next in the queue: R4 (a wrong clock).
- 2026-12-23: pushed as build 27 on the user's request (`baa3daa`, deploy run 51465647034 green, the live script has the
  new reminder text). The native apps are still build 26.
- 2026-12-23: Session wrapped up (R3 done, build 27 live; the app rebuild declined for now). The user starts R4 in a new session.
- 2026-12-23: R4 done and committed locally (`add3bbc`): the wrong-clock limit is written down, and a notice warns about it with
  Dropbox (the user's choice). Next in the queue: R5 (a different Dropbox account; ask first).
- 2026-12-23: Session wrapped up (R4 done, `add3bbc`; not pushed, build 28 would be next). The user starts R5 in a new session.
- 2026-12-23: R5 fixed and committed locally (`2d53f5c`): a different Dropbox account is asked about before anything is copied, also
  after Stop (the user's choices). Next in the queue: R6 (signing in again undoes Start over).
- 2026-12-23: Session wrapped up (R5 done, `2d53f5c`; R4 and R5 not pushed, build 28 would be next). The user starts R6 in a new session.
- 2026-12-23: Short session, no code changed, nothing pushed. R6 is still next, and its three questions are not answered yet.
- 2026-12-23: R6 fixed and committed locally (`1ee58a5`): signing in again follows a start-over, unsent entries are kept, and after Stop
  it asks (the user's choices). Next in the queue: R7 (a damaged day file; ask first).
- 2026-12-23: R7 fixed and committed locally (`5a94581`): clear damage in a day file is repaired (the user's choice: only clear
  damage, no notice). Session wrapped up (R6 and R7 done; R4 to R7 not pushed, build 28 would be next). Next: ask about the push,
  then O1.
- 2026-12-23: pushed as build 28 on the user's request (`595c252`, deploy run 51483833025 green, R4 to R7). O1 looked at (docs and code
  only): a half-written file is unlikely but not ruled out by Dropbox; sending a checksum is proposed, the user decides.
- 2026-12-23: O1 fixed and committed locally (`b5547d7`): every Dropbox upload carries a checksum. Next: ask about build 29, then O2 to O4.
- 2026-12-23: pushed as build 29 on the user's request (`b8f6dd7`, deploy run 51488082284 green): O1. Next: O2 to O4; ask about the app rebuild.
- 2026-12-23: Session wrapped up (builds 28 and 29 live, O1 done). Queued: O3, then O4; the app rebuild after check 55.
- 2026-12-23: O3 confirmed by a test (no app code changed): a photo that never finishes before the app is closed holds back all
  text. The user decides about "text first". Check 55 and O2 not tried yet; the user wants to keep developing.
- 2026-12-23: O3 fixed and committed locally: text first, then photos (the user's choice). Next in the queue: O4.
- 2026-12-23: the user chose to go on without pushing. O4 tested: restored files come back; one rare problem recorded, the user decides.
- 2026-12-23: that problem fixed and committed locally (the user's choice): old start-over markers are ignored. O3, O4 and this wait for build 30.
- 2026-12-23: tag rename fixed and committed locally: it reaches deleted entries too, without touching their deletion time.
- 2026-12-23: "Photo hasn't arrived" after 3 days built and committed locally (`lib/latePhotos.ts`). Not pushed: O3, O4, the start-over fix,
  the tag rename and this wait for build 30.
- 2026-12-23: unsaved new notes ("+ Add note") are kept, built and committed locally (`lib/newNotes.ts`). Waits for build 30 too.
- 2026-12-23: pushed as build 30 on the user's request (`fc601ac`, deploy run 51495611813 green). Next: check 55 with 56, then ask about the app rebuild.
- 2026-12-23: notes on a person's or place's page fold under one line, committed locally. The app rebuild waits for the user's photo check (55, 56).
- 2026-12-23: pushed as build 31 on the user's request (`e31bf27`, deploy run 51498783280 green). Next: the user's photo check (55, 56), then the app rebuild.
- 2026-12-23: the user checked O2, 58 and 59 on the website in incognito: all fine. They skip the Dropbox checks; the app rebuild is on hold.
- 2026-12-23: Session wrapped up (builds 30 and 31 live, 808 tests pass). Queued as proposals, the user picks: mentioned together with, month review, share a photo in, photos on notes, a new backup zip.
- 2026-12-24: sync simulation built (`npm run simulate`), after LogNotes' example. It found S1 to S4, not fixed.
- 2026-12-24: Session wrapped up (`7f13832` and earlier notes not pushed; tests only, the live site is still build 31). Proposed next: S3, the lost photo.
- 2026-12-24: S3 fixed (the lost photo), committed locally, not pushed. Next: ask the user about S4.
- 2026-12-24: the simulation's edit boxes now use the app's unfinished edits; its one failing seed was a false alarm. Not pushed.
- 2026-12-24: Session wrapped up (S3 fixed, simulation corrected; 852 tests pass, 3 expected to fail; nothing pushed, the live site is still build 31). Proposed next: S4.
- 2026-12-24: S4 fixed (Start over undone by another device's sync), committed locally, not pushed. The user chose the note.
- 2026-12-24: Session wrapped up (S4 fixed; 865 tests pass, 2 expected to fail; nothing pushed, the live site is still build 31). Queued by the user: S2, then the photo lost after a file was deleted by hand, S1, "Mentioned together with".
- 2026-12-24: S2 fixed (a photo left in the old year's folder), committed locally, not pushed. Next in the queue: the photo lost after a file was deleted by hand.
- 2026-12-24: the photo lost after its file was deleted by hand: cause found and fixed, committed locally, not pushed. Next in the queue: S1 (ask the user first).
- 2026-12-24: S1 fixed (endless rewriting between time zones), committed locally, not pushed. The user chose to leave the file alone. Next in the queue: "Mentioned together with" (ask first).
- 2026-12-24: Session wrapped up (S2, the lost photo and S1 fixed; 887 tests pass; nothing pushed, the live site is still build 31). Next: "Mentioned together with", to be decided with the user.
- 2026-12-24: the user wants fixes before the new feature. Queued: the erased photo that stays in storage, then deleted text left in another day's file, then "Mentioned together with".
- 2026-12-24: fixed: an erased photo could stay in another year's folder in storage. Committed locally, not pushed. Next in the queue: deleted text left in another day's file.
- 2026-12-24: fixed: a deleted or moved entry's text could stay in another day's file. Committed locally, not pushed. Next in the queue: "Mentioned together with" (ask first).
- 2026-12-24: Session wrapped up (the erased photo and the old copy fixed; 902 tests pass; nothing pushed, the live site is still build 31). Next: "Mentioned together with", to be decided with the user.
- 2026-12-24: pushed as build 32 on the user's request (`e393777`, deploy green), and both apps built from it (run 51611210038) and copied to `builds\`. The user's plan: a full code review, then a new interview, each in a fresh session.
- 2026-12-24: code review of both repos (nine findings, docs/REVIEW-2026-12-24.md); no code changed, nothing pushed. The user queued the fixes. Next: C1 (two windows syncing at once).
- 2026-12-24: C1 fixed (two windows of one device take turns at syncing); committed locally, not pushed. Next: C2 (Stop in one window does not stop another).
- 2026-12-24: Session wrapped up (C1 fixed; 909 tests pass; two commits not pushed, the live site is still build 32). Next: C2, its starting point is under Next steps.
- 2026-12-24: C2 fixed (Stop, or another storage chosen, in one window counts for all windows of the device); committed locally, not pushed. Next: C3 (a photo pasted while writing a Note is lost).
- 2026-12-24: C3 fixed (a note takes no photos and says so); committed locally, not pushed. Next: C4 (thumbnails of different sizes give an error at every sync).
- 2026-12-24: C4 fixed (a thumbnail another device made counts as done); committed locally, not pushed. Next: C5 and C6 (small screen bugs).
- 2026-12-24: C5 and C6 fixed (canceled Delete, old day in the Journal tab); committed locally, not pushed. Next: C7 and C8 (small, in `lib/attach.ts` and `lib/db.ts`).
- 2026-12-24: Session wrapped up (C2 to C6 fixed; 922 tests pass; nothing pushed, the live site is still build 32). Next: C7, then C8; starting points under Next steps.
- 2026-12-24: C7 fixed (the same new photo twice in one batch); committed locally, not pushed. Next: C8.
- 2026-12-24: C8 fixed (a sync landing while an entry is changed); committed locally, not pushed. Next: C9 in the app repo, or push as build 33.
- 2026-12-24: pushed as build 33 on the user's request (`fae197d`, C1 to C8, deploy green, live script shows 33). The apps are still build 32. Next: C9, then rebuild the apps (ask first).
- 2026-12-24: C9 fixed in the app repo (`510b13e`), committed locally, not pushed, not compiled. Next: push it and rebuild both apps from build 33 (ask first).
- 2026-12-24: app repo pushed (`510b13e`) and both apps built as build 33 on the user's request (run 51634055145), checked and copied to `builds\`. Next: the user installs them and tries one export on the phone.
- 2026-12-24: build 33 installed on the Pixel 9a on the user's request (over build 26, data kept); not opened yet. Next: the user opens it and tries one export.
- 2026-12-24: Session wrapped up (C7 to C9 fixed; build 33 live, both apps built, installed on the Pixel; 930 tests pass; only notes commits are not pushed). Next: the sync interview, brief under Next steps.
- 2026-12-24: sync interview at build 33 (no code changed, nothing pushed): eleven problems confirmed by tests, written up in docs/SYNC-FINDINGS-2026-12-24.md and queued. Next: N1 (ask the user first).
- 2026-12-24: Session wrapped up (sync interview done; the user queued all its fixes, two small limits written down instead; no code changed; 930 tests pass; only notes commits are not pushed, build 33 is live). Next: N1, its starting point is under Next steps.
- 2026-12-24: N1 fixed (old versions with the only copy of a photo stay; honest question before removing a photo that has not arrived). 937 tests pass, not pushed. Next: N11.
- 2026-12-24: N11 fixed (each thumbnail goes right after its photo). 938 tests pass, not pushed. Next: N2 (say first).
- 2026-12-24: N2 fixed (unsent writing in an entry erased elsewhere is kept, and the app asks). 945 tests pass, not pushed. Next: N3.
- 2026-12-24: Session wrapped up (N1, N11 and N2 fixed, 945 tests pass; ten code and notes commits plus this one not pushed, build 33 is live). Next: N3, its starting point is under Next steps.
- 2026-12-24: N3 fixed (an erase that breaks off goes on by itself, and "nothing was erased" is only said when true). 954 tests pass, not pushed. Next: N5 (say first).
- 2026-12-24: N5 fixed (erasing after Stop is finished when the storage is connected again, and the app warns until then). 959 tests pass, not pushed. Next: N4.
- 2026-12-24: Session wrapped up (N3 and N5 fixed, 959 tests pass; nothing pushed since build 33, a push would be build 34). Both parts of N4 queued by the user. Next: N4, part 1, its starting point is under Next steps.
- 2026-12-24: N4, part 1 fixed (an erase that arrives also removes photos only an old version here had). 960 tests pass, not pushed. Next: N4, part 2.
- 2026-12-24: N4, part 2 fixed (photos taken out of an entry earlier go too when it is erased for good). 968 tests pass, not pushed. Next: N6.
- 2026-12-24: Session wrapped up (N4 fixed, both parts, 968 tests pass; nothing pushed since build 33, a push would be build 34). Next: N6, its starting point is under Next steps.
- 2026-12-24: N6 fixed (Start over keeps the list of what was erased for good). 976 tests pass, not pushed. Next: N7.
- 2026-12-24: Session wrapped up (N6 fixed, 976 tests pass; nothing pushed since build 33, a push would be build 34). Next: N7, its starting point is under Next steps.
- 2026-12-24: N7 fixed (a wrong date for a moment no longer deletes the older versions). 980 tests pass, not pushed. Next: N8.
- 2026-12-24: N8 fixed (a start-over is asked about for a folder chosen again and for an account used earlier). 988 tests pass, not pushed. Next: N9.
- 2026-12-24: Session wrapped up (N7 and N8 fixed, 988 tests pass; nothing pushed since build 33, a push would be build 34). Next: N9, its starting point is under Next steps.
- 2026-12-24: N9 fixed (Stop ends a sync that is already sending). 990 tests pass, not pushed. Next: the small messages (item 11).
- 2026-12-24: the small messages done (a failed save or delete, an unsaved entry that can't be kept, a Start over that broke off). 997 tests pass, not pushed. Next: item 12, words only.
- 2026-12-24: Session wrapped up (N9 and the small messages done, 997 tests pass; nothing pushed since build 33, a push would be build 34). Next: item 12 (words only), its starting point is under Next steps.
- 2026-12-24: item 12 done (words only: the other-account question, the Dropbox hint under Delete permanently, five Manual texts; `5819b6b`); the user approved the wordings. 997 tests pass, not pushed. Next: ask about build 34.

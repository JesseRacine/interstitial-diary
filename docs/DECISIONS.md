# Decisions

<!-- One entry per decision: date, decision, reason. Append only. Older decisions live in the plan files and docs/HISTORY.md;
     this file starts on 2026-11-30 with the ones that used to sit in CLAUDE.md. -->

- 2026-11-12: Real Dropbox sign-ins happen in the user's own browser, never in Claude's pane. Why: the pane can't use passkeys.
  Any change other devices must follow (like Start over) has to work for a device that updates *after* the change happened.
- 2026-11-17: Before building a new cloud storage module, check from a real web page, with a real token, that a file can be read
  back (and test a read of a file that exists: an empty folder makes reading look fine). Why: pCloud let a page sign in and save
  but refused reads (download links refused by referrer or without CORS, content calls refusing the OAuth token), so the
  module was stopped. Details: pcloud-plan.md.
- 2026-11-18: The entry box offers only the LAST event's title after `!"`; do not widen it to every title. Why: the user's choice.
- 2026-11-18: The test suite is kept lean (685 to 448 tests): keep the tests that guard entries and photos, prefer table rows
  to many one-line tests.
- 2026-11-19: American conventions everywhere (spelling, month-first dates, Sunday-first weeks, device 12/24-hour clock). The
  saved Markdown files keep their format (`## 09:14`, day-first `#` title); the user said keep as is. Why: the user's request.
- 2026-11-19: HEIC conversion dropped. Why: the user avoids LGPL libraries (heic-plan.md).
- 2026-11-30: Catch-up entries are not marked as written later and the file format has no new syntax. Why: simplest; the
  known side effect (they count as midday in the week review) is accepted. Details: catch-up-plan.md.
- 2026-11-30: The "Edit sometimes needs two presses" glitch is canceled, not to be investigated. Why: the user's call; it was
  never reproduced (docs/LIMITS-AND-IDEAS.md).
- 2026-11-30: `CLAUDE.md` was cut to the standard short layout; the code map, push notes and pane notes moved to `docs/`,
  file-specific rules to `.claude/rules/`. Why: the user's global rule (about 60 lines).
- 2026-12-17: An entry stays in the day file it was written to, even when another device's time zone puts it on another
  day; each device still shows it on its own local day. Kept in a local-only `fileDay`, so the file format is unchanged.
  Why: a code review found that two devices in different zones moved such entries between two files on every sync. The
  other choice (fix the day for good by writing it into the file) would change the file format, which older versions
  could not read. Claude chose this while fixing the review finding; the user confirmed it on 2026-12-17, after also
  weighing UTC day files (rejected: evening entries would land in the next day's file, existing files would be
  reshuffled, and older versions filing by local day would move entries back). Details: DESIGN.md "Time zones".
- 2026-12-17: Review fix 7 ("Export sets the backup date even if no file was saved") is closed with no code change. Why:
  the user tried Export in the Android app (build 25) and a file is saved; the cases left (a browser that blocks the
  download, a canceled Save As) can't be seen by a web page, and asking "Did the file save?" after every export was
  judged not worth it. The Android file name bug found in the same check (saved as `invalid.zip`) is queued for the
  app repo.
- 2026-12-17: That closing was wrong and is undone: in the Android app "Export as Markdown" saves nothing (the web view
  has no download handling) yet set the backup date. Chosen by the user ("option A"): the Android app gets its own save
  function (`window.InterstitialSaver`, MainActivity.kt: Android's Save dialog with the name filled in, the zip streamed
  as base64 chunks), the web app uses it for every export (`src/lib/saveFile.ts`), and the backup date is set only when
  a file was saved. Why: it fixes the empty file name, the Markdown export and fix 7 together. Rejected: a web-only
  stopgap (Markdown through the browser save dialog: saves, but still as `invalid.zip`) and patching Tauri's file
  chooser (wraps Tauri's own web view code; fragile across Tauri updates).
- 2026-12-23: The app looks again for photos in storage at two moments only: right before a full copy is dropped from
  the device, and (all photos) when a synced day file is gone from storage. Chosen by the user. Why: it protects the last
  full copy and costs nothing on a normal sync. Rejected: also checking every photo on "Save now" (about two requests per
  photo, minutes with 1,000 photos), and checking only before a drop (a deleted app folder would come back without photos).
- 2026-12-23: The unsaved new entry is kept on the device across a restart (`localStorage`), not only while the app is open.
  Chosen by the user. Why: "Sign in to Dropbox again" leaves the page, and Android clears apps from memory. Accepted: the
  unsaved text stays readable on that device until it is saved or removed. Open edits of existing entries are left for
  finding R1, because a kept edit makes a clash with a newer version from another device more likely.
- 2026-12-23: "Delete permanently" on one device also removes the entry's photos on the others and from storage, when they
  hear of it at their next sync. Chosen by the user. Why: the warning promises it, and a photo that a device uploaded before
  it heard of the erase had nothing left pointing to it. This loosens "image files in storage are never deleted
  automatically": the user confirmed the erase, but on another device. Rejected: removing them only on the device (a
  photo could stay in Dropbox), and only stopping the upload with a changed warning.
- 2026-12-23: When an entry changed somewhere else while its edit box was open, Save stops, shows the newer version and lets
  the person choose. Chosen by the user ("warn"). Why: neither text is lost without them knowing. Rejected: refusing the save
  (they would have to copy their text out), and refreshing the box (could wipe out what they were typing).
- 2026-12-23: Unfinished edits of existing entries are kept on the device too, and offered back as a new entry when the entry
  was deleted meanwhile. Chosen by the user. Claude's choices while building it: a box does not reopen by itself (it would
  hide the new-entry box when the app starts), and an edit of an entry that is erased for good is forgotten with it.
- 2026-12-23: The version of an entry that a sync replaces is kept on that device for **30 days** (the user's number; 90 was
  proposed), listed in Settings and behind "Older version" on the entry. Chosen by the user. No notice when it happens: most
  replacements are ordinary edits made on another device.
- 2026-12-23: A notice says when a device has not synced for a day or more. Asked for by the user. Claude's choices while
  building it: one day (an open app syncs every few minutes), a Hide button, and it only warns (editing is not blocked).
- 2026-12-23: A wrong clock is written down as a limit, and the app warns about it with Dropbox (it compares the clocks when a
  day file is sent). Chosen by the user. Why: it fixes the cause, and the replaced text is kept for 30 days anyway. Rejected:
  only the written limit, and distrusting stamps far in the future (a device that is behind would distrust good versions, and
  devices could disagree about the winner). Claude's choice while building it: 5 minutes, so small drift does not nag.
- 2026-12-23: Signing in with a different Dropbox account than before stops and asks before anything is copied, also after
  "Stop" (the app keeps the last account's id on the device). Chosen by the user. Why: two journals that were merged cannot
  be taken apart again. Rejected: refusing the other account, and going ahead with only a notice. Claude's choices while
  building it: Cancel has the focus, closing the app counts as Cancel, and an unknown account id does not block.
- 2026-12-23: After "Start over" on another device, a device that signs in again to the same account clears its old entries
  without asking, but keeps and sends what the storage never got; a device that stayed signed in now does the same. After
  "Stop" (or another storage in between) it asks: clear, keep everything, or cancel. All chosen by the user. Why: signing in
  again undid Start over, and clearing everything lost entries that existed nowhere else. Accepted: an old entry with an unsent
  change comes back. Rejected: asking at every sign-in, clearing unsent entries too, and treating Stop as a new device.
  Claude's choices while building it: unsent deletions are not kept, and an unknown account keeps everything, as before.
- 2026-12-23: Sync guards only against clear damage in a day file: a blanked entry is written back, and a broken heading line
  that still shows its id is read as that entry's heading. No notice when a change made in a file is taken over. Both
  chosen by the user. Why: a stray key or a shortened text looks like a real edit, and the old text is kept for 30 days.
  Rejected: also refusing an entry that lost more than half its text (it would undo real edits), and no guard.
- 2026-12-23: Every Dropbox upload carries a checksum (`content_hash`), so Dropbox refuses a file that arrived damaged. Chosen
  by the user. Why: Dropbox's docs don't rule out a damaged upload and recommend it, and the app would not have noticed. Claude's
  choice while building it: a refused file waits for the next sync instead of being sent again at once.
- 2026-12-23: A sync sends the **text first, then the photos** (it was the other way around). Chosen by the user. Why: with short visits on a
  slow connection a photo that never finished held back all text, in both directions. Accepted: another device can show an
  entry before its photo is there. Claude's choices while building it: what the text sync did is saved before the photos start, and
  photos are still sent when the text sync fails (except after a timeout).
- 2026-12-23: A start-over marker that was handled before is ignored when it comes back (files restored in Dropbox). Chosen by the
  user. Claude's choice while building it: every new marker also names the earlier ones, for devices that joined later. Rejected:
  comparing the markers' times, because device clocks can be wrong.
- 2026-12-23: A photo that stays missing gets its own message instead of "Not synced yet" for ever. Asked for by the user. Claude's choices
  while building it: 3 days (a device that is not opened every day should not alarm anyone), and "may be lost", because the app cannot
  know whether the other device still exists.
- 2026-12-23: The checks with the real Dropbox (55, 56 and the older ones) are skipped. The user's choice. Why: they are afraid of losing
  their own files. (The app only has access to its own app folder, but the journal in it is real.) So the upload checksum and "text
  first" stay untested on the real Dropbox, and the native apps stay at build 26 until the user asks for a rebuild.
- 2026-12-24: Sync is also tested by a random simulation of several devices, as in LogNotes. The user's request. Only the method was taken over, not the
  checks: LogNotes keeps both versions of a text, here the newest wins and the replaced one is kept for 30 days on one device.
- 2026-12-24: Start over leaves a note in the storage before emptying it, and other devices wait while it is there (S4). Chosen by the user, with
  the wording and the 10 minutes after which a note is no longer believed. Why: it closes the gap without deleting anything. Rejected: the marker first
  (devices would clear themselves although the emptying can fail, and send everything again), and looking once more afterward for files that came back
  (a device can still be sending then, and it deletes).
- 2026-12-24: A day file is not rewritten when only the times in its headings differ (S1). Chosen by the user. Why: devices in two time zones took
  turns rewriting it for ever, and the file format stays as it is. Rejected: writing the time zone into the file.
- 2026-12-24: Two windows of one device take turns at syncing (C1), with two locks: text, and photos. Claude's choice while building it. Why:
  with one lock an entry could wait minutes for the other window's photos. A window that finds more to do than text waits for both.
- 2026-12-24: Stop, or another storage chosen, in one window counts for all windows of the device (C2). Claude's choice while building it: a window that
  missed it refuses Start over and other erasing instead of following and going on. Why: the person agreed to erase what that window showed.
- 2026-12-24: All fixes from the sync interview (N1 to N11) are queued, chosen by the user. How each is built is Claude's recommendation so far (PROGRESS.md "Next steps"), not a choice of the user's. Left out by
  Claude, told to the user: code against N10, a clock set right before the first upload, and keeping a lost date change. Why: rare, and each would add to the sync.
- 2026-12-24: An old version with the only copy of a photo stays past its 30 days, until the person deletes it (N1). Claude's choice, told to the user before building. Why keep the whole
  version and not just the photo: it is where the person sees the photo and can bring it back or delete it. Rejected: sending photos of old versions too (uses Dropbox space).
- 2026-12-24: Unsent writing in an entry that another device erased for good is kept on this device until the person saves it as a new entry or erases it (N2). Chosen by the
  user. It also replaces the choice of 2026-12-23 that an unfinished edit is forgotten then. Accepted: the private text stays on that one device until the question is answered.
- 2026-12-24: "Delete permanently" erases the text first and removes the photo files after it, at every sync until they are gone (N3). Told to the user before building. Why: an erase then always
  finishes, and "nothing was erased" is true when it is said. Accepted: once a photo could not be removed, the entry can't be restored any more.
- 2026-12-24: Erasing after Stop warns that the storage used before can still have a copy, and does not refuse (N5). The user agreed ("Go ahead with N5"). Why: someone who left Dropbox for good must
  still be able to erase here. The rest goes at the first sync after connecting again.
- 2026-12-24: "Delete permanently" also removes photos that were taken out of the entry earlier (N4). Queued by the user, both parts. Claude's choice while building it: what is remembered stays on
  each device (`meta`), not in the files. Why: no change to the file format, and the names of private photos are not written anywhere new.
- 2026-12-24: Start over keeps the ids of entries erased for good, in storage and as empty rows on each device (N6). Queued by the user; Claude's choice while building it: keep the rows on the devices too,
  not only the list in storage. Why: a list lost on the way, or an id that was never sent, is then sent again. Accepted: an erased entry's id and times stay after a Start over, never its text.
- 2026-12-24: An old version is deleted only when the app finds its time up twice, at least 24 hours apart (N7). Queued by the user; Claude's choice while building it. Why: a clock that is wrong for a moment
  then deletes nothing. 24 hours instead of "another date", because two looks around midnight are not two days. Rejected: counting the days the app was open (more to keep, and "30 days" would no longer be true).
- 2026-12-24: A folder chosen again, and an account used again after another one, also ask about a start-over since (N8). The user agreed ("Go ahead with N8"). Claude's choices while building it: what a device knows is kept
  per account, because with one shared "last sync" time "Clear this device" would erase entries that only the other account got; two questions one after the other instead of one long one; a folder's question can come without need,
  and warns. Rejected: remembering which folder it was (the browser gives folders no lasting name).

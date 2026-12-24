# Sync interview: findings (2026-12-24, build 33)

_Read this when working on an item N1 to N11 of the queue in [../PROGRESS.md](../PROGRESS.md), which also says which approach to take. N1 to N9 and N11 are fixed; the rest is not yet. The
interview before this one: [DROPBOX-SYNC-FINDINGS.md](DROPBOX-SYNC-FINDINGS.md)._

**How it was found:** two agents without the code played users (an unlucky traveler, a careful PC user who erases things) and
asked "what happens if" for three rounds, 26 questions in all. One agent with the code answered with file and line. The moderator checked the
answers that mattered with tests in a throwaway copy, and added a few suspicions of its own (N5 and the folder half of N8 came from there).

**Labels:** **Confirmed** = a test shows it. **Read** = the code says so, no test. **Open** = nobody could show it.
"Confirmed" is with stores in memory and a fake sign-in: not with real Dropbox, real devices or the native apps.

**The proof tests** are in [SYNC-FINDINGS-2026-12-24-tests.txt](SYNC-FINDINGS-2026-12-24-tests.txt), with the same ids (its top says how to run
them). At build 33 all 15 with an N fail; the controls (the same without the trouble) pass.

## Confirmed, worst first

### N1. Removing a photo that has not arrived yet can delete the only copy
- **Fixed 2026-12-24** with (a): the old version stays until the person brings it back or deletes it (DESIGN.md "Replaced versions").
- **What:** the phone's text is sent but its photo is not (app closed, bad signal). On the laptop the photo shows "Not synced yet" and the person
  removes it. The phone takes over that version, so it never sends the photo. It keeps it with the "Older version" for 30 days, then
  deletes it. The laptop had said "The photo file itself is kept."
- **Until then** "Bring back" on the phone rescues it. Nothing on the phone points to that.
- **Evidence:** `expireVersions` / `dropVersions` in `lib/db.ts`, `wantedFiles` in `storage/attachments.ts` (only photos of live entries are
  sent), the question in `Lightbox.tsx`. Came with "Replaced versions" (build 27). Test N1.
- **Decide / fix ideas:** (a, recommended) `dropVersions` never deletes a photo that no storage has (`onRemote: 0`), and the question on the laptop says that the
  photo has not arrived and will not be sent; (b) only the question changes; (c) photos of older versions are sent too (uses Dropbox space). With (a), think
  about how the person ever gets rid of such a photo.

### N2. Unsent writing in an entry that was erased elsewhere disappears without a word
- **Fixed 2026-12-24** with (a), also for an open edit box (DESIGN.md "Unfinished edits"; what is left: LIMITS-AND-IDEAS.md). The text is kept with the unfinished edits, so test N2, which looks elsewhere, still fails.
- **What:** an old laptop, offline, has two new pages and photos in an entry. "Delete permanently" was used on that entry on the PC. When the laptop syncs, the
  new text and photos are erased too: no older version, no message. The traveler's worst worry; the PC user accepts that the erase wins, but not the silence.
- **Partly chosen:** that an erase always wins is the design (DESIGN.md "Sync rules" 3). That nobody is told is not written down as a choice, and it
  is not in LIMITS-AND-IDEAS.md.
- **The same for an open edit box (Read):** the box disappears and the typed text is dropped (`UnfinishedEdits.tsx`). That was decided on 2026-12-23
  because it "holds the same text"; with a lot of new text that reason does not hold.
- **Evidence:** `merge` in `lib/merge.ts` (scrubs whatever version turns up), `worthKeeping` in `lib/versions.ts`. Test N2.
- **Decide:** (a, recommended) when an entry with unsent changes is erased, keep the text on that device and ask: "erased on another device, but you had
  changed it here: save as a new entry, or erase"; (b) only a message that it happened; (c) leave it and write it down. Against (a): the private text stays on that
  device until the question is answered.

### N3. "Nothing was erased" can be untrue
- **Fixed 2026-12-24** with the recommended idea below (DESIGN.md "Delete permanently"). Tests N3 and N3b expect the old message, so they still fail: the entry
  is now erased and the photos follow. Their replacements are in `manager.test.ts`.
- **What:** "Delete permanently" on an entry with several photos; the connection drops halfway. The app says "A photo could not be removed, so nothing was
  erased", but the photos before that one are gone, from storage and from this device. After Restore the entry has empty places, and
  another device that still has a full copy does not send it, because it thinks the file is in storage (that last part is Read; a known limit for files deleted by hand).
- **With it:** an erase that breaks off does not go on by itself. When the app was closed there is no message either; the text just stays under
  "Deleted entries" (Read). And with a full Dropbox the message is "photos can't be checked safely yet", which does not say that nothing was erased (N3c).
- **Evidence:** `purgeDeleted` in `storage/manager.ts`, `removeUnusedImages` in `storage/cleanup.ts`. DESIGN.md "Delete permanently" step 2 says the same untrue
  thing. In the code since 2026-11-13. Tests N3, N3b, N3c.
- **Fix idea (recommended):** write the photos down first (the `erase:<id>` list, `noteErased`), erase the text, then let every sync remove the photos until
  they are gone, as other devices already do. Then an erase always finishes by itself. Smaller: only correct the message.

### N4. A photo taken out of an entry before it is erased stays in storage
- **Fixed 2026-12-24**, both ideas below (DESIGN.md "Delete permanently"). Test N4b expects the old return value of `purgeDeleted`; the tests in `manager.test.ts` replace it.
- **What:** the person first removes a private photo from the entry, later erases the entry for good. The photo's file and thumbnail stay in Dropbox with no end date, and
  the app shows it nowhere. A copy can stay in the app's data on the PC. Even a device that still has the photo under "Older version" only
  deletes its own copy, although at that moment it knows which file to remove.
- **Known in part:** LIMITS-AND-IDEAS.md says a photo removed from a *live* entry keeps its file; not that it outlives "Delete permanently".
- **Evidence:** `noteErased` gets the entries without their old versions (`syncOnce` in `storage/sync.ts`, `dexieLocal.snapshot`); `purgeDeleted` only knows
  the photos of the entry and of old versions on that device. Tests N4 (device with the older version), N4b (the device that erases).
- **Fix ideas:** small: include old versions' photos in `noteErased`. For the whole: remember on the device which photos an entry used to have, and
  remove those with it. **Decide** whether the second is wanted, or a line in the warning.

### N5. Erasing after "Stop" leaves things in Dropbox
- **Fixed 2026-12-24**: the photo list is kept for that storage, and the app warns (DESIGN.md "Delete permanently"). What is left, another account of the
  same storage: LIMITS-AND-IDEAS.md.
- **What:** delete an entry (synced), press Stop, then "Delete permanently". The app says "Erased 1 entry for good." After connecting again the
  photos stay in Dropbox for ever: this device has forgotten them, and the entry is in no day file any more. (Another device that still has the
  entry does remove them.)
- **Worse when not reconnecting (Read):** connected to a folder or another account instead, the old Dropbox and the other devices keep the photos, and an entry
  whose deletion was never sent stays there complete. The warning only says "erased from this device"; the message after it says nothing about Dropbox.
- **Evidence:** `purgeDeleted` with no storage, `DeletedEntriesCard.tsx`. Test N5.
- **Fix ideas:** when a storage was used before, say so: "Dropbox and your other devices still have it. Connect again first", or refuse until connected.
  Or keep the photo list for that storage (goes well with the fix of N3). **Decide:** warn or refuse.

### N6. "Start over" forgets which entries were erased for good
- **Fixed 2026-12-24** with the idea below, and each device also keeps the empty rows of erased entries (DESIGN.md "Start over"). "Keep everything" is covered too.
- **What:** Start over also empties the list of erased entries, in storage and on the devices. When old files are put back later (Dropbox's "Deleted files", an
  export copied into the folder), entries erased for good before the Start over come back on every device. Without a Start over they stay erased (control test).
- **Also (Read):** a device that was stopped and then chooses "Keep everything" brings back entries that were erased while it was away.
- **Known in part:** LIMITS-AND-IDEAS.md names it only for a Start over that breaks off halfway.
- **Evidence:** `eraseStorage` in `storage/startOver.ts` (`removeAll` takes `.meta`), `eraseLocalJournal` in `lib/db.ts`. Test N6.
- **Fix idea:** read the ids from `purged.json` before emptying and write them back after it (ids only, no text). Devices take them over at their next sync.

### N7. A wrong date deletes the older versions at once
- **Fixed 2026-12-24** with the first idea: a second look, at least 24 hours later, deletes (DESIGN.md "Replaced versions").
- **What:** when a device's clock is more than 30 days ahead for a moment, opening the app deletes all its older versions, with photos nothing else uses.
  By the same rule, text kept while the clock was a month or more behind is deleted when the clock is set right (Read).
- **Evidence:** `expireVersions` in `lib/db.ts`, called at every start and return to the app. Came with "Replaced versions" (build 27). Test N7.
- **Fix idea:** do not trust one look at the clock: delete only when the version was already too old at an earlier start on another day, or
  count days on which the app was open. The second also helps a PC that stays closed for 30 days, where the text now goes before anyone could see it.

### N8. Two ways the old journal still comes back after "Start over" without a question about it
- **Fixed 2026-12-24:** both ask now (DESIGN.md "Start over", "A folder, and an account used earlier").
- **Folder:** Stop, Start over on another device, choose the same folder again: the old journal is written back, no question. The Manual says a device where you pressed
  Stop asks. With Dropbox it does (control test).
- **Another account in between:** used account A, then B; meanwhile Start over in A; back to A. The app asks about "a different account", not about the Start over; "Use this
  account" sends the old journal.
- **Evidence:** `replaceSaved` (forgets the markers without a known account), `finishSignInReturn` (asks about a start-over only for the same
  account) in `storage/manager.ts`. Tests N8, N8b.
- **Fix idea:** ask whenever this device synced with that kind of storage before and finds a start-over marker it has not seen. A needless question does little harm.

### N9. Stop does not end a sync that is already sending
- **What:** DESIGN.md ("Start over", last lines) says Stop during a sync ends it before it sends anything more. The text sync goes on: after Stop the next day file was
  still written. It matters most when Stop is pressed because the wrong account was chosen.
- **Known in part:** LIMITS-AND-IDEAS.md says this for *another* window.
- **Evidence:** `syncNow` looks only between steps; `syncOnce` and `pushImages` don't. Test N9.
- **Fix idea, small:** hand the sync a store that refuses every call once this window has let go of it.
- **Fixed 2026-12-24** with that idea (`whileOurs` in `storage/manager.ts`; DESIGN.md "Start over", last lines). The one request already on its way still arrives. Test N9 passes now; its copies are in `manager.test.ts`.

### N10. Deletions made in another account travel back to your own
- **What:** after "Use this account" with someone else's Dropbox, the two journals are one. If they then delete your entries there while this device is connected, and you go back to your
  own account, the entries are deleted there too (they can be restored under "Deleted entries"). Their entries come along to your Dropbox as well (Read).
- **Evidence:** ordinary sync rules; no bug in one place. Test N10.
- **Decide:** probably no code: write it in LIMITS-AND-IDEAS.md, and tell in the question that going back does not separate the journals again. There
  is no written way out of this mistake; the Manual could have one (Stop first, export, remove the files on dropbox.com, then sign in to your own account).

### N11. Photos that did arrive are shown as missing
- **Fixed 2026-12-24:** each thumbnail goes right after its photo. The test in the `-tests.txt` still fails by design: it closes the app between a photo and its own thumbnail.
- **What:** all full photos are sent first, then all thumbnails. If the app is closed in between, the other device shows "Not synced yet", later "Photo hasn't arrived", for every photo, also for the
  ones that are safely in storage. Opening one loads it. It makes N1 more likely: the box looks like a mistake.
- **Evidence:** `wantedFiles` in `storage/attachments.ts` (originals before thumbnails), `pullImages`. Test N11.
- **Fix idea, small:** send each photo's thumbnail right after (or before) the photo itself.

## Read in the code, smaller

- **Saving can fail without a message when the device is full:** `saveNow` in `Capture.tsx` and the entry's Delete have no error handling. The text stays in the box. **Fixed 2026-12-24:** both say so now, and so does saving an edit.
- **The unsaved entry is only in memory when the browser's small storage (localStorage) is full or blocked** (tested), and nothing says so. **Fixed 2026-12-24:** the entry box says so.
- **No clock warning when the clock is set right before the first upload:** the edit keeps its wrong stamp and can still win.
- **A date change that loses against a text edit is kept nowhere:** older versions hold no time.
- **A Start over that broke off is not mentioned** on the device that did it when it is opened again; the journal is simply back. Photos that only one device has in
  full can stay missing in storage then (the cause is a known limit: photo files deleted by hand). **Fixed 2026-12-24:** "Start over didn't finish" in the header and in Settings.
- **Texts to correct:** the Manual says the website and the installed web app each keep their own copy, but installed from the same browser they share one (DESIGN.md "Two windows of one device"). The
  warning under "Delete permanently" points to Dropbox's "Deleted files"; the old text is in the *version history* of that day's file.
- **Both text points fixed 2026-12-24** (the line above and the one below; N10 is said in the question too).
- **Missing in the Manual:** a lost or stolen phone (removing the app's access at Dropbox first means that phone never hears about an erase); how to put an export back (there is no import).

## Open

- Whether removing the app on dropbox.com signs out all devices at once (Dropbox's behavior, not looked up).
- What the browser really does when the disk is full in the middle of an erase or a sync. Only an imitated error was tested.
- How often Dropbox gives no account id. Without one, the question about another account and the one about a start-over are both skipped (chosen on 2026-12-23).
- Whether a clock that is a year off still gets a connection to Dropbox at all.

## Disproved, or fine

- An entry erased for good does not come back from a device that was away for months, also not with unsent changes (tested).
- "Dropbox is full" is not shown when it is this device that is full: with an imitated error the pill says "Problem saving". The agent with the code had said otherwise.
- Nothing reaches a second account without a yes when the first one is known, also with two windows open (tested).
- Editing the text on another device while photos are still waiting loses no photo (tested).
- None of the three buttons after a Start over loses new entries (tested).
- An app closed while an entry moves to another day: shown once, repaired at the next sync (tested).

## What it says about the interview itself

- **Known limits the users found without a hint:** a wrong clock, a photo shared with an entry another device had not sent, a changed old entry that returns after Start
  over, older versions being only on one device, date and text changes not being combined. **Not found:** tag renames in deleted entries, the draft with two windows, edits by hand in the files (nothing in
  their description pointed there).
- **Old or new:** N1 and N7 came with a feature built after the first interview. N3 was there at build 26 and was missed then; N4, N6 and N11 probably too (not run on the old code).
- **Cost:** about 560,000 tokens for the agent with the code, far less for the two users, plus the moderator.

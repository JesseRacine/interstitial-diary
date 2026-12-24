# Known limitations and ideas backlog

_Reference only: not needed at the start of a session. Read [../PROGRESS.md](../PROGRESS.md) first._

## Known limitations
- **Edit sometimes needs two presses** (the user, 2026-11-19, device not stated): the first press does nothing, the
  second opens the edit box. **Canceled 2026-11-30 by the user: not to be investigated.** Never reproduced; first guesses were
  that on a phone tapping Edit while the cursor is in the entry box ends typing mode so the list moves between touch and click,
  or that the virtualised journal re-measures after the first tap.
- While an entry is being edited the new-entry box is hidden (build 10); a draft in it is kept, but a new entry cannot be
  written until the edit is saved or canceled (Esc cancels).
- An edit box closes when its row leaves the screen (scrolling far away, Settings, a tab, a search). What was typed is kept
  (DESIGN.md "Unfinished edits"), but it takes "Continue editing" to go on.
- Replaced versions (DESIGN.md) are only on the device whose text was replaced. If that device's data was cleared, or it never
  opens the app again, nobody has the old text. Replaced notes on people and places are listed in Settings only.
- An old version with a photo that is not in storage stays, with its text, until the person deletes it (N1, DESIGN.md "Replaced versions"). After
  choosing another storage that can be true of several at once: photos only old versions use are not sent to the new one.
- **A clock that stays more than 30 days ahead for a day or longer still deletes old versions too early** (N7, DESIGN.md "Replaced versions"): the
  app needs to see the wrong date twice, 24 hours or more apart by that clock, with no look at the right date in between. A device that was
  closed for 30 days keeps them for one more day after it is opened.
- **Unsent writing in an entry erased elsewhere is asked about only when the deletion and the erase arrive together** (N2, DESIGN.md "Unfinished
  edits"). When this device synced in between, the entry was already under Deleted entries here, with that text; the erase then takes it without
  a question. The same for a replaced version. A star, a tag rename or another time that was not sent brings the question too. The kept text is in
  `localStorage`: if that is full or blocked, it is only there until the app closes.
- **A wrong clock can pick the winner.** When two devices change the same entry before they sync, the newest edit wins by the
  clock of the device it was made on. A device whose clock is ahead can win with an older edit or deletion; one that is
  behind can lose with a newer one. (Time zones and summer time do not matter, and an edit made after seeing the other version
  always wins.) The replaced text is kept for 30 days on the device where it was replaced, and a deleted entry can be restored.
  Two different edits with exactly the same stamp (only likely with stamps in the future): the one that synced first stays. If
  the entry was deleted around then too, it can come back (found by the simulation, 2026-12-24).
  With Dropbox the app warns about a clock that is 5 minutes or more off (DESIGN.md "This device's clock"), but only after a
  day file was sent, and not after a restart until the next one. With a folder nothing can tell.
  Nor when the clock was set right before the first upload: the edit made with the wrong clock keeps its stamp and can still win.
- **The times in a day file's headings are those of the device that last wrote it** (S1, 2026-12-24, the user's choice). With devices in two
  time zones, files can show different local times; the app itself always shows each device's own. A heading time changed by hand never changed
  the entry, and now also stays in the file until that is next rewritten.
- **A photo that only an older version uses is not sent again when its file vanished from the storage.** The device keeps its full
  copy (since 2026-12-24) and sends it when that version is brought back. Until then an entry on another device that still uses
  the photo cannot open it full size, unless a device with the full copy has such an entry too.
- **An old copy of an entry in another day's file** (fixed 2026-12-24, DESIGN.md "Sync rules"). What is left: a copy that was left behind before
  the fix is not looked for. It goes when that file is next rewritten, or when a device reads all files again ("Choose again", signing in
  again, a new device). A device with a build before the fix can still leave one. Until then a deleted text can be read in that Markdown file.
- **A photo of an entry moved to another year can stay in the old year's folder** (S2, 2026-12-24) when no device has the full photo any
  more. The viewer finds it there (DESIGN.md "Images in a sync run"), and that device then also puts it in the new year's folder. What is left:
  it is not found when the old year is not next to the new one, is not this year, and no entry the device knows is in it.
  Removing photos of deleted entries, and "Delete permanently", look in the same folders (since 2026-12-24), so in that same case the file
  stays in storage. Files left behind by an earlier "Delete permanently" are not looked for.
- A different Dropbox account is only noticed on a device that used Dropbox before (DESIGN.md "A different account"). A new
  device, or one whose app data was cleared, has nothing to compare with. The question cannot name either account: the
  app only knows their ids.
- **"Use this account" with someone else's Dropbox makes one journal of two.** Entries deleted there while this device is connected are deleted here too, and in the
  own account after going back (they can be restored under Deleted entries); the other person's entries come along (sync interview, N10).
- **Start over while another device syncs** (S4, fixed 2026-12-24, DESIGN.md "Start over"). What is left: a sync that had already listed the
  files when the emptying began can still write back the days it was changing, with their old entries; a device with a build before the fix does
  not know the note and sends everything again; in a folder that another app syncs, the note can arrive too late. Starting over again helps.
- **A photo taken out of its entry, whose file was also deleted from storage by hand,** stays on the device that has the full copy (fixed
  2026-12-24; before, making room could drop the last one). It is sent again only when the photo is back in an entry there, for example
  brought back from an older version on another device. If that never happens it keeps taking up space, and the app does not show it.
- When Start over breaks off in the moment between emptying the storage and writing back the list of what was deleted permanently (N6, 2026-12-24), that list
  can be gone from the storage until a device that knows the entries syncs. A Start over from a build before N6 always loses it. An older copy of a
  device's app data, put back, can then show such an entry under Recently deleted again (found by the simulation, 2026-12-24).
- **The question about a start-over when a storage is connected again** (N8, 2026-12-24, DESIGN.md "Start over") does not come for a folder that was stopped, or an account
  that was left, with a build from before N8; nor when the account can't be told. Then the old journal is sent again. For a folder it can come without need (another folder that was
  started over once), and "Clear this device" can then erase entries that are only in the folder used before; the question warns about that.
  Connecting in the seconds while the other device is still emptying the storage: with a folder or another account, no question either.
- After Start over on another device, an old entry that was changed here and not sent comes back on every device (DESIGN.md
  "Start over"). A photo in it comes back only if this device still had the full copy.
- After Start over, files can be restored on dropbox.com and are read in again. Restore `.thumbs` as well as the year folders, or photos
  show "Not synced yet" until opened (docs/DROPBOX-SYNC-FINDINGS.md, O4).
- An unsaved new note (+ Add note) does not follow a rename made on another device: saved afterwards, it is about the old name.
- The unsaved new entry with two windows open: each window has its own, and the last one changed is the one kept for the next
  start. A window opened meanwhile starts with a copy of it, so saving in both adds the entry twice.
- Two windows open: choosing a storage, Start over and the photo cleanup wait until the other window has sent its photos. A folder
  that stops answering in one window holds up the other one too, until that window is closed.
- Stop during a sync ends it at once (N9, 2026-12-24), but the one file or photo that was being sent at that moment can still arrive in the storage.
- Two windows open: Stop in one does not break off a sync the other is in the middle of (its photos too), and the other one's
  badge changes only at its next sync or when it comes back into view.
- An entry written while a photo is being sent waits until that photo is done or given up (one sync at a time), or until the app is
  opened again: a sync starts with the text. And a photo that never finishes in one visit starts from the beginning at the next.
- Removing an entry from a file by hand doesn't delete it (by design; see DESIGN.md). Nor does removing only its text.
- A day file with changed or cut-short text is taken as edited by hand; the old text is under "Older version" for 30 days. A
  heading line deleted completely puts that entry's text into the entry above it, and the entry itself comes back too.
- Dates and times follow US conventions (user's choice, 2026-11-19): month-first dates, American spelling, weeks that start
  on Sunday (not a setting). Times follow the device's 12/24-hour setting, read once per page load. The saved Markdown
  files keep `## 09:14` and a day-first `#` title on purpose (DESIGN.md "Day file"). If the user ever wants a setting
  (date order, week start, 12/24-hour override), it would live in Settings; none exists.
- Weekly review: weeks start on Sunday (like the calendar), there is no future week, and the week is the
  entry's day in local time (an entry written at 12:10 AM counts for the new day). The time-of-day parts are fixed
  (night 0–6, morning 6–12, afternoon 12–18, evening 18–24; shown as 12 AM–6 AM and so on on a 12-hour clock). A tag counts once per entry however often it is written.
- Editing an entry's time: not into the future; the time is to the minute (the entry keeps its seconds). Changing the
  time in a day file by hand (`## 09:14`) is ignored when the heading has the id comment: use the app's "When" field.
  A time edit and a text edit of the same entry on two devices before they sync keep only the newer one. If the text edit is newer, the picked
  time is kept nowhere: "Older version" holds text and photos, not the time.
- The folder module needs Chrome/Edge on desktop and usually needs "Reconnect folder" after a browser restart.
- On Android the only copy outside the app is Dropbox (or an Export); without Dropbox the app warns about this in the
  header and Settings and reminds you to export every couple of weeks. pCloud is not possible from a web page
  (pcloud-plan.md).
- Android app: when the Save dialog made the export file but it cannot be opened for writing, the app shows an error and an empty zip can stay behind. It is not
  deleted, because the person may have picked a file that was already there (`chosen` in `MainActivity.kt`; read only, 2026-12-24).
- No import of existing notes from other apps yet (export only).
- Export with photos only includes originals currently on the device; on a computer with the folder module, photos
  dropped from the browser cache (over the cache limit, 1 GB by default) are left out of the zip (they are still in the folder).
- Photo files deleted by hand from storage are written back only when a device notices: when a day file is gone too (that
  device then checks all its photos), or when it is about to drop its own full copy. If only photo files are deleted,
  or another device wrote the day files back first, they stay missing until then. "Choose again" (or signing in again)
  on a device with the full copies checks them all. Chosen by the user on 2026-12-23 over a full check on "Save now",
  which costs about two requests per photo.
- A canceled or discarded edit loses its new photo references, but the photo bytes are already
  saved in the browser and are never lost.
- "Delete permanently" removes the entry's photos on every device that syncs afterwards. If a device that is offline has the
  same photo on another entry that has not synced yet, and had sent that photo before, it does not notice that the file is
  gone (as with a photo file deleted by hand). Photos left behind by an erase before 2026-12-23 are not looked for.
- "Delete permanently" after Stop is finished when the storage is connected again (N5, 2026-12-24). It remembers the kind of storage, not which account
  or folder: after changing to **another Dropbox account or another folder**, erasing gives no warning about the old one, and photos still
  to be removed there are looked for in the new one instead. Back in the old one they stay. The entry itself is still erased there.
- Photo files are only ever deleted by "Photos of deleted entries" and "Delete permanently". A photo removed from a *live* entry (lightbox
  "Remove") keeps its file, and the cleanup only knows entries deleted on (or synced to) this device, so such files stay.
  "Delete permanently" of that entry does remove it (N4, 2026-12-24), when a device that erases or hears of it saw the photo leave the entry. **Not known:**
  photos taken out before a device had the build with N4 (unless it still has an old version with the photo), and what was remembered before Start over.
- "Photos of deleted entries" syncs first and refuses to run if that sync fails; with no storage connected it only
  cleans this device.
- Photos in HEIC/AVIF are stored but can't be shown (placeholder with Save); there is no HEIC conversion. The user hit
  this on Android (2026-11-19) with a HEIC someone sent them, planned "convert to JPEG when attached" ([heic-plan.md](../heic-plan.md))
  and then **decided to leave it as it is**: every browser HEIC decoder is LGPL-3.0 and they did not want that. Reopen
  the plan if it comes up again.
- People and places: older text that happens to contain `@word` or `~word` (a letter right after the symbol, not glued
  to a word before it) becomes a person or place the first time the new version runs; nothing is changed in the files,
  but it shows in color, in the Tags view and in search. Edit the text if that is unwanted.
- A person or place name has no spaces (`@sarah_jones`); the app shows the underscore as a space. A tag, person and
  place of the same name (`#sarah`, `@sarah`, `~sarah`) are three different things; rename cannot change a tag's kind.
- A tag rename changes deleted entries only on the device where it is done: the text of a deleted entry is not in the storage, so
  restoring it on another device still brings the old tag back. Old versions ("Older version") and unfinished edits keep the old
  tag too, and renaming an event leaves deleted entries alone.
- Quick capture (PWA): sharing into the app works for text and links only, not photos (needs a POST share target and a
  custom service worker). A shared link such as `https://site/@name` makes a person tag from `@name`, like any text. A
  long share is cut at 2000 characters. On Android the keyboard may not rise by itself when the app opens from the icon
  (a browser rule for a script focus): the first tap on the box does it. There is no widget or Quick Settings tile (that
  needs the native app; see android-capture-plan.md stage 2).
- Event dates: only `(YYYY-MM-DD)` right after the marker, one real day (no range, no month-only, no `12 May 2026`); a
  date typed any other way is plain text and the marker has no date. There is no date picker, so the date is typed by hand.
  Two same-titled events far apart, or on different dates, stay two events (give their entries the same date to join them).
  Merge into… on a dated event keeps its date, so it can only join an event with the same date.
- Events: only the quoted form `!"Title"` counts (an unquoted `!word` is plain text), and a title cannot contain quote
  marks. The entry box offers only the last event's title (not in the Edit box or the search bar), so a title typed
  differently anyway ("Jack's party" / "Jacks party") is two events
  until you use Rename event on one of them (spacing and capitals are ignored, spelling is not). Entries with the same
  title more than 7 days apart are separate events (that is how a yearly birthday stays separate); a long trip written
  about with gaps over a week is split. An event's date is the day of its entries, not the day it was about. The event
  list is computed on the fly from all entries each time they change (fine for tens of thousands, not measured).
- Tracking: only the quoted form `+"Name"` counts (an unquoted `+word` is plain text), a name cannot contain quote marks,
  and an entry is one item by its first marker (a second marker stays plain text). Two entries with the same name are two
  items (no merging by name). The Done date belongs only to a done marker. The Track form keeps one photo (an entry written
  another way may hold more; the card shows the first). There is no manual order (Star is the only priority), no filter or
  search additions on the Tracking tab (ordinary search finds the words), and the page's tab and sort choices are not
  remembered between visits. A tracked item shows as plain `+"Name"` text in the Markdown file and in an older app version.
  The native apps only have Tracking after a new build in the app repo.

## Ideas backlog
- Restaurants (done, build 16; the reverse "Make this a place" button, build 17): moving several places to restaurants at
  once. An older app version shows `$name` as plain text.
- Restyle search results to match the chat look (they still use cards).
- Idle nudge ("you haven't logged in 90 minutes").
- Weekly review, next: a month review; an "entries per hour" detail for a day; compare two weeks side by side; a weekly
  note or a "what went well" prompt; tags that are new this week.
- Incremental search indexing if the journal gets very large.
- GitHub storage module (see [CLOUD-STORAGE.md](CLOUD-STORAGE.md), "Other storage ideas").
- Photos view: jump to the entry from the lightbox (filtering by tag, person, place, date or event is done, 2026-11-14);
  remember the filter between visits; tag autocomplete in the filter box; a date-range picker instead of typing `from:`.
- Clean up photos removed from live entries (needs a way to know nothing else uses the file).
- People and places, next: on a person's/place's page show who or where they were mentioned together with; suggest a
  place from the device location (asks for permission, privacy-sensitive); turn an old `#sarah` into `@sarah` in one
  go (a "convert to person/place" action); a page for plain tags too (`hasPage` on the `tag` kind); more kinds such as
  projects or moods (one row in `lib/tagKinds.ts`, plus colors and a search-help row).
- Events, next: (`event:` search, `has:event`, "Merge into…" and an event's own date `!"Title" (2026-05-12)` are done,
  2026-11-13); a date picker or a button that adds the `(date)` to a marker; a date range (`(2026-05-12..2026-05-15)`),
  a month-only date, other date formats; an `event:` search that also takes a date; attach photos to an event; make the
  7-day window a setting; an events export (a list of dates and titles).
- Tracking, next (none asked for): share a screenshot or a page from another Android app straight into the Track form
  (needs the share target to accept photos: a POST target and a custom service worker, see android-capture-plan.md); a
  "bought" or "watched" note on Done; a reminder date for something coming out (not wanted so far: no due dates); remember
  the page's tab and sort; a Track action on an existing entry (turn it into an item without retyping); a chip for the
  tracked item in search results' highlight and in the week review.
- Phone writing, if typing mode and the big edit box are not enough one day: step 2, a full-screen writing sheet for
  new entries and edits (the user preferred step 1 first and was happy with it, 2026-11-19).
- Photos on notes (the user, 2026-12-01): the forms are text only today; see DESIGN.md "Notes on people, places and restaurants".
  (Noted the same day: notes look cluttered above the entries. Done 2026-12-23: they fold under one line.)
- Small polish: one ~500 kB JS chunk (Vite warns); code-splitting would shrink the first load.

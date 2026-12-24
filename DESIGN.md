# Design: Interstitial Diary

## Product principles

1. **Capture in seconds.** Opening the app lands in the capture box; Enter saves (Shift+Enter adds a line). On a touch screen
   (`(pointer: coarse)`), whose keyboard has no Shift+Enter, Enter adds a line and the Save button saves; Ctrl/Cmd+Enter
   saves everywhere (`enterAction` in `lib/dom.ts`). Line breaks are kept in the entry text and the day files. If writing
   is slow, the habit dies.
2. **Freeform first.** One text box, automatic timestamp, optional `#tags` anywhere in the text. No required fields.
3. **Search and browse are core**, not extras: by keyword, phrase, tag, date, date range, time of day and weekday,
   plus calendar and tag views.
4. **Your journal is plain Markdown files you own.** The browser database is a fast working copy; the files are the
   durable record and can be read or edited in any text editor.
5. **Never lose an entry.** When in doubt, keep data (see "Sync rules").
6. **Windows + Android.** PWA first; native (Tauri) later from the same code.

## Architecture

```
 UI (React) ──► Dexie / IndexedDB  ◄──►  sync engine  ◄──►  storage module (FileStore)
                (working copy:            (sync.ts)          folder | browser files | Dropbox | GitHub* ...
                 search, offline)                            (* = an idea)
```

- **IndexedDB (Dexie)** holds every entry, including soft-deleted ones. All UI reads come from here via `liveQuery`,
  so the UI updates by itself after edits or syncs.
- **The journal is virtualised** (`react-virtuoso`): all entries are flattened into rows (a header per day plus its entries,
  `lib/journalRows.ts`) and only the rows on screen exist in the DOM, so two years of entries (about 7,300) scroll
  smoothly. Anything that changes a row's height after it renders (e.g. images) must reserve its space up front.
  Photos do: every box is sized from the stored `w`/`h` (`lib/imageLayout.ts`) before the thumbnail decodes.
- **Photos** (`lib/images.ts`, `lib/attach.ts`): an attached file is hashed (SHA-256, first 16 hex = its name), its
  type sniffed from its bytes, and saved at once to Dexie: the original byte for byte in `blobs`, a ~512 px WebP
  thumbnail in `thumbs` (made in a Web Worker, `lib/images.worker.ts`, with EXIF rotation). Entries only hold small
  `ImageRef`s. Thumbnails reach the UI through one ref-counted cache of object URLs (`lib/urlCache.ts`).
- **The Photos view** is virtualised the same way (`lib/photoRows.ts`): day headers and rows of square tiles whose size
  comes from the grid width alone, so its rows never change height either.
- **The storage manager** (`storage/manager.ts`) is the one runtime singleton: it holds the active module, runs syncs
  one at a time, exposes status to the UI, and trims the original cache. See "When sync runs" for how jobs are ordered.
- **Search** builds a MiniSearch index over all live entries in memory (rebuilt when entries change). This is fine
  for tens of thousands of entries; move to incremental `add/replace/discard` if it ever gets slow.
- **Storage modules** move files; the **sync engine** does all merging. One module is active at a time.

## Data model

```ts
Entry {
  id: string          // ULID for app-created entries; "h<yyyymmdd><hhmm><hash>" for hand-written ones
  createdAt: number   // ms epoch; only changes through the editor's "When" field (see "Editing an entry's time")
  updatedAt: number   // ms epoch, bumped on every edit/delete; the merge "clock"
  text: string        // trimmed
  tags: string[]      // derived: lowercase stored keys (`work`, `@sarah`, `~home`; see "Tags" below)
  day, hour, minute, weekday  // derived from createdAt in LOCAL time
  deleted: 0 | 1      // soft delete (tombstone)
  dirty: 0 | 1        // changed since last successful sync
  images?: ImageRef[] // missing = none; only small references, never image bytes
  prevDay?: string    // local only, never in a file: the day last synced, while a time edit hasn't synced yet
  fileDay?: string    // local only, never in a file: the day file it lives in, when that is not `day` (see "Time zones")
  purged?: 1          // local only: erased for good (text and images gone, `deleted: 1`); see "Delete permanently"
}
ImageRef { hash: string /* 16 hex chars of SHA-256, file name stem */, ext: string, w: number, h: number /* 0 = unknown */ }
```

`withDerived` (entry.ts) rebuilds an entry field by field and must copy every core field, `images` included, or edits,
tag renames and parsing would drop it. Dexie v2 adds `thumbs` (rebuildable thumbnails) and `blobs` (originals, with
`onRemote` once the storage module has the file); see [images-plan.md](images-plan.md).

**Tags** come in kinds (list in `src/lib/tagKinds.ts`; a new kind is one row there). Each has its own symbol typed in the
text: `#work` (tag), `@sarah_jones` (person, shown as "Sarah Jones"), `~home` (place), `$blue_door` (restaurant, 🍽️, added in build 16 as its own kind apart from places; plan and decisions in
[restaurants-plan.md](restaurants-plan.md)). A symbol starts a tag when it is
not glued to a preceding word, `&` or another symbol (`C#`, `a#b`, `bob@example.com`, `@@x`, `~~strike~~`, `US$5` are not tags),
then letters/digits/`_`, then letters/digits/`_-/`. For `@`, `~` and `$` the first character must be a **letter** (`~5 min`,
`@3pm` and a price like `$20` are not tags). Stored lowercase; trailing `-`/`/` stripped.
**Stored key** (`Entry.tags`): a plain tag is its bare name (`work`, as before kinds existed), the others keep their
symbol (`@sarah_jones`, `~home`, `$blue_door`), so `#sarah`, `@sarah`, `~sarah` and `$sarah` are four different tags. Nothing changes in the
Markdown files: the kind is just the symbol in the text (an older app version shows `$blue_door` as plain text; nothing is lost).
**Place to restaurant and back:** a place's page has "Make this a restaurant" and a restaurant's page has "Make this a place"
(build 17); either asks first and then calls `renameTag('~x', '$x')` or the reverse (the ordinary rename, which writes the
new kind's symbol; notes move with it, event/tracking titles are left alone, entries are marked dirty;
if the name already exists in the other kind the question says so and the two merge). Only these two kinds, and only one
name at a time; nothing is converted automatically. Dexie v3 recalculates `tags` for the entries already on a
device without touching `dirty` or `updatedAt`, so the upgrade syncs nothing.

**Events** are the name of something that happened (a party, a trip), written in an entry as `!"Jack's 40th birthday"`.
They are deliberately **not a tag kind**: a tag is a label you reuse, an event title is mostly used once (or a few times
around the same days), so events have no counts of "most used" and no tag-style rename. (Since 2026-11-18 the entry box
offers the **last** event's title after `!"`, while what is typed still fits its start: `lastEventTitle`,
`suggestLastEvent`; no other titles are offered, by the user's choice.) Nothing new is
stored (no Dexie change, no file-format change): the marker stays in the entry's text exactly as typed, and the list of
events is computed from the text of the live entries (`computeEvents` in `src/lib/events.ts`, memoised in `App.tsx`).
- **Syntax:** `!` then a straight or curly quote, a title of 1–120 characters (no quote marks inside, no line break; an
  apostrophe is fine), a closing quote. The `!` must start the text or follow whitespace or `(`/`[`/`{`, so
  `he said "stop!" and "go"`, `"What?!" she said`, `wow!"x"` and `!!"x"` are not events, and an unquoted `!word` is plain
  text. Spacing and capitals are cleaned for display and ignored when comparing titles (`eventKey`).
- **Its own date (optional):** the marker may be followed by the day the event happened in brackets, year-month-day only:
  `!"Jack's 40th birthday" (2026-05-12)` (spaces or tabs before the bracket are fine, a line break is not). It is part of the
  marker (blanked with it, shown as "🎉 Jack's 40th birthday · 12 May 2026", kept by Rename and Merge) and is not stored
  anywhere else. A date that is not a real day (`2026-02-30`), another format (`12 May 2026`, `2026-5-12`) or one not right
  after the marker is just plain text, and the marker counts as having no date. Entries written before this feature that
  happened to have `(2026-05-12)` right after a marker now read as dated.
- **Identity:** *without a date*, entries with the same title belong to one event while each is within **7 days** of the
  one before (`SAME_EVENT_DAYS`, by entry day); a longer gap starts a new event with the same title, so the same birthday
  a year later is its own event and nobody needs a year in the title. *With a date*, the title **and** the date name the
  event: the same pair is one event however far apart the entries were written, and a different date is a different event
  (also within a week). The event's day (`first` = `last`, what the list, sorting, years and the weekly review show) is
  that date, not the days of the entries. A marker **without** a date joins the dated event of the same title whose date
  is nearest to the day the entry was written, if within 7 days; otherwise it follows the undated rule. An entry counts
  once per title and date, and an entry that dates a title is not also counted in the undated event of that title. The
  shown title is the spelling in the event's earliest entry. Event id = title key (+ `|` + the date) + `|` + the first
  entry's id. `eventOfMarker` finds the event a chip belongs to (it uses the marker's date).
- **Not tags:** `extractTags` and `replaceTag` skip event markers (`blankEvents`, `eventSegments`), so a `#word` inside a
  title is part of the title and is not in the Tags view.
- **Search:** the title's words are in the text, so keywords and `"phrases"` find it, and `event:"Title"` / `has:event`
  (see "Search") match the markers themselves. The event page has a **Search this event** button that runs `event:"Title"`
  (all entries with that title, not only this event's dates).
- **Rename** (`renameEvent` in `db.ts`, Events page): rewrites the markers with that title only in that event's entries,
  keeping the quote marks typed, bumping `updatedAt` and marking them dirty so it syncs like any edit.
- **Merge into…** (event page): fixes a misspelled title by picking the right event from a list (every event with a
  different title, nearest in time first: `mergeTargets` in `lib/eventRows.ts`). It is the same rewrite as Rename with the
  target's title, so nothing new is stored. Because identity is title plus the 7-day rule (or the date), entries more than
  7 days from the target's, or with a different date, stay a **separate event with the same title**; the confirmation says
  so in advance (`eventAfterRename` tells whether they join). A merge can be undone with Rename. To make two same-titled
  events far apart one, give their entries the same date.

**Tracking** (things to keep an eye on: a product, a film; plan and decisions in [tracking-plan.md](tracking-plan.md); the
logic is in `src/lib/tracking.ts`, the page in `TrackingView.tsx`, the Track form in `Capture.tsx`) works like events:
a tracked item is an ordinary entry with a marker in its text, nothing new is stored (no Dexie change, no file-format
change) and the list is computed from the text of the live entries (`computeTracking`). Not a tag kind: a tracked name has
spaces and is used once.
- **Syntax:** `+"Dyson V15"` tracking, `+*"Dyson V15"` starred, `+x"Dyson V15" (2026-11-20)` done (`+X` is read as done too).
  After `+` and an optional `*` or `x`: a straight or curly quote, a name of 1–120 characters (no quote marks inside, no line
  break), a closing quote. The `+` must start the text or follow whitespace or `(`/`[`/`{`, so `C++"x"`, `2 + "3"` and
  an unquoted `+word` are plain text. The bracketed day belongs only to a **done** marker (year-month-day, a real day, right after
  it); on another state, or not a real day, it is plain text.
- **One item per entry:** the first marker counts; further markers stay plain text. Two entries with the same name are two
  items (no merging by name, unlike events). The item's description is the entry's text without the marker (`trackingNote`)
  and its photo is the entry's first one (the Track form allows one; the limit is the form's, not the entry's).
- **State changes** (`setTrackingState`, `setTracking(id, state)` in `db.ts`): Star, Done and Track again rewrite only the
  marker's own characters (`+`, `+*`, `+x` and the done date); everything else in the text, the quote marks as typed
  included, stays. It is an ordinary edit (`updatedAt` bumped, `dirty: 1`), so it syncs and shows in the Markdown file like
  any edit. Becoming done writes today's day; leaving done removes it; asking for the state an item already has changes
  nothing. A done item keeps its entry in the journal; Delete is the entry's normal soft delete (restorable from
  Settings > Deleted entries).
- **Order** (`splitTracking`): active items with starred first whatever the sort, then Newest (default) / Oldest / A–Z; done
  items in the same sort, by the day they were marked done (the day written when the marker has no date). No manual ordering
  and no search additions on purpose: entries have no position field, and ordinary search finds the words of a name.
- **Not tags:** `extractTags` and `replaceTag` skip tracking markers like event markers, so a `#word` in a name is part of it.

**Notes on people, places and restaurants** (facts with no day: "allergic to shellfish", "closed on Mondays"; plan and decisions in
[person-notes-plan.md](person-notes-plan.md); the logic is in `src/lib/notes.ts` and `src/lib/noteTarget.ts`, the page
section in `NotesSection.tsx`, the Note form in `Capture.tsx`) also works with a marker and stores nothing new: a note is an
ordinary entry, so sync, export, delete and Restore are the entry's own. Only people, places and restaurants have notes
(`NOTE_KINDS`; not events: what you write about an event is the journal; not plain tags: a label, not a thing).
- **Syntax:** `=@sam_jones fact`, `=~blue_door fact` or `=$blue_door fact`: `=` and a person, place or restaurant tag at the **start of the text** (spaces
  and line breaks before it are fine). Anywhere else `=@sam` is plain text. The note's text is the rest, without the spaces
  and one `:` right after the marker. `=@sam` alone is an empty note. One note is about one person or place; another
  `@name` in its text is an ordinary mention (search finds it) and does not put the note on that page.
- **No photos:** the Note form takes none (fitImageLimit with 0) and says so when one is pasted or dropped; text that comes with a picture
  of itself pastes as text.
- **The name is a real tag:** it is not blanked like event or tracking titles (`=` is not in the tag code's "not before"
  list), so `extractTags`, search and `replaceTag` treat it as any tag: **Rename and Merge rewrite notes for free**.
- **Out of the journal:** `App.tsx` keeps `entries` (all: search index and results, tag statistics, backup reminder,
  Settings/export, the photo viewer) and `journal = journalEntries(entries)` (no notes) for Journal, Calendar (Month, Year,
  Week review, Events), Photos, the person/place page's entry list and Tracking. A note's day is never shown: in search
  results (and anywhere `EntryItem` draws one) it is labeled "📝 Note" with no date, time or "open this day", its `=` is
  not drawn, and its editor has no When field. The day file still holds it under the day and time it was written.
- **Counts:** `TagStat.count`, `first` and `last` count journal entries only (0 when only notes have the tag); `notes` counts
  note entries that carry the tag. A name only notes have is still listed in Tags (Last used "—"), so it can be found and
  renamed; the rename prompt counts both. The "N notes" shown on pages and in the Tags list come from `computeNotes` (notes
  *about* that name, not mentions).
- **Page:** `NotesSection` at the top of a person's or place's page: newest first, no dates, the fact only (the marker is
  never shown or typed there), **+ Add note**, Edit (the fact; saved as `noteText(key, fact)`) and Delete (soft delete).
  The heading is a button, "📝 3 notes ▸", that folds and opens the list. With **3 or more notes** the page opens folded (`FOLD_FROM`);
  not remembered. A note with an unfinished edit shows even when folded, and saving a new note opens the list.
- **Note form** (📝 Note next to Track; off while photos are attached, the Photo button hides): "Note about" suggests people
  places and restaurants (`noteTargetSuggestions`: by the start of the name or of a shown word, most used first; `@`/`~`/`$`
  typed keeps to that kind), and the box becomes the fact. `resolveNoteTarget`: a known name by name, shown name or token; a new name
  without a symbol is a **new person**, `~` in front a new place, `$` a new restaurant; a name shared by more than one kind asks for the
  symbol and names the kinds. (The note pattern in `notes.ts` escapes each symbol: a bare `$` means "end of text" in a regex.) If the box names exactly one person or place when Note is tapped, the field starts filled. Saving shows "Saved as a
  note for … · Open" (Open sets App's `tagPage` and goes to Tags).
- **Older app versions** show a note as an ordinary entry whose text starts with `=@…`: nothing is lost.

**Editing an entry's time** (`src/lib/retime.ts`, `updateEntry(id, text, images, pickedTime)` in `db.ts`, the "When"
field in the editor): the person picks a date and time to the minute; the entry keeps its own seconds (so entries in the
same minute keep their order), a time in the future or an unreadable one is refused (the editor disables Save and says
why; `updateEntry` refuses it too and saves nothing). It is an ordinary edit (`updatedAt` bumped, `dirty: 1`) and the
heading's `created:` stamp in the file carries the new time, so **the file format has no new syntax**. The one catch is a
change of *day*: the entry is written to the new day's file, but the old day's file still lists it. So `retimeEntry`
remembers the day it was last synced on in the local-only `prevDay` (kept through further moves, since the days in
between never reached a file) and `syncOnce` rewrites that day's file too (removing it if no entry is left), then clears
`prevDay`. On other devices nothing special happens: the newer version of the entry wins in the merge as a whole, so it
follows to the new day. The usual last-write-wins applies: a time edit on one device and a text edit of the same entry on
another before they sync keep only the newer of the two.

**An edit box and a newer version** (`saveEdit`, `saveNote` in `db.ts`, `NewerVersion.tsx`; 2026-12-23): the box remembers the
entry as it was when Edit was pressed. If the text, photos or time in the database differ from that at Save (a sync, or
another window), nothing is written: the box shows the newer version with **Keep the newer one** and **Save mine instead**,
and what was typed stays in it. "Mine" replaces the version shown as a whole (time and photos too); if yet another one arrived
since, it stops again. No question when nothing was changed in the box (it closes, the newer version stays) or when both
say the same. The check and the save are one transaction. A note's box does the same for its fact. Not covered: two
devices that both saved before they synced (last write wins; the version it replaces is kept, below).

**Replaced versions** (`src/lib/versions.ts`, `applySynced` and `bringBack` in `db.ts`, `OldVersions.tsx`; 2026-12-23): when
a sync replaces an entry's text or photos with a newer version, the old one is kept in the `versions` table on that device, in
the same transaction. It never syncs and is not in the files or Export. Settings > **Replaced versions** lists them (Show
compares with the current text), and an entry that has one gets an **Older version** button.
- The copy is on the device whose text was replaced, not on the one whose edit won. Your own edits on one device make none.
- **Bring back** is an ordinary edit (it wins everywhere) of text and photos; the time stays, a deleted entry comes back, and
  the version it replaces goes into the list.
- Gone after `KEEP_DAYS` (30) from the replacement (`expireVersions`: at start and when the app comes into view), with
  Delete, with "Delete permanently" of the entry (on every device, at its next sync), and with Start over.
- **One look at a wrong clock deletes none** (N7, 2026-12-24): the first look that finds the time up only notes when that was
  (`overSince`, on the row); a look at least 24 hours later (`SECOND_LOOK_MS`) deletes. A look that finds the time not up any more
  forgets the note, and a note from the future starts again. So a version goes at the earliest a day after the app first found its time up.
- Its photos count as the entry's own wherever photos are cleaned up (`withOldPhotos`). When a copy goes, photos nothing else
  uses leave this device; files in storage are not touched by that.
- **Time never deletes the only copy of a photo** (N1, 2026-12-24; `onlyCopies` in `db.ts`): only photos of entries are sent, so one
  that another device took out of the entry before it was sent is nowhere else. The old version with it (the newest one, when
  several have the photo) stays past the 30 days, says so in both places, and goes with Bring back (then the photo is sent) or
  Delete (which warns). "Not in storage" is `onRemote: 0`, so after choosing another storage this also holds for photos that
  only old versions use. "Delete permanently" and Start over still remove them.

**"This device hasn't synced since …"** (`src/lib/behind.ts`, `BehindNotice.tsx`; 2026-12-23): a notice above the journal
when a storage is connected and the last sync that worked was a day or more ago, because editing an out-of-date entry replaces
the newer text. When it last worked is kept in `meta` (`lastSync:<backendId>`), so it is known after a restart; a storage that
is chosen anew starts without one, and so does a device until its first sync with this version. It waits 5 seconds while a sync
is running (usually that catches up), but not when the sync failed or access is needed; it stays during retries and goes
with the next sync that works. **Try again** / **Sign in again** / **Allow access**, and **Hide** (until the app restarts or
has synced). Not with "Files inside this browser": no other device writes there. Settings shows "last synced" next to a problem.

**"This device's clock is about 3 hours ahead"** (`src/lib/clockCheck.ts`, `ClockNotice.tsx`; 2026-12-23): a notice above the
journal when the clock is 5 minutes or more off, because the newest edit wins by the device's clock. A storage that has a
clock of its own says how far off this device is (`FileStore.clockOff`, optional; only Dropbox): each day file it writes comes
back with Dropbox's time (`server_modified`), which must lie between sending and the answer, so a slow upload is never taken
for a wrong clock. A file sent with the contents Dropbox already has is not written again and comes back with its old time, so
an answer with a `rev` seen before is ignored. The notice goes with the first save after the clock was set right, or with
**Hide** (until the app restarts). It only warns: stamps and the merge are not touched.

**The status pill when a sync fails** (`src/storage/statusText.ts`; 2026-12-23): it says why in a few words and keeps
counting what waits: "No connection · 3 changes waiting", "Dropbox is full", "Dropbox isn't answering" (a request timed
out), else "Problem saving". The reason is worked out when the sync fails (`problemKind`: the browser says it is offline
or a request never got out; Dropbox's `insufficient_space` or the browser's `QuotaExceededError`; a timeout) and kept in
`StorageState.problem` until the next status; the full message stays in Settings and in the pill's tooltip. On a phone the
header is hidden while the keyboard is up, so the thin typing bar then shows a warning, and only when there is trouble
(`typingTrouble`): the short reason (a tap opens Settings), or "Sign in to Dropbox again" / "Reconnect folder" (a tap does
it). After lost access nothing retries by itself: a refused sign-in can only be mended by signing in.

**Unfinished edits** (`src/lib/openEdits.ts`, `UnfinishedEdits.tsx`; 2026-12-23): what is in an edit box (text, photo
references, picked time, and the version it started from) is kept as it changes, in memory and in `localStorage`
(`openEdits`), one per entry, notes included. So it survives the box leaving the screen (Settings, a tab, a search,
scrolling away) and a restart. It never syncs. Save, Cancel, Esc, "Keep the newer one" and typing back what was there forget it.
- A box does not reopen by itself (an open box hides the new-entry box): the entry's button says **Continue editing**, and a
  notice above the search lists the edits whose box is not on screen, with **Go to it** and **Discard** (which asks).
- It goes on from the version it started from, so a newer version that arrived since still stops the save (above).
- Entry deleted meanwhile (`GONE` from `saveEdit`, or the box disappeared): the notice shows the text with **Save as a new
  entry** (`saveEditAsNew`: with its photos, at the picked or the old entry's time).
- Entry erased for good **here**: the edit is forgotten too, because it holds the same text. Erased **on another device** (N2, 2026-12-24):
  the notice asks: **Save as a new entry**, or **Erase** (which asks once more).
- **Writing that was saved here but never sent** (`dirty`), in an entry that another device erased for good, is asked about in the same
  place: `applySynced` puts its text and photo references with the unfinished edits (`keepErased`, id `erased:<entry id>`) before the
  entry is scrubbed, unless an unfinished edit already holds all of it. The erased entry stays erased everywhere; saved as new it has an
  id of its own. Nothing of it goes to the storage before the answer. Its photos lose their "in storage" mark, because the other device
  removed them there, so they are sent again. Until the answer the private text stays on this device.
- Another window shows the same edits at once (the `storage` event).
- Its photos count as in use (`draftPhotoHashes`); one still being prepared when the box went is added (`addLatePhotos`).
  Start over forgets the edits on the device that starts over; a device that follows keeps them.
- A **new note** typed on a person's or place's page (**+ Add note**) is kept the same way (`src/lib/newNotes.ts`): one per page, under
  the id `new-note:<tag>` instead of an entry's. The button then says **Continue note**, and the notice says "Unfinished note". A rename,
  merge or "Make this a restaurant" on this device takes it along (a merge puts it below one that is already there). When no entry
  mentions the person any more, the page still shows the note so it can be saved.

**Catch-up entries** (`addEntry(text, images, at?)` in `db.ts`, `src/lib/catchUp.ts`, the "Writing for" switch in
`Capture.tsx`; plan: catch-up-plan.md): an entry written for a past day is an ordinary entry whose `createdAt` is the
picked day and time (to the minute; never in the future, a refused time saves nothing). The default time is noon for an
empty day, otherwise a minute after the day's latest entry, then a minute after each one just saved. **Nothing marks an
entry as written later and the file format has no new syntax**; it lands in that day's file like any other. Known side
effect: such entries count as midday in the week review's time of day. Notes ignore the switch.

**The unsaved new entry** (`src/lib/draft.ts`, 2026-12-23): what is in the entry box (text, Track name, "Note about", mode,
catch-up day and time, photo references) is kept as it changes, in memory and in `localStorage` (`entryDraft`), so it survives
the box leaving the screen and a restart. It never syncs, and it is removed when the entry is saved or the box is empty (a
picked day alone is not kept). `App` holds its photo list (`useEntryDraftImages`), so a photo still being prepared is not lost
either. Text shared from another app goes below it. Its photos are never removed as unused (`removeLocalImagesUnlessUsed`).
Start over forgets it on the device that starts over; a device that follows keeps it, photos included. Edits of
existing entries: "Unfinished edits" above.
When `localStorage` is full or blocked the draft lasts only while the app is open, and the box says so until it can be written
again or is empty (`draftKept`, 2026-12-24). When the database refuses a new entry, an edit or a delete (a full device, mostly),
the box or a message says "Not saved: …" / "Not deleted: …" and what was typed stays (`lib/failure.ts`).

Other local data lives in the Dexie `meta` table: `savedSearches`, `recentSearches`, `storage` (active backend id +
config, e.g. a folder handle), `sync:<backendId>` (file revisions from the last sync), `images:<backendId>` (image
paths confirmed in that storage), `missing:<backendId>` (since when photos of other devices are missing there), `had:<entryId>` (photos taken out of that entry, see "Delete permanently"), `originalsLimit` (the cache limit in bytes, 0 = none). `blobs` rows also carry `usedAt` (last opened, for the original cache). The theme and the journal layout (`journalLayout`: `cards` or `stream`) are in `localStorage`.

## File format (public contract)

```
<root>/
  2026/2026-11-08.md        one file per day that has entries
  .meta/tombstones.json     { "<id>": <deletedAt ms>, ... }
  .meta/purged.json         ["<id>", ...]   entries erased for good; ids only, sorted, never shortened
```

Day file, oldest entry first:

```markdown
# Sunday, 8 November 2026

## 09:14 <!-- id:01JC... created:1794171327958 updated:1794171327958 -->
Finished email triage. Next: draft report. #work

## 14:30
A heading without the comment (typed by hand) is accepted too.
```

- The `#` title is cosmetic and ignored when parsing. It stays in the day-first form (`fileDayHeading` in `lib/entry.ts`)
  although the screens show US dates (see "Dates and times on screen" below): changing it would rewrite every day file,
  and devices on different versions would keep undoing each other's headings.
- The time in a heading with an id comment is only for reading: `created:` is what counts. It is in the local time of the device that
  last wrote the file, and a file in which only those times differ is not written again (2026-12-24; `sameDayFile`), or devices in two
  time zones would take turns rewriting it for ever. So a heading time changed by hand stays until the file is next rewritten.
- An entry is everything from its `## HH:MM` heading to the next one. Body lines starting with `## ` are escaped
  with a leading `\` when written, and unescaped when read. So are lines that start with a heading's id comment (since
  2026-12-23, build 28; an older build shows that `\` as text).
- **A damaged heading line that still shows its id** (2026-12-23; `brokenHead` in `lib/markdown.ts`: the end or start of the
  comment, the `##`, the time or a stamp is damaged) is read as that entry's heading, so its text does not end up in the
  entry above. Text below it counts as usual. A stamp that cannot be read never beats another version. With no text below
  it, it gives no entry. A heading line that is gone, or without its id, cannot be told from text typed by hand.
- Hand-written headings get a stable id from day + time + text hash. After the next sync the file is rewritten with
  proper id comments.
- CRLF line endings are accepted.
- **Images:** a trailing block of lines `![<w>x<h>](images/<hex>.<ext>)` (blank lines allowed between them) after the
  text becomes the entry's images; the files are in `<year>/images/`. `WxH` is optional. Written as the text, a blank
  line, then one line per image; an entry without images is written exactly as before. Any other image syntax, or an
  image line followed by more text, stays plain text. A text line that would read as an image line is escaped with a
  leading `\`, like headings. Hand-written ids hash the whole body, image lines included, so they didn't change when
  image support arrived.
- Other files in the folder are ignored, so a README or notes in the folder are safe.

## Sync rules (`storage/sync.ts`)

Each run:
1. **List** files. Read `.meta/tombstones.json` and every day file whose `rev` differs from the last sync.
2. **Detect hand edits:** a file entry whose `updated` stamp equals the local one but whose text differs was edited
   outside the app. It gets a fresh `updatedAt` so it wins. Images count too (`sameImages`): adding or removing an
   image line by hand is an edit, so a removed line is not written back. **An entry with no text and no photos in the file is
   damage, not an edit** (2026-12-23): it counts as missing there and is written back, unless its stamp is newer than what
   this device has (a device with that version then puts its text back). Shorter or changed text is always taken as an edit;
   the text it replaces is kept for 30 days ("Replaced versions").
3. **Merge** by id: newest `updatedAt` wins; on a tie, a deletion wins; a tombstone beats any version not edited after it;
   an id listed in `.meta/purged.json` (or purged on this device) always ends as a scrubbed deleted entry, whatever
   version turns up (also one edited after the deletion).
4. **Write** day files that have dirty local entries (and the `prevDay` of an entry whose time was edited, so the day it
   left is rewritten without it), that changed after merging, or that are missing from storage
   (so a new empty folder gets everything). An entry belongs in the file of its `homeDay` (see "Time zones" below).
   **When a sync moves an entry to another file or deletes it, the file this device had it in is rewritten too**, also when that did not
   change (2026-12-24): it still holds the old copy, and a deleted text could be read there. An entry changed here while the sync ran is not
   updated, so the file the sync had it in is read again next time (`READ_AGAIN` in place of its rev). Remove files for days left with no live entries, except a file that has text but no entry the app can read (typed by hand without a `## HH:MM` heading): that one is left as it is. Write tombstones if changed.
5. **Save** merged entries locally with `dirty: 0`, skipping any entry edited in the app while the sync ran
   (`LocalStore.apply` compares `updatedAt` with the snapshot).

If anything throws, nothing is marked synced and the next run retries.

**Time zones** (added 2026-12-17; `homeDay` in `lib/entry.ts`): `day` is worked out from `createdAt` in the device's own time
zone, so an entry written at 11:30 PM where the PC is can be on the next day on a phone two hours ahead. The entry
still **stays in the day file it was written to**. Sync remembers that file in the local-only `fileDay` (set when an entry
is read from a file that is not its `day`'s; kept through text edits; dropped by `withDerived` once it equals `day`). It is
also set when this device itself changed time zone and an edit (`editEntry` in `lib/db.ts`) recalculates `day` to another
day: the entry stays in the file of its old `day` (not when a time edit has yet to sync: `prevDay` covers that). And
everything that builds a file path uses `homeDay(e)` = `fileDay ?? day`: the day files (`serializeDay`), the exports and
the year folder of a photo (`attachments.ts`, the viewer's download). The screens keep showing `day`, each device in its
own time. Giving the entry a new time on another day moves it to that day's file as usual (`prevDay` is then its old
file). An entry found in two day files (builds up to 26 could leave that) is kept in the earlier one, and
the other file is rewritten without it. Before build 25, two devices in different zones moved such an entry between two files on every sync.
The photo cleanup looks in the other years too ("Delete permanently" below).

**Deliberate limits:**
- **Removing an entry from a file by hand does not delete it**: it is written back. Sync apps (pCloud Drive,
  Syncthing) can briefly deliver a stale copy of a file, and treating "missing" as "deleted" would wipe real entries
  on every device. Deletions go through the app (tombstones).

### Two windows of one device (`storage/turns.ts`)

Added 2026-12-24. A browser tab and the installed app share one database and one saved sync state, so two syncs at once could
each write a day file without the other's entry, and the state then said the file was up to date: the entry stayed on this
device only. Now the windows take turns, with two Web Locks:

- **Text:** held while the entries are compared and written.
- **Photos:** held for a whole sync, and for every job no sync may run beside (`exclusive`: Start over, choosing a storage, the
  photo cleanup, Delete permanently). Always taken before the text lock.

While one window sends photos, another one syncs only its text, and does its photos by itself when the first is done. It waits for the
photos too when it finds more to do than text: a start-over to follow, a day file that vanished, photos of entries erased for good.
The browser frees the locks of a window that closes. Without Web Locks everything runs as before.

**Stop, or another storage chosen, in one window counts for all** (2026-12-24, `changedElsewhere` in `manager.ts`). Each window has its
own open store, so before each sync, again when its turn comes, and when it comes back into view, it compares the saved storage
(module and `connectedAt`) with its own. When they differ it lets go of its store first, then stops too or opens the new one; if that one
can't be opened yet, nothing goes to the old one. Start over, the photo cleanup and Delete permanently erase nothing in such a window: they say so,
and the person tries again. A sync that was already past the check when Stop was pressed in another window is finished, photos included.

### Delete permanently (`lib/purge.ts`, `purgeDeleted` in `storage/manager.ts`, Settings > Deleted entries)

Delete is soft: the entry waits in Settings > **Deleted entries**, where it can be restored (`restoreEntry`: `deleted: 0`
with a newer `updatedAt`, which beats the tombstone everywhere) or erased for good. Erasing never removes the tombstone;
it scrubs the row instead (`scrubEntry`: `text: ''`, no images, no tags, `deleted: 1`, `purged: 1`, `updatedAt`
unchanged) and lists its id in `.meta/purged.json`. Order, so nothing can come back or be orphaned:
1. sync first (the tombstone must be in storage; with a storage connected only rows with `dirty: 0` are erased; with
   no storage they are erased directly, and `purged.json` is written when one is connected later);
2. write down the entries' photos and their paths, with those of old versions and those taken out before (`withEveryPhoto`; `erase:<backendId>` in `meta`, `noteErased`), because
   afterwards nothing names them. Closed after this step, nothing is lost: a photo an entry still uses only leaves the list;
3. scrub the rows (`purgeLocal`, marked dirty so the next sync writes `purged.json`) and drop their old versions and photos from this
   device, all in one transaction;
4. remove the photo files from storage (`erasePhotos`), in every year folder the viewer would try (`inEveryYear` in `cleanup.ts`), here
   and on the other devices: an entry that moved to another year can have left its file in the old one.
A photo a live entry or a restorable deleted entry still uses stays. **Photos taken out of the entry before** (N4, 2026-12-24): taking a photo out
keeps its file, and then nothing names it. So each device remembers in `meta` (`had:<entryId>`, never synced) which photos an entry lost, here or
through a sync, and on which day it was then, for the year folder (`rememberTakenOut` in `db.ts`). That does not count as a use of the photo. It goes with the erase and
with Start over. **Step 4 may fail or break off** (N3, 2026-12-24): what is left
stays on the list, the message says how many photos could not be removed yet, and every sync goes on until they are gone (while
some are left, a check never ends after the cheap "anything changed?" question). "Nothing was erased" is said only when step 1 fails (no
access, no connection, storage full) or the storage was changed in another window, and then it is true. **A storage used before** (after Stop,
or with another storage in use; N5, 2026-12-24) can't be reached. The photos go on its list too (`usedBefore` in `manager.ts`: there was a
sync with it once), so the first sync after connecting it again removes them, and the entry's id reaches `purged.json` then. Until
then the question and the message say that a copy can still be there and on other devices (`elsewhereNote`). It warns and does not refuse:
someone who left a storage for good must still be able to erase here.
Other devices read `purged.json` at their next sync and scrub their copy (a tombstone alone leaves a deleted entry's
text on the device that holds it). Their photos go too (2026-12-23, `storage/cleanup.ts`):
- photos of an entry on the list are not sent any more (`pushImages` reads `purged.json` when it has something to send);
- before the scrubbed entry is saved, its photos are written down in the same list, also those that this device
  knows from an old version or remembers as taken out (N4, 2026-12-24; `LocalStore.withEveryPhoto`). After the text sync they are removed from
  storage and then from the device (`erasePhotos`). What fails stays on the list for the next sync;
- a photo that any live or restorable entry uses stays; one on the unsaved new entry waits until that is saved or dropped.

A device still running an older app version ignores the list and keeps its deleted
copy (its tombstone handling still stops it from reviving the entry).
Cloud storage may keep file versions of its own (Dropbox: about 30 days); the app can't erase those.
- If the same entry is edited in a file *and* in the app before a sync runs, the app's version wins.

### Images in a sync run (`storage/syncAll.ts`, `storage/attachments.ts`)

A run is **text sync → push images → remove photos of erased entries → pull images**. Both image passes are backend-agnostic like `sync.ts`, run only
if the module has the blob methods, and sit in their own try/catch: an image problem never blocks or fails the text
sync. It is counted, shown, and retried next run. Image files are never deleted automatically (the exceptions are the
user-confirmed cleanup in Settings, see "Platform plan and data safety", and "Delete permanently" above), not even when the
entry using them is deleted, and `list()` never returns them (it runs every sync).

The text goes first because a photo can take minutes on a slow connection and the app is often closed before that; until build
29 photos went first, and then no text got through in either direction. The price: a day file can name a photo that is not in
storage yet (the other device shows "Not synced yet" and looks again at each sync). What the text sync did is saved right after it
(`onText`: `sync:<backendId>`, `lastSync:<backendId>`), so closing the app during the photos loses nothing. If the text sync fails,
the photos are still sent, so a day file that keeps failing does not strand them (not after a timeout).

1. **Text sync** (the rules above). If a day file this device had synced is gone from storage while its entries are
   live, photos may be gone too: before the file is written back, the list of confirmed paths and every `onRemote` are reset
   (`ImageLocal.forgetStored`), so the push looks for all of them again. Only the device that finds the file missing
   notices: once it is written back, other devices see nothing unusual.
2. **Push** (`pushImages`): every
   original this device holds is written to each `<year>/images/` folder whose live entries use it, plus
   `.thumbs/<hash>.webp`, photo by photo, the thumbnail right after its photo (N11, 2026-12-24): when the app is closed in between, other
   devices miss only the photos that did not get through. Not the thumbnail first: it would hide that the photo never came. `writeBlob` never overwrites: the same size is accepted, a different file with that name is
   an error for an original. A thumbnail that is already there counts as done whatever its size, unless it is empty (two devices can make
   different ones of one photo). Paths confirmed in storage are remembered per module (`images:<backendId>` in `meta`), so a quiet sync
   touches no image files. An original is marked `onRemote: 1` once every year copy it needs is confirmed. One without
   the mark (`ImageLocal.unsaved`) is always looked for, even if its paths were confirmed earlier (attached again after
   the cache dropped it, or found missing before a drop). Choosing a new storage resets that list and every
   `blobs.onRemote`.
3. **Pull** (`pullImages`): every image a live entry uses gets a thumbnail on this device. It downloads
   `.thumbs/<hash>.webp` (small, so eagerly; the original's size comes from the image line); if storage has none but
   this device has the original, it makes one in the worker and writes it back. An image that is nowhere yet (the
   other device hasn't uploaded it) is reported **missing** and looked for again next run. A failed read is counted as
   failed, not missing. Formats without thumbnails (HEIC, AVIF) are skipped. A quiet sync reads nothing: only images
   without a local thumbnail are looked up.

**Originals are never downloaded by sync.** The photo viewer asks for one when it opens (`loadOriginal` in
`manager.ts`, `fetchOriginal` in `storage/originals.ts`). It tries the entry's year folder, then the other years that use
it, then the years next to it and every other year the journal knows (`otherYears`): when an entry moved to another year and no device had the
original any more, it is still in the old folder. Nothing is moved or deleted for this; the next sync of the device that opened it writes it to
the right folder too. It only accepts bytes that hash to the file name (a file replaced by hand is never taken for the photo). The
download is kept (`onRemote: 1`, so it may be dropped again) and a missing thumbnail is made from it. Local originals
are a bounded cache: see "Platform plan and data safety".

**What the user sees:**
- A row on screen picks up a thumbnail that arrives later, at the same height (`useThumbUrl` watches the `thumbs`
  table; `UrlCache.retry`).
- A missing image's box says **"Not synced yet"** (dashed edge) until it arrives (`missingImages` in `manager.ts`, a
  `KeySet` recomputed every sync, so only rows whose answer changes re-render). Settings gives the count.
- After **3 days** that box says **"Photo hasn't arrived"** (2026-12-23; `lib/latePhotos.ts`, `lateImages` in `manager.ts`), and the viewer
  and Settings say what to do: open the app on the device that added it, and that the photo may be lost if that device is gone. Each
  device counts from when it first found the photo missing (meta `missing:<backendId>`); a sync that could not check some photos
  forgets nothing, and another storage starts afresh. The app keeps looking at every sync.
- The status badge adds **"· N photos waiting"**: photos on this device that storage doesn't have yet and a live entry
  uses (`imagesWaiting`, a live count like "changes waiting", so it shows before the next sync and drops to 0 after a
  good one; photos of deleted entries or discarded drafts never count), plus photos the last pull failed to fetch.
  The last image error is shown in Settings ("will retry").

**When sync runs** (`storage/manager.ts`): on startup, ~1.5 s after local changes, when the page is hidden or
shown again, every 5 minutes, and on "Save now". Only one sync runs at a time; a request made while one runs sets a
flag and the run repeats once. After every successful sync (and every original download) the manager trims the original
cache (`trimOriginals`). Jobs that edit the per-storage `images:<id>` list, such as the photo cleanup, run through
`exclusive`: they wait for a running sync, and any sync requested meanwhile waits for them, then the manager syncs again.
Choosing a storage (`adopt`) is such a job too, so a sync with the old storage ends before the new one's state is reset;
every pass of a sync reads the store and its id together; and a sync that ends after "Disconnect" saves and shows nothing.

**Cheap checks (`FileStore.changes`, optional).** Every full sync costs several requests (listings, the start-over
marker, tombstones). A module may offer `changes.bookmark()` and `changes.changedSince(bookmark)`. The manager takes a
bookmark *before* each full sync (so changes made during it show up next time) and keeps it in memory. A later check,
when the page is shown or hidden, stops after one `changedSince` question if the answer is "no" **and** nothing is waiting
here (`canSkipFullSync`: no unsaved entries, no photos to send, none that failed to arrive, none missing from other devices).
It is always a full sync when there is no bookmark (start, after any error, a new storage), for "Save now", the 5-minute
timer (the safety net), the photo cleanup, Delete permanently and Start over (`force`). `changes` may only save work:
when unsure (expired bookmark, network error) it answers "changed" or gives no bookmark. Dropbox uses its cursor:
`get_latest_cursor` (whole app folder, recursive, with deletions) and `list_folder/continue`. A module without `changes`
is simply checked in full every time. One cost: the sync's own writes show up as a change at the next check, so one more
full sync follows each save. Settings says "Checking…" instead of "Saving…" while nothing is waiting to be saved.

## Storage modules

```ts
interface FileStore {           // what a module implements
  list(): Promise<{ path: string; rev: string }[]>   // recursive; rev changes when content changes
  read(path): Promise<string | null>
  write(path, content): Promise<string>                // creates folders; returns new rev
  remove(path): Promise<void>
  // optional, for images; without them a module syncs text only
  readBlob?(path): Promise<Blob | null>
  writeBlob?(path, blob): Promise<void>               // never overwrites: same size = no-op, else BlobCollisionError
  hasBlob?(path): Promise<{ size } | null>
  removeBlob?(path): Promise<void>                    // missing file = no error; only the user-confirmed photo cleanup calls it
  removeAll?(): Promise<void>                         // delete the year folders, .meta, .thumbs (nothing else); only "Start over"
}
interface StorageBackend<Config> { // how the app offers and reopens it
  id, name, description
  unsupportedReason(): string | null
  setup(): Promise<{ config, store, label }>          // interactive, runs in a click handler (a sign-in module leaves the page here)
  resumeSetup?(href): Promise<{ config, store, label }> // only sign-in modules: finish setup from the return URL (storage/resume.ts)
  accountOf?(config): string | null                    // only modules with accounts: a stable id of the account, null = not known
  open(config, interactive): Promise<OpenResult>       // reopen from saved config; may need permission
  insideBrowser?: boolean  // its files live in this browser's own data: local originals are never dropped for it
}
```

Paths use `/`. `config` must survive IndexedDB structured cloning (a directory handle is fine; a class instance is not).

**Images need the three blob methods.** `readBlob`/`writeBlob` move bytes as they are (no text decoding), `hasBlob`
answers with the size only (cheap: no download). `removeBlob` is a fourth, optional method used only by the
user-confirmed photo cleanup; a module without it is left alone by the cleanup (only this device is cleaned). A module without them syncs text only: image lines still sync, the
photos themselves stay on the device that added them. Set `insideBrowser` when the files are wiped together with the
browser's data (OPFS): then a stored file is not a separate copy, so the app keeps every local original.

| Module | Status | Notes |
|---|---|---|
| `folder`: Folder on this computer | done | Text and images. File System Access API. Chrome/Edge desktop only. Permission usually has to be re-granted after a browser restart ("Reconnect folder" badge). Choosing a folder inside pCloud Drive/OneDrive/Syncthing gives sync for free. |
| `browser`: Files inside this browser | done | Text and images; `insideBrowser`. OPFS. Works everywhere incl. Android, but is wiped together with browser data. |
| `dropbox`: Dropbox | done (2026-11-12) | Text and images, in `Apps/<app name>/`. OAuth PKCE redirect with a refresh token. Works everywhere incl. Android. The user reported Windows ↔ Android on the hosted app "appears to be working" (details in PROGRESS.md item 10). See "Dropbox notes" below and docs/CLOUD-STORAGE.md. |
| `pcloud` | stopped (2026-11-17), code removed 2026-11-18 | Was built (`backends/pcloud.ts`, `pcloud-store.ts`; last in `ff75bef`) but never offered: with an OAuth token a web page can save to pCloud but not read files back. See "pCloud notes" below and pcloud-plan.md. |
| `github` | idea | Files in a private repo via the GitHub contents API (a token pasted into the app; free version history). |
| `onedrive`, `gdrive` | ideas | OneDrive simple upload is 4 MB (photos need upload sessions); Google Drive has fiddly sign-in rules. |
| native folder (Tauri) | idea | Real folders on Android once there's a native build. |

**Start over** (Settings, added 2026-11-12; `storage/startOver.ts`, `startOver()` in `manager.ts`): erases the whole
journal on this device and in the connected storage, after the user types START OVER (a text-only backup is offered
first). Every device would otherwise upload its copy again, so the storage gets a marker, `.meta/reset.json`
(`{ id, at, before? }`, not a diary file: `list()` never returns it and the sync engine ignores it). Each device remembers per
module the marker ids it has acted on (meta `reset:<id>`: the last one, or `none`; `resets:<id>`: all of them). At the start of each sync: a marker it hasn't seen
while it remembered others (or `none`) → it clears its own copy (`eraseLocalJournal`: entries but for the empty rows of erased ones, photos, `sync:*`,
`images:*`; settings stay), **except live entries this storage never got** (see below), and shows "Journal started over"; nothing remembered yet → if it **had synced with this
storage before** (its `sync:<id>` lists files: it ran an older version) and there is a marker, it clears too; if it
just connected (sync state empty), it only remembers the marker, so connecting a device still merges its entries.
(Fixed 2026-11-12 after the first real test: a phone that updated after the PC started over remembered nothing and
uploaded its old copy again.) Order on the starting
device: a note (`starting-over.json`, `{ id }`, in the top folder, which is not emptied), `removeAll()`, the marker, the note away, then the
local erase. So a failure part-way never leaves a marker without the storage emptied, and a failure before that changes nothing locally.
**While another device is emptying the storage** (2026-12-24; `waitForStartOver` in `manager.ts`): a sync that finds the note sends
nothing (status `waiting`, "Another device is starting over") and tries again after 20 seconds. It looks at the start of each sync, and again before
it writes back day files that vanished (`beforeWriteBack` in `syncAll.ts`): the note first, then the marker, so one of the two is always found. A marker found
there starts the sync again, to follow it. A note counts for 10 minutes from when this device first saw it, by its own clock and
also while the app is closed (meta `startingOver:<id>`); after that the other device probably broke off and all goes on as if there were no
note. A note whose marker is there is ignored. The device that wrote it removes it at its next sync, unless another window of it is starting over right now (a Web Lock; since 2026-12-24 its other windows wait for their turn anyway).
**An old marker that comes back** (2026-12-23; files restored in Dropbox) is not a new start-over: a device ignores every id it
has acted on, and each marker names the earlier ones in `before`, for devices that joined later. `reset:<id>` stays plain text
because a tab still running build 29 or older reads it.
**What was erased for good stays erased** (N6, 2026-12-24): `eraseStorage` reads `.meta/purged.json` before it empties the storage and writes the
ids back right after, before the marker, together with those this device knows. `eraseLocalJournal` leaves the empty rows of erased entries (`purged: 1`: id and
times, no text) on every device, so an id that was never sent, or a list lost on the way, reaches the storage at the next sync, with its time in
`tombstones.json`. Old files put back later then can't bring those entries back, nor can "Keep everything".
**What a clearing device keeps** (2026-12-23; `unsentTo` in `manager.ts`): entries still waiting to be sent (`dirty`), new or
changed, with their photos and old versions; they are sent in the same sync. If another storage was used since the last sync
with this one, also everything changed after that sync; if no sync with this storage ever finished, everything. Unsent
deletions are not kept.
**Signing in again** (2026-12-23) to the account this device used before (`compareAccount`) is not a new connection: it keeps
`reset:<id>` and `lastSync:<id>`, so a start-over since is followed. **After "Stop" or another storage in between** the app
asks first when old entries would be erased (`startedOverMeanwhile`, `askStartedOver`): "Clear this device", "Keep
everything" (as if newly connected: the old journal is sent again) or Cancel (stays disconnected). Nothing is sent or erased
before the answer. If the account is not known on either side, the device counts as newly connected and keeps its entries.
**A folder, and an account used earlier** (N8, 2026-12-24) ask the same. `connect` looks for a marker this device has not seen before it
opens a storage without a sign-in, also when that one is still in use. A folder can't be told from another one, so its `reset:<id>` stays after Stop and the
question warns against "Clear this device" when it is not the folder used last. For accounts, `replaceSaved` keeps what this device knows about the one it leaves
apart from the others (`lastSync:`, `reset:` and `resets:` with `<id>#<account>`). Back in that account, the question about a different account comes first, then the one about
the start-over; "Clear this device" keeps what that account never got, also when the other one has it.
Stop pressed during a sync ends it before it clears or sends anything more: the sync works with the store through `whileOurs` (`manager.ts`), which refuses every
request once this window has let go of the store, also in the middle of the day files or the photos (N9, 2026-12-24). The one request already on its way can't be called
back, so that one file or photo may still arrive; nothing of that sync is saved as sent. Another storage chosen while a sync runs waits until that sync is done.
A Start over that this device began and did not finish (the app was closed while the storage was being emptied) is said at the next sync: the device finds its own
note without the marker, takes the note away and shows "Start over didn't finish" in the header and in Settings until OK (`startOverBrokeOff`, in memory only). The journal
is still on the device and goes to the storage again. With the marker there, the storage was emptied: the device then clears itself like one that follows.
Limits: an old entry with an unsent change comes back on every device; its photos do not if only the storage had
the full copies; a device still running an older version uploads its old copy (open the app on every
device first); "Folder on this computer" can't reach other copies of that folder's files in other sync apps' history.

**Adding a module:** implement `StorageBackend` in `storage/backends/<name>.ts`, register it in `backends/index.ts`
(and remove it from `PLANNED_BACKENDS`), then test it against the sync engine the same way `sync.test.ts` uses
`memoryStore` (and, with blob methods, the way `attachments.test.ts` does). Nothing else should need to change.

**Dropbox notes** (built 2026-11-12; files: `backends/oauth.ts` sign-in, `backends/dropbox-store.ts` the FileStore,
`backends/dropbox.ts` the module, `resume.ts` + `oauthPending.ts` the return; tests run against `backends/fake-dropbox.ts`):
- **Sign-in:** OAuth code flow with PKCE (no client secret) and `token_access_type=offline`, as a **full-page redirect**
  (a popup's `opener` is unreliable from an installed Android app). The verifier and `state` wait in the IndexedDB meta
  table (`oauth:pending`, 30 min), so the return can be finished in whichever tab of the origin it lands in; a window
  that becomes visible, or is about to sync, follows a storage another tab chose (`connectedAt` in the saved storage). The URL is cleaned
  after the return. A failed return shows "Sign-in not finished" and leaves the old storage as it was.
- **Saved config:** `{ refreshToken, accountId }` only; the access token stays in memory, refreshed when about to expire
  or after a 401. A refused refresh (`invalid_grant`, e.g. the app was removed in Dropbox) becomes `NotAllowedError`,
  shown as "Sign in to Dropbox again"; "reconnect" for a sign-in module signs in again (a fresh sync state; a start-over is still followed).
- **A different account** (2026-12-23; `compareAccount`, `askOtherAccount` in `manager.ts`): a finished sign-in is compared with
  the account this device last used (`accountId`). When they differ, nothing is saved or synced with the new account until
  the person presses "Use this account"; then the journal is copied there and merged. Cancel, Back or closing the app
  drops the new sign-in. Meanwhile, and after a Cancel, the old storage goes on as it was. The last account's id (no
  sign-in, no email) stays in meta `account:<id>`, and in the keys of accounts used earlier ("Start over"), after "Stop", a change of storage and Start over. An id that is not
  known on either side never blocks a sign-in.
- **The app:** a **scoped app with App folder access** (`Apps/<app name>/`; the user's app is "Interstitial Journal"),
  scopes `files.metadata.read/write` and `files.content.read/write`, redirect URIs = the hosted address,
  `http://localhost:5173/` and `http://127.0.0.1:5173/`. The App key is public, in `DROPBOX_APP_KEY`; the app secret
  and all tokens are never committed.
- **Files:** `rev` = Dropbox `content_hash` (same content, same rev on every device). `list()` reads the root (`""`),
  then each `YYYY` folder and `.meta` one level deep (images are never walked). Text uploads use mode `overwrite`,
  photos mode `add` without autorename (a conflict re-checks the size: same = fine, else `BlobCollisionError`).
  Every upload carries its own `content_hash` (since 2026-12-23), so Dropbox refuses a file that arrived cut off or
  damaged: what was there stays, the entry or photo still counts as not saved, and it is sent again at the next sync.
  Arguments for upload/download go in the `Dropbox-API-Arg` header with non-ASCII as `\uXXXX`. Errors are matched by
  `error_summary` prefix (not-found is `path/not_found`, but `path_lookup/not_found` for `delete_v2`). 429/503 wait for
  `Retry-After` (up to 4 times). Paths are case-insensitive. One upload is at most 150 MiB (phone photos are far below).
- **Confirmed for real (2026-11-12, localhost):** the sign-in and token exchange, browser (CORS) calls, the `""` root.
- **Limits:** the built-in Claude browser pane can't use Dropbox passkeys (test in a real browser). "Stop" forgets the
  sign-in on this device but does not revoke it at Dropbox (the user can remove the app under Dropbox settings >
  Connected apps).

**pCloud notes** (from a CORS check on 2026-11-08; sign-in details read in pCloud's docs on 2026-11-12). **Stopped
2026-11-17:** measured against the real API, a web page with an OAuth token can list, save and delete, but every way to
read a file's content is refused (`getfilelink` 7010 or a download host without CORS; `getzip`/`gettextfile` 1000).
The code was removed on 2026-11-18 (last in `ff75bef`). The table of calls and the idea for later (pCloud's own login
and an `auth` token) are in pcloud-plan.md. The app's
token sees its app folder (`Applications/Interstitial Diary/`) as "/". The notes below are the original plan:
- Use the **HTTP API** (`api.pcloud.com` US / `eapi.pcloud.com` EU). It returns `Access-Control-Allow-Origin: *`.
- **WebDAV has no CORS headers**, so browsers can't use it.
- Preflight allows no custom headers, so send the token as the `access_token` parameter, not an `Authorization` header.
- Auth is OAuth2, **token (implicit) flow** (pCloud's recommendation for pure browser apps): redirect to
  `https://my.pcloud.com/oauth2/authorize?client_id=...&response_type=token&redirect_uri=...`, and the token comes back in
  the URL fragment with `locationid` (1 US, 2 EU) and `hostname` (the API host to use). Tokens do not expire. The app must
  be registered in pCloud's developer console with the redirect URL (the hosted address exists now: the registration, which
  may need manual approval, is what is pending).
- Useful calls: `listfolder` (recursive, gives `hash`/`modified` for `rev`), `getfilelink` or `file_open/file_read`,
  `uploadfile`, `deletefile`, `createfolderifnotexists`.
- For images: `uploadfile` takes the bytes as they are; `getfilelink` downloads them; `stat` (size) serves `hasBlob`.
  Fetch the `.thumbs/` folder's listing once per sync rather than one `stat` per photo if many are looked up.

## Search

One search bar; filter chips write the same syntax. Parser: `search/query.ts`. Engine: `search/engine.ts`.

| Query | Meaning |
|---|---|
| `report draft` | all words must match; prefix match, fuzzy for words over 4 letters |
| `"email triage"` | exact phrase |
| `#work #tired` / `#work\|#personal` | all tags / any tag |
| `@sarah_jones` / `~home` / `@sarah\|@tom` / `#work\|~home` | a person / a place (`$blue_door`: a restaurant); groups may mix `#`, `@`, `~` and `$`. They are matched on stored keys, so `#sarah` and `@sarah` are different. A symbol with no usable name (`~5`, `@3pm`) is searched as a plain word |
| `-#personal` / `-@sarah` / `-~home` / `-meeting` / `-"a phrase"` | exclude |
| `on:2026-11-08`, `from:2026-11-01 to:2026-11`, `in:2026-11`, `in:2026` | dates (day, month or year precision) |
| `today`, `yesterday`, `last:7d` / `w` / `m` / `y` | relative dates (`last:7d` = the 7 days ending today; `last:1m` on March 31 starts March 1: a shorter month's last day stands in for a missing day) |
| `time:09-12`, `time:22-05` (wraps midnight), `after:22:00`, `before:7`; or 12-hour: `time:9am-12pm`, `time:10pm-5am`, `after:5:30pm`, `before:7am` | time of day (end exclusive). Both forms always work, any capitals; the 12-hour hour is 1 to 12, and `12am` ends a range at the end of the day (`time:6pm-12am`, `before:12am`). `time:9-5pm` reads as 9:00 to 17:00 |
| `day:mon`, `day:weekend`, `day:mon,fri` | weekday |
| `has:image` / `-has:image` | only entries with photos / only entries without (`has:photo`, `has:images`, `has:photos` work too) |
| `event:"Jack's 40th"` / `event:party` | only entries that name this event, i.e. contain a `!"Jack's 40th"` marker whose **whole** title matches (capitals and spacing ignored; curly quotes are fine; quotes are optional for a one-word title). Several `event:` tokens must all match. It matches every event with that title, so a yearly birthday finds all its years: add `in:2026` to narrow. The title in plain prose, or a longer title that starts the same (`Lisbon trip dinner`), does not match |
| `has:event` / `-has:event` | only entries that name any event / only entries that do not |

Date filters intersect. Unknown `key:value` tokens are treated as words. Bad filter values show an error under the
search bar. Results are sorted by relevance when there are keywords, otherwise newest first.

## UI

- **Header:** app name, five tabs (Journal, Calendar, Photos, Tags, Tracking), and at the right one group of the storage
  status badge and a **gear icon** that opens Settings (it is not a tab; the badge opens Settings too). On a phone the header
  has two rows: the name and that group on top, the five tabs sharing the row below (`.top` and `.top-end` in `index.css`;
  `?view=events` still works and opens Calendar > Events, `?view=tracking` opens Tracking). With no storage chosen
  the badge is hidden, except a red "⚠ Photos only in this browser" once the device holds photos.
- **Search bar** (always visible): tag autocomplete, chips, saved (★) and recent searches, `?` syntax help.
- **Manual** (Settings, top card, hidden until "Show the manual"): short static text on writing, tags/people/places,
  events, search (the same `SEARCH_SYNTAX` table as the `?` help), the tabs and where data lives (`ManualCard.tsx`).
- **Journal:** a chat. One continuous scroll through all days, oldest at the top and newest at the bottom, with the
  capture bar pinned at the bottom. Entries are left-aligned bubbles (time underneath; Edit/Delete on hover, always
  visible on touch screens). A faint divider shows the gap since the previous entry when it is an hour or more.
  Two layouts, chosen with the **Days / Stream** toggle and remembered: *Days* puts each day in its own box with a date
  header and entry count; *Stream* is one unbroken chat with a thin date divider between days. The header shows the day
  currently at the top; the arrows, date picker and **Latest** button jump between days. Saving an entry scrolls to it.
  A day or entry opened from elsewhere (calendar, search, a page) counts until the journal leaves the screen; after that it opens at the newest entry.
- **Photos:** attach in the capture box (or while editing) by pasting (only taken over when the clipboard holds
  files), dropping, or the Photo button; up to 10 per entry, a warning over 100 MB, text still required. In a bubble: one
  photo at its ratio (max 320×260), 2–4 as a grid of squares, 5+ as four with "+N". Clicking opens the **lightbox**:
  original after the thumbnail, ←/→ within the entry, wheel/pinch/double-click zoom, drag to pan, Esc or Back to
  close (it is a history entry), Save (download original), Remove (takes it off the entry; the file is kept, and when the photo has not
  arrived the question says instead that it will not be sent any more: `removeQuestion` in `lib/latePhotos.ts`). An
  original that isn't on this device is downloaded from storage when opened (the thumbnail shows meanwhile); if
  storage doesn't have it yet, a note says so with "Try again". Formats the browser can't show (HEIC, AVIF) show a
  placeholder with Save.
- **Photos view** (header tab between Calendar and Tags): every photo of every live entry as a grid of square
  thumbnails, newest day first (newest entry first within a day, an entry's photos in their own order), under a heading
  per day with its photo count. Virtualised like the journal (`lib/photoRows.ts` turns entries into day and tile rows;
  `components/PhotosView.tsx`). The number of columns comes from the width (tiles of at least 104 px, never fewer than 2:
  3 on a 375 px phone, 6 at full width). Tiles are squares sized from the grid width alone, so a row's height never
  depends on what has loaded. Clicking a tile opens the lightbox on that entry's photos; clicking a day's heading opens
  that day in the journal. A photo without a thumbnail shows the same placeholders as in a bubble.
  **Filtering** (`lib/photoFilter.ts`): a box above the grid takes the same words as the search bar (`#trip @sam ~lisbon
  from:2026-06 last:3m event:"Lisbon trip" tired`): it runs the search (`parseQuery` + `runSearch`) on the entries that have
  photos and shows the matches, so there is no second parser and every search filter works here. Only entries with photos are
  ever shown (`-has:image` changes nothing). Under the box: quick chips for the most used tags, people and places among
  entries with photos (click to add or remove one, like the search chips) and, with photos from more than one year, a year
  choice (it adds or replaces an `in:YYYY` word). The count reads "4 of 10 photos" while filtering. Misunderstood words
  show an error; "No photos match" offers to clear the filter. The filter is not remembered between visits.
- **Results:** match count, sort, a histogram of matches over time (click a bar to filter), entries with highlights;
  clicking a date opens that day with a "Back to results" link.
- **Calendar:** month or year heatmap; click a day to open it. The switch also has **Events** (below; the chosen mode is kept by
  `App.tsx` while the app is open, so event chips can open Calendar on it) and **Week** (the weekly review), which shows one
  Sunday-to-Saturday week with ‹ › to move between weeks (not past the current one) and "This week" to come back. It is worked
  out from the entries each time (`buildWeekReview` in `lib/weekReview.ts`; nothing stored, nothing to sync): entries,
  days written (of 7), photos, the busiest day (the earliest if tied) and the change against the week before; a bar per day
  (click opens that day); entries by time of day (night 0–6, morning 6–12, afternoon 12–18, evening 18–24, by the hour
  written); the most used tags, people and places (click searches it); and the events with an entry that week (click opens
  the event). One hue (the calendar's green ramp), the busiest day the darker step. The hours of each part of the day
  are worded for the device's clock (below).
- **Dates and times on screen (US conventions, the user's choice 2026-11-19):** spelling is American (`canceled`,
  `misspelled`, `color`, `center`, `normalize`: use it in code, comments and docs too). Dates are written month first:
  `longDayLabel` "Thursday, November 19, 2026", `shortDayLabel` "Thu, Nov 19, 2026", `eventDateLabel` "Nov 8–10, 2026"
  (fixed, not read from the device). **Times follow the device's 12/24-hour setting** (`lib/clock.ts`:
  `uses12HourClock` reads it from the browser's locale once per page load, `clockLabel` "5:31 PM" or "17:31", `hourRange`
  for the week review, `searchHour` for the quick chips); a change of the system setting shows after reopening. Weeks
  start on **Sunday** (Calendar month grid, Week review, `weekStart`). Not affected: the saved Markdown files (`## 09:14`
  and the `#` title, see "Day file"), the Edit box's date field and the backup date (the browser's own formats), and the
  search words, which accept both clocks. `timeLabel` (24-hour) is for files and the date field only.
- **Tags:** a Tags / People / Places / Restaurants switch (one tab per kind in `TAG_KINDS`, each with its count); per name the
  entry count and last-used date; a rename also changes deleted entries that can be restored, on this device only and without a new
  `updatedAt` (that is their deletion time) or a sync, and does not count them; rename/merge within the kind (a person's new name may be typed as "Sara Jones",
  stored `@sara_jones`; a name that already exists offers a merge). Clicking a person or place opens **its page** (kinds
  with `hasPage`; plain tags still search straight away): entry count, first and last mention, a bar per month (click a
  bar to show only that month), "Search these entries", and the entries newest first. The page lives inside the Tags view
  (`TagPage.tsx`), not as a header tab.
- **Events view** (Calendar's fourth switch, Month | Year | Week | Events; it was a header tab until 2026-11-15): every event as a row (date or range such as "6–8 Feb 2026", title, number
  of entries) under a heading per month of the day it started; a title filter, a year select (shown when events span
  more than one year) and Newest / Oldest / A–Z sort (`lib/eventRows.ts` filters, sorts and groups; `EventsView.tsx`).
  Clicking a row opens the **event page** inside the view: dates, entry count, **Rename event**, and its entries oldest
  first. An event chip ("🎉 Jack's 40th birthday", blue `--event`) in any entry opens its event through
  `OpenEventContext` (`components/eventNav.ts`, provided in `App.tsx`, read by `EntryItem`), which picks the event whose
  entries include that entry (it switches Calendar to Events). Four tabs and the gear fit 375 px in one row with the tighter
  padding in the `max-width: 520px` block.
- **Tracking view** (header tab after Tags; `TrackingView.tsx`, logic in `lib/tracking.ts`, see "Tracking" above): a switch
  **Active | Done | All** (each with its count) and a sort **Newest | Oldest | A–Z**, then a card per item: its first photo (a
  76 px square, opens the viewer), the name with its state icon (📌 ★ ✓), the note (the entry's text without the marker, three
  lines at most, tags and people clickable), "Added <day>" or "Done <day>", and buttons: **☆ Star / ★ Unstar** and **✓ Done**
  for an item being watched, **Track again** for a done one, and **Delete** (asks, then the entry's normal soft delete: it
  leaves the journal too and can be restored in Settings > Deleted entries). Starred items are on top in Active (and in All's
  active group) whatever the sort. All shows two groups, Active and Done, with headings when both have items. The name
  opens the item's page (inside the view, "← Tracking"): the same buttons and the entry as the journal shows it (full text,
  every photo, Edit with the time and photo fields, Delete); deleting there returns to the list. There is no filter box and
  no manual order on purpose. The page's choices are not remembered between visits.
- **Track form and chips** (step 4): next to Photo in the capture box a **📌 Track** button turns the box into a tracked item:
  a name field above the note (the box itself; the note is optional), one photo at most (`useDraftImages(…, 1)`: a second photo
  is left out with a message and the Photo button is disabled; the button is disabled while the draft holds more than one
  photo), Save or Enter in the name field. The name is checked like an event's title (`parseTrackingTitle`: no quote marks,
  at most 120 characters, the error shows under the field) and the entry written is `trackingEntryText(name, note)`,
  `+"Name" note`, so it is an ordinary entry; the form then closes and the box keeps the focus. In journal text, results,
  tag and event pages the first tracking marker of an entry is a chip (`markerSegments` in `lib/markers.ts`, which also
  cuts event markers; `EntryText`): "📌 Name", "★ Name" starred, "✓ Name · 10 Nov 2026" done, in the `--track` color
  (muted when done); a click opens the item's page on the Tracking tab (`OpenTrackingContext` in `eventNav.ts`, provided
  by `App.tsx`, which keeps the open item's id like it keeps the open event's). A second marker in one entry stays plain text.
- **Settings:** storage, **photos on this device**, theme, export, a short "Quick entry from your phone or taskbar" tip, shortcuts. The photos card (`PhotoStorageCard`) lists
  full-size photos (count and size, with how many storage doesn't have yet), thumbnails, what the browser reports for
  the whole app (`navigator.storage.estimate()`, an estimate; left out where unsupported), and the cache limit. The
  limit says in words when it does nothing: no storage connected, "Files inside this browser" (not a separate copy),
  or access to storage paused. Lowering it frees space at once (`applyOriginalsLimit`), still only for photos storage
  has confirmed. Export is a zip of the Markdown files; with **Include photos** it
  also holds the originals in the storage-folder layout, streamed (photos stored uncompressed), size shown first,
  one year at a time when over the 4 GB a plain zip can hold.
- **Shortcuts:** `n` new entry, `/` or Ctrl+K search, ←/→ previous/next day with entries, `t` jump to the latest entry, Esc clears search.

## Platform plan and data safety

- **Now:** an installable PWA (docs/HISTORY.md step 2). Data lives in the browser and, optionally, a storage module.
  - `pwa-manifest.ts` is the web app manifest: standalone display, relative `start_url`/`scope` (so a sub-path host such
    as GitHub Pages works), 192/512 icons plus a maskable one, a "New entry" shortcut (`./?new=1`) and a **share
    target**. `scripts/make-icons.mjs` generates the icons and favicon (`npm run icons`); replace the files in `public/`
    to use other artwork.
  - **Quick capture** (`src/lib/launch.ts`, [android-capture-plan.md](android-capture-plan.md) stage 1): `?new=1` opens the
    journal with the entry box focused (long-press the installed icon, or drag the "New entry" shortcut to the Android home
    screen; on Windows the taskbar icon's jump list). The share target is a plain **GET** to the same address
    (`./?new=1&title=...&text=...&url=...`), so "Share > Interstitial" from another app puts the title, text and link
    on separate lines in the entry box, caret at the end, for the person to finish and save: nothing is saved by sharing.
    A piece another piece already contains is dropped (Android repeats the link in `text` and `url`), shared text is cut
    at 2000 characters, and the launch words are taken out of the address once read (so reloading does not bring the text
    back) and the text is used only the first time the box appears. No service-worker code is involved (the cached app
    shell answers the address, query string and all: the worker's `NavigationRoute` has no restrictions); sharing
    **photos** would need a POST target and a custom service worker and is not done. A shared `https://site/@name` becomes
    a person tag like any `@name` in text.
  - **Startup** was measured (2026-11-14) rather than changed: the entry box is the first thing rendered (entries load
    after, in the background) and the work after load is small (20,000 entries: raw load about 60 ms off the main thread,
    search index about 80 ms in dev, tag stats and events a few ms; a few thousand entries is about a tenth of that), so
    nothing was deferred. A phone is several times slower than the dev machine; revisit with real numbers if it feels slow.
  - `vite-plugin-pwa` (`generateSW`, `registerType: 'prompt'`) precaches the whole build, **including the image worker
    chunk**, so the app opens and photos can be attached offline. `components/UpdatePrompt.tsx` registers the worker and
    shows "A new version is ready. Reload": a new version is never applied on its own, so a half-written entry is never
    lost. It also checks for updates hourly (an installed window can stay open for days).
  - The service worker only exists in production builds (`npm run build`, `npm run preview`), not in `npm run dev`.
  - **Hosted (docs/HISTORY.md step 4, live 2026-11-12):** on GitHub Pages over HTTPS (required for installing on Android). The hosted site is public and contains only the app's code: journal data never leaves the user's browser
    or their own folder. Browser data belongs to the exact address, so the final address is chosen before anyone
    installs. The build is path-independent (relative manifest paths, query-parameter routing), so a sub-path such as
    `/<repo>/` only needs Vite's `base`. `vite.config.ts` reads it from the `BASE_PATH` environment variable
    (`base-path.ts`: unset = `/`; a malformed value fails the build). The address is
    `https://jesseracine.github.io/interstitial-diary/` (`BASE_PATH=/interstitial-diary/`); the service worker's scope
    then is that path, and the installed app's data belongs to that origin. `.github/workflows/deploy.yml` builds and
    publishes on every push to `main` (tests first: a failing test stops the deploy).
- **Later:** Tauri wraps the same build into a Windows `.exe` and Android `.apk`, built in GitHub Actions so nothing
  extra is installed locally. Native-only features (tray, global hotkey, Android folders) go in as small
  platform-specific pieces or storage modules.
- **Browser data can be wiped** by: clearing site data, uninstalling with "clear data" ticked, Android "Clear storage"
  for Chrome, eviction under low disk (unless persistent storage was granted; the app requests it at startup), or the
  app's address changing. This is why file storage matters. On Android the Dropbox module (working there since
  2026-11-12) keeps a copy outside the browser; without it, or native, the only copy is inside the browser. That includes photos, which take far more space (a phone photo is about 4 MB).
- **The app says so** (`lib/dataSafety.ts`): with no storage chosen, or only "Files inside this browser" (same browser
  data, so not a backup), the Settings storage card shows a warning: "Entries are only in this browser", or "Entries and
  photos are only in this browser" with the photo count when the device holds any, suggesting a storage or Export. The
  header badge adds "Photos only in this browser" when storage is off and there are photos. A storage outside the
  browser's data (the folder module) gives no warning.
- **Header badge:** with no storage chosen, "⚠ Only in this browser" appears as soon as there is an entry or photo
  (`showHeaderWarning`). It waits for `StorageState.restored` (the saved storage has been read at startup), otherwise
  folder users would see it flash while the folder is still being opened.
- **Persistent storage:** the app asks the browser to keep its data (`navigator.storage.persist()`) at startup; Settings >
  Data safety shows the answer (`persisted()`): protected, not protected (with "Ask the browser again"), or unknown.
  Browsers decide by themselves (installed apps and regularly used sites usually get it).
- **Backup reminder** (`BackupReminder`; rule in `backupReminderDue`): with every storage, Dropbox and a folder
  included (since 2026-12-23: they copy a mistake or a deletion along, so only an export is a backup), when there are
  entries, it is switched on, and it isn't snoozed. It waits until the saved storage has been read at startup. No backup yet:
  from 3 days after the oldest entry; after a backup: 14 days after it. A finished export (text or with photos) stores
  `lastBackupAt` in `meta`; "Later" snoozes 7 days (`backupSnoozedUntil`); "Stop reminding me" sets
  `backupReminders: false` (switch in Settings). The words depend on the storage (`backupStorageWord`,
  `backupReminderText`): "only in this browser" with no storage or "Files inside this browser"; with Dropbox or a folder
  "Export makes a copy that is separate from Dropbox / your folder". It is local only (`meta` is not synced), so each
  device reminds by its own last export.
- **Photo files are never deleted automatically**: not when an entry is deleted, and not when a photo is removed from
  an entry. Local originals are a bounded cache (1 GB unless changed in Settings: 256 MB to 10 GB or no limit, saved
  as `originalsLimit` in `meta`, read by `trimOriginals` each time; an invalid saved value means the 1 GB default, so
  a bad value can never make it drop photos): beyond it, the least recently
  viewed are dropped from the browser, but only ones the active storage has confirmed (`blobs.onRemote`), only while
  that storage is a separate copy (not "Files inside this browser": `StorageBackend.insideBrowser`), and never the
  photo on screen. Right before each drop the storage is asked whether it still has the file, with the same size
  (`isStored` in `storage/originals.ts`; for a photo no entry here has any more, at the paths this device confirmed earlier, because
  another device can still bring it back from an older version); if not, the photo stays, loses its mark and is sent again; with no answer,
  nothing is dropped. A sync looks at 50 photos at most. Choosing another storage resets every `onRemote`, so nothing is dropped until the new one has the
  files. A dropped original is downloaded again when opened. Thumbnails are never dropped. Export with photos only
  includes originals that are on the device at the time (it says how many are left out).
- **Removing photos of deleted entries** (Settings, "Photos of deleted entries"; `storage/cleanup.ts`) is, with
  "Delete permanently", the only way photo files are deleted, and only when the user asks and confirms (the dialog gives the count and size and says it
  can't be undone). Rules: a photo is a candidate only if a **deleted entry this device still knows** used it and **no
  live entry uses it** in any year (so an image another device uploaded whose entry hasn't arrived here is never named,
  let alone touched); only that exact photo is removed (`<year>/images/<hash>.<ext>` for their years and every other year the
  viewer would try, `otherYears`, and `.thumbs/<hash>.webp`), after the name is checked against the parser's patterns (and `fs-store` refuses any other
  path). It syncs first and stops if that sync can't complete, so entries from other devices are included; then it runs
  while no sync can (`exclusive` in `manager.ts`), recomputes from the entries as they are then, and only removes
  photos the user was shown that are still unused. The copy on this device goes in one database transaction that
  re-checks the live entries (`removeLocalImagesUnlessUsed`), so a photo saved to an entry meanwhile survives. If a
  file in storage can't be removed, this device's copy is kept and the problem is shown. Removed paths are taken out of
  the per-storage `images:<id>` list, so the same photo attached again later is written to storage again. Text, tombstones
  and the deleted entries themselves are never changed. A storage without `removeBlob` is left alone (only this device
  is cleaned). Other devices keep what they already downloaded.

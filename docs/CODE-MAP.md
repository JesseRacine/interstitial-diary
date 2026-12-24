# Code map

_Moved out of `CLAUDE.md` on 2026-11-30 so that file stays short. Open it when you need to find where something lives.
Keep it in step with the code when files are added or renamed (one line per file is enough)._

```
pwa-manifest.ts       web app manifest (tested by src/pwa.test.ts); vite.config.ts wires vite-plugin-pwa (precache, prompt update)
base-path.ts          normalizeBase: the BASE_PATH env variable -> Vite `base` (tested by src/basePath.test.ts); unset = "/"
.github/workflows/deploy.yml  GitHub Pages deploy on push to main: npm ci, test, build with BASE_PATH=/interstitial-diary/, deploy
                      (keep BASE_PATH there in step with the repo name; tests must stay before the deploy step)
scripts/make-icons.mjs  generates public/icons/*.png, apple-touch-icon.png, favicon.svg
src/
  main.tsx, App.tsx   entry point; views (tabs Journal, Calendar, Photos, Tags, Tracking; Settings is the gear; Events is Calendar's fourth switch), routing, keyboard shortcuts,
                      the photo viewer's history entry
  lib/                pure logic and the database
    entry.ts            Entry/ImageRef types, tag parsing (extractTags, replaceTag, tagSegments, tagBeingTyped), date
                        helpers (all local time), withDerived; homeDay (the day whose FILE holds an entry: use it for
                        every file path, `day` is for the screens; DESIGN.md "Time zones")
    tagKinds.ts         the kinds of tag (`#`, `@` person, `~` place, `$` restaurant; one row each; a symbol put into a
                        regex must be escaped, `$` especially: see `escapeRe` in entry.ts and notes.ts) + stored-key helpers (tagKindOf,
                        tagToken, displayName, tagLabel, parseTagName)
    events.ts           events (`!"Title"` in entry text, NOT a tag kind): eventSpans/eventSegments/blankEvents, eventKey,
                        computeEvents (same title within 7 days = one event; a marker may carry its own date
                        `!"Title" (2026-05-12)`: same title + date = one event, its day is that date), eventOfMarker,
                        parseEventTitle, renameEventInText (keeps the date), eventAfterRename; eventBeingTyped +
                        lastEventTitle + suggestLastEvent (the entry box offers only the LAST event's title after `!"`,
                        the user's choice 2026-11-18; do not widen it to every title); imports only a type from
                        entry.ts (entry.ts imports it back)
    tracking.ts         tracking (`+"Name"` tracking, `+*"Name"` starred, `+x"Name" (2026-11-20)` done; in entry text, NOT a
                        tag kind): trackingSpans/trackingSegments/blankTracking, setTrackingState (rewrites only the marker),
                        trackingMarker, parseTrackingTitle, trackingNote, computeTracking (one item per entry, by its first
                        marker), splitTracking (active starred-first + done; Newest/Oldest/A-Z); imports only types from
                        entry.ts. Plan: tracking-plan.md
    markers.ts          markerSegments: an entry's text cut into plain pieces, event chips and the (first) tracking chip
                        (EntryText draws them); tracking.ts also has trackingEntryText (what the Track form writes)
    eventRows.ts        Events page logic: eventDateLabel, filterEvents, sortEvents, groupEvents, eventYears, mergeTargets
                        (+ eventGap) for "Merge into…"
    db.ts               Dexie schema (v3: entries, meta, thumbs, blobs; v3 recalculates tags) + add/update/delete/renameTag/renameEvent/setEntryImages;
                        addEntry(text, images, at?) saves at an earlier time for catch-up entries;
                        saveEdit / saveNote: save an edit box, or return the newer version that stopped it;
                        cached originals (touchOriginal, saveFetchedOriginal, evictOriginals*, getOriginalsLimit),
                        photoUsage, localImageSizes, removeLocalImagesUnlessUsed;
                        photos taken out of an entry, for erasing it later: rememberTakenOut, withEveryPhoto (`had:*` in meta)
    draft.ts            the unsaved new entry: kept in memory and localStorage (readDraft, writeDraft, clearDraft, draftPhotoHashes; draftKept when it can't be written down)
    failure.ts          the words when a save or a delete fails on this device (failureText, isDeviceFull)
    versions.ts         replaced versions of entries, kept 30 days (KEEP_DAYS, withOldPhotos; saved, brought back and expired in db.ts, onlyCopies there)
    newNotes.ts         a new note not saved yet (+ Add note), kept with the unfinished edits (keepNewNote, renameInNewNotes)
    openEdits.ts        unfinished edits of existing entries and notes, kept the same way (keepEdit, readEdit, dropEdit, waitingEdits), and unsent
                        writing of entries erased elsewhere (keepErased, isErased)
    catchUp.ts          catch-up entries (catch-up-plan.md): noonOf, nextCatchUpTime (default time for a past day), dayGaps
    markdown.ts         day file <-> entries (the on-disk format, see DESIGN.md); sameDayFile: need it be rewritten
    merge.ts            union-by-id merge + tombstones; parseTombstones (a bad `.meta/tombstones.json` counts as empty)
    launch.ts           how the app was opened: parseLaunch (`?new=1`, shared title/text/url -> prefilled entry box),
                        cleanLaunchUrl (words removed once read); pwa-manifest.ts has the shortcut and the share target
    startView.ts        which page the app opens on (`?view=`): View, CalMode, viewFromAddress (`?view=events` = Calendar > Events)
    clock.ts            times on screen follow the device's 12/24-hour setting: uses12HourClock, clockLabel ("5:31 PM" or
                        "17:31"), hourRange (week review), searchHour (quick chips). Dates are US-style in entry.ts
                        (longDayLabel, shortDayLabel); `timeLabel` (24 h) and `fileDayHeading` are for the saved files only
    weekReview.ts       the weekly review: weekStart (Sunday), buildWeekReview (per-day counts, time-of-day bands, top
                        tags/people/places, events of the week, vs the week before), compareLabel
    retime.ts           editing an entry's time/date: retimedCreatedAt, isAllowedTime, retimeEntry (sets the local-only
                        `prevDay` that sync uses to rewrite the old day's file), datetime-local helpers
    (search/syntax.ts   SEARCH_SYNTAX: the search help table, shared by SearchBar and the Manual)
    purge.ts            delete permanently: scrubEntry, restorable (the Deleted entries list), erasedMessage, elsewhereNote, purgedIds/parsePurged/purgedJson
                        (`.meta/purged.json`); merge.ts takes the purged ids; manager.ts `purgeDeleted` orders the steps
    hooks.ts            useLive: a Dexie liveQuery as React state; useAutoGrow (a text box as tall as its wrapped text,
                        capped by CSS `max-height`; the entry box uses it)
    dom.ts              isTyping (keyboard shortcuts ignore typing); enterAction (Enter saves or adds a line; touch screens
                        add a line) + hasCoarsePointer; hooks.ts also has useCoarsePointer; typing mode (phone: header,
                        search and date row hide while the entry box or an edit box has the cursor, `.app.typing` in
                        index.css, a thin "Done typing" bar in App.tsx): isEntryField, isInEntryBox, typingAfterFocus
                        here and useTypingMode in hooks.ts
    oneAtATime.ts       a guard that runs one async task at a time (the entry box's Save: a double Save adds one entry)
    journalRows.ts      entries -> flat chat rows (day headers + entries) for the virtualised journal
    photoRows.ts        entries -> day headers + rows of square tiles (and columnsFor(width)) for the Photos view
    photoFilter.ts      the Photos tab's filter box: runs the search syntax over entries with photos (filterPhotoEntries),
                        top tags / years for the chips, the in:YYYY year choice (yearOfQuery / setYearOfQuery)
    dataSafety.ts       "only in this browser" warning (when it applies, photo-aware wording), header-badge rule, persistent-
                        storage wording, backup-reminder rule/text and its `meta` keys (lastBackupAt, backupReminders, backupSnoozedUntil)
    images.ts           pure image helpers: SHA-256 name, type sniffing, paths, thumbnail size, formatBytes
    images.worker.ts    decode + EXIF rotation + WebP thumbnail, off the main thread
    imageClient.ts      main-thread wrapper for the worker (makeThumbnail)
    attach.ts           attachImage: save original (byte for byte) + thumbnail to Dexie, return an ImageRef
    imageLayout.ts      how an entry's photos are laid out in a bubble (sized before decode)
    urlCache.ts         ref-counted object-URL cache for thumbnails; keySet.ts: observable set (missing photos)
    zoom.ts             lightbox zoom/pan maths
    exportZip.ts        export: planExport / writeExportZip (streamed, photos stored, <4 GB, per year)
  search/
    query.ts            search syntax parser (incl. has:image, has:event, event:"Title" via eventKey; `#tag`, `@person`,
                        `~place` tokens become stored keys via tagKeyOfToken)
    engine.ts           MiniSearch full-text + filters (event filters read the markers with eventSpans), tag stats
                        (count, first, last), day counts
  storage/              modular storage; knows nothing about the UI
    types.ts            FileStore (text + optional blob methods incl. removeBlob) / StorageBackend / LocalStore
    sync.ts             backend-agnostic sync engine (text: day files + tombstones)
    attachments.ts      image passes: pushImages (originals + thumbnails to storage), pullImages (thumbnails back),
                        imagesWaiting (the badge's "N photos waiting")
    originals.ts        originals on demand (fetchOriginal, hash-checked; otherYears: where else to look), cache eviction choice (chooseEvictions),
                        cache-limit setting (choices, normalizeLimit) and limitMode
    cleanup.ts          "remove photos of deleted entries": unusedImages / planCleanup / removeUnusedImages
                        (the ONLY deletion of image files; user-confirmed; see DESIGN.md); inEveryYear: also looks in other years;
                        noteErased / erasePhotos: photos of entries erased for good, here or on another device
    syncAll.ts          one sync run: syncOnce -> pushImages -> erasePhotos -> pullImages (image passes in their own try/catch)
    turns.ts            the windows of one device take turns at syncing (Web Locks; testLocks.ts gives each test device its own)
    manager.ts          runtime singleton: active backend, auto-sync, status for the UI, `exclusive` jobs,
                        loadOriginal (lightbox), trimOriginals, applyOriginalsLimit, missingImages,
                        planImageCleanup / removeImagesOfDeletedEntries; compareAccount / askOtherAccount / askStartedOver (a sign-in
                        with another account asks first)
    statusText.ts       the status pill's words: why a sync failed (problemKind), what waits, and the warning in the
                        phone's typing bar (typingTrouble)
    memory.ts           in-memory FileStore/LocalStore for tests (and a template for new modules)
    simulate.ts         test-only: several devices at random on the real manager and database (simulation.test.ts runs 40 seeds;
                        scripts/simulate.mjs = `npm run simulate`, thousands of seeds in parallel)
    fs-access.d.ts      File System Access API typings
    backends/           one file per storage module (folder.ts, browser.ts, dropbox.ts; fs-store.ts = shared directory
                        store; oauth.ts = sign-in for cloud modules (PKCE code flow); dropbox-store.ts = Dropbox
                        FileStore; fake-dropbox.ts = test-only fake Dropbox API; timeout.ts = fetchWithTimeout) +
                        index.ts registry. The pCloud module was removed 2026-11-18 (last in ff75bef; pcloud-plan.md)
    resume.ts           finishes a cloud sign-in when the page loads again (oauthPending.ts keeps it in IndexedDB)
    startOver.ts        "Start over": note, empty the storage, put the list of erased ids back, marker file; the rules other devices follow (DESIGN.md)
  components/           React UI
    Capture, JournalView, EntryItem, Results, SearchBar, CalendarView (Month | Year | Week | Events; WeekReview.tsx is the weekly
    review, its logic is lib/weekReview.ts), TagsView (+ TagPage: one person/place), SettingsView (+ DeletedEntriesCard:
    restore or delete permanently),
    TrackingView (Tracking tab: Active|Done|All cards with Star/Done/Track again/Delete; the item page reuses EntryItem),
    EventsView (list + event page + rename; shown inside CalendarView), eventNav.ts (OpenEventContext: event chips open their event),
    text.tsx (tag and event display + tag autocomplete, and the last-event suggestion when given `lastEvent`)
    Capture.tsx also holds the catch-up switch ("Writing for <day>", time field, gap buttons); App.tsx keeps the
    `writeFor` request that "Write for this day" (journal day heading, empty calendar day) sends it
    DraftImages.tsx + useDraftImages.ts   photos on a draft (new or edited entry): paste/drop/pick; useImageInput;
                        useEntryDraftImages (the new entry's photos, held by App)
    EntryImages.tsx     photos in a bubble
    OldVersions.tsx     Settings > Replaced versions, and "Older version" under an entry (oldVersionsContext.ts: which entries have one)
    UnfinishedEdits.tsx  the notice above the search: edits left unfinished, or whose entry was deleted or erased (lib/openEdits.ts)
    NewerVersion.tsx    in an edit box: the newer version that stopped a save, and the choice (EntryItem, NotesSection)
    Thumb.tsx + useThumbUrl.ts   thumbnails via the shared URL cache; "Not synced yet" / "Photo hasn't arrived" from manager's missingImages / lateImages (lib/latePhotos.ts)
    Lightbox.tsx        full-size viewer; opened/closed via history in App.tsx
    PhotosView.tsx      Photos tab: filter box + chips + year, then a virtualised grid of the photos, newest day first;
                        tile -> lightbox
    StorageCard.tsx     storage choice + status badge + "only in this browser" warning + TypingTrouble (typing bar)
    useBrowserOnlyMode.ts  hook: is the data only in this browser (null until the saved storage is read: `restored`)
    DataSafetyCard.tsx  Settings: persistent-storage state, last backup, backup-reminder switch
    BehindNotice.tsx    "This device hasn't synced since ..." above the search bar (rule and text: lib/behind.ts)
    ClockNotice.tsx     "This device's clock is about ... ahead" above the search bar (rule and text: lib/clockCheck.ts)
    BackupReminder.tsx  the notice above the search bar (Back up now / Later / Stop reminding me)
    PhotoStorageCard.tsx  Settings: photo space used, original-cache limit, "Photos of deleted entries" cleanup
    ExportCard.tsx      export: text zip, or "Include photos"
    UpdatePrompt.tsx    registers the service worker; "new version ready: Reload" / "ready offline" banner
  index.css             all styles; colors are CSS variables. Editing an old entry: `.app:has(.edit) .capture` hides the
                        new-entry box (build 10); `.edit textarea` is big (min-height 14rem or 40dvh), `.bubble:has(.edit)`
                        is full width, and EntryItem.tsx grows the box with useAutoGrow (build 11)
```

# History: what was built, and how each step was checked

_Reference only: **do not read this at the start of a session.** Read [../PROGRESS.md](../PROGRESS.md) first. Open this
file when you need the commit for a feature, the reasoning behind a finished step, or how hosting was set up._

## Done (commit table)

| Commit | What |
|---|---|
| 3aad18f | Vite + React + TypeScript scaffold in WSL; Dexie, MiniSearch, ulid, Vitest |
| 92f76f8 | Local journal: capture, day timeline, search (full syntax), results histogram, saved/recent searches, calendar heatmap, tags page with rename, settings, export to Markdown zip; Markdown format and merge logic with tests |
| 1e0d668 | Modular storage: sync engine, "Folder on this computer" and "Files inside this browser" modules, auto-sync, status badge |
| 9747fca | Fix: edits made to existing entries directly in the files were overwritten; now they win |
| 05c214a | Chat-style journal: one scrolling chat with the capture bar pinned at the bottom; left-aligned bubbles; two layouts (`Days` = a box per day, `Stream` = one continuous chat), remembered in localStorage; virtualised with `react-virtuoso` so two years (7,300 entries) scroll smoothly (~24 rows in the DOM); jump from calendar/search/date picker; `lib/journalRows.ts` + tests |
| 5d66390 | Images 1.1: `ImageRef` data model, `withDerived` keeps images, Dexie v2 (`thumbs`, `blobs`) |
| 725ab6e | Images 1.2: image lines in day files (backward compatible; hand-written ids unchanged) |
| 82ecaa0 | Images 1.3: sync treats image lines changed by hand as edits |
| d934111 | Images 1.4: hashing, type sniffing, thumbnail worker (EXIF rotation), `attachImage` |
| 8bbe2d7 | Images 1.5: blob methods on `FileStore`; `pushImages` writes originals + thumbnails before day files |
| c7f17cf | Images 1.6: attach photos in the capture box (paste, drop, pick) |
| f1dcd22 | Images 1.7: photos in bubbles, sized before decode; add/remove while editing |
| 0cb6125 | Images 1.8: lightbox (zoom, pan, keys, back button, save, remove) |
| 924391e | Images 1.9: export with photos (streamed zip, per year over 4 GB); then 1.10: docs, phase 1 done |
| 937a468 | Images 2.1: `pullImages` after the text sync: thumbnails to other devices, rebuild missing ones |
| 6e8117c | Images 2.2: originals downloaded when opened; bounded original cache (only safe copies dropped) |
| 811c738 | Images 2.3: "Not synced yet" placeholder for photos the last sync found nowhere |
| 9dadbe1 | Images 2.4: badge shows "N photos waiting" (live); fix: re-attached photo now marked as stored |
| 5a2c729 | Images 2.5: docs (DESIGN.md image sync + storage modules), two-device "done when" test; phase 2 done |
| aba1edd | Images 3.1: `has:image` / `-has:image` search filter, "With photos" chip, help row, DESIGN.md |
| 97b5ff1 | Images 3.2: Photos view (virtualised thumbnail grid by day, tile opens the lightbox, day heading opens the journal) |
| 5e3ccbe | Images 3.3: "Photos on this device" card in Settings (space used, browser estimate, adjustable original-cache limit) |
| 4e9a162 | Images 3.4: "Remove photos of deleted entries" (confirmed, sync-first cleanup; `storage/cleanup.ts`, `removeBlob` on stores) |
| 85df32f | Images 3.5: "only in this browser" warning with photo wording (Settings box, header badge); phase 3 done |
| f4ef4d9 | Documentation pass: CLAUDE.md rewritten (full code map, rules, testing, gotchas, workflow), PROGRESS/DESIGN/images-plan tidied. Backed up to the Windows project folder (`archive/` + zip, snapshot of this commit) |
| afa7135 | PWA 2: installable PWA: manifest + generated icons + "New entry" shortcut, `vite-plugin-pwa` precaching the whole build (image worker included), update banner, theme-color/apple-touch-icon; 6 new tests |
| daa2fb8 | Data safety 3: Settings "Data safety" card (persistent-storage state, last backup, reminder switch), header badge for entries-only users, backup reminder, `restored` startup flag; 18 new tests |
| f3c682f | Docs: handoff for step 4 (GitHub Pages): open decisions, user tasks, pre-publish cleanup, checklist |
| d1594c0 | Step 4.1: pre-publish cleanup: personal paths/email removed from the docs; whole history rewritten to the GitHub noreply identity (and old doc versions scrubbed); branch renamed `master` to `main` |
| 8ec4067 | Step 4.1b: deleted the superseded `junior-plan.md` |
| 88d19ea | Docs: record the new archive (step 4.1 finished): `archive-2026-11-10/` + zip in the Windows session folder |
| ec9e90a | Step 4.2: base path: Vite `base` from the `BASE_PATH` variable (`base-path.ts`, `normalizeBase`, 5 new tests); checked on a build under `/interstitial-diary/`; `dist-sub` git-ignored |
| b8df143 | Step 4.3: GitHub Pages deploy workflow `.github/workflows/deploy.yml` (tests, build with `BASE_PATH`, deploy); 5 new tests |
| 6e90356 | Step 4.4/4.5: repo published, site live at https://jesseracine.github.io/interstitial-diary/ (first deploy green; hosted site checked read-only in the Browser pane); docs |
| 512ac61 | Docs: hosted install confirmed by the user; second deploy green |
| 3685037 | Docs: pCloud step 5 started; OAuth facts from pCloud's docs and what the user must register |
| 61235a6 | Docs: Dropbox storage module chosen (step 5a): OAuth PKCE facts and what the user registers |
| 006db68 | People and places 1/6 (local, 2026-11-12): `#tag`, `@person`, `~place` read from text; `lib/tagKinds.ts` (one row per kind); stored keys `work` / `@sarah` / `~home`; Dexie v3 recalculates tags without marking entries changed; fixed rename of a tag containing `-` (invalid regex escape) |
| 8afa9dc | People and places 2/6: shown as "👤 Sarah Jones" / "📍 Blue Door" in their own colors; `@`/`~`/`#` autocomplete offers only its own kind (`tagSegments`, `tagBeingTyped`, `tagLabel`) |
| eb800d3 | People and places 3/6: search `@sarah`, `~home`, `-@sarah`, `@a\|@b`, mixed groups; `~5` / `@3pm` stay plain words |
| e78bbc4 | People and places 4/6: Tags view split into Tags / People / Places; per-kind rename and merge (`parseTagName`) |
| 5bad3f0 | People and places 5/6: a page per person/place (`TagPage.tsx`: counts, first/last, month bars that filter, entries); `first` in `TagStat`, `hasPage` on `TagKind` |
| cf88bea | People and places 6/6: final docs. **Pushed 2026-11-12 (deploy #7 green, live bundle checked)** |
| 16947a9 | Events 1/5 (local, 2026-11-13): `lib/events.ts` reads `!"Title"` markers, groups entries with the same title within 7 days into one event; event titles skipped by `extractTags` / `replaceTag` |
| 9322bf5 | Events 2/5: marker shown as a blue "🎉 title" chip (`--event`); entry-box hint mentions `!"event"` |
| a9bfddf | Events 3/5: Events tab (`EventsView.tsx`, `lib/eventRows.ts`): rows by month, title filter, year, sort, event page; chips open their event via `OpenEventContext`; phone nav tightened for six tabs |
| 457cb9b | Events 4/5: Rename event (`renameEvent` in `db.ts`, `eventAfterRename`) |
| 0995008 | Events 5/5: DESIGN.md "Events", limits and ideas, code map. **Pushed 2026-11-13 (deploy #10 green, live bundle checked)** |
| 03c54dc | Plan step 1 (2026-11-13): Enter adds a line on touch screens (`enterAction` in `lib/dom.ts`); hint lines follow the device |
| ad749ae | Plan step 2: edit an entry's time and date (`lib/retime.ts`, "When" field, local-only `Entry.prevDay` so sync rewrites the old day's file). **Steps 1 and 2 pushed 2026-11-13 (deploy green)** |
| e8119ea | Plan step 3 (local): weekly review in the Calendar tab (`lib/weekReview.ts`, `WeekReview.tsx`) |
| 7f71cb0 | Plan step 4a (local): `event:"Title"` and `has:event` search, "With events" chip, "Search this event" button |
| f7b8c24 | Plan step 4b (local): "Merge into…" on the event page (`mergeTargets` in `lib/eventRows.ts`, reuses `renameEvent`) |
| a65efbc | Plan step 4c: an event's own date `!"Title" (2026-05-12)` (`lib/events.ts`: same title + date = one event; `eventOfMarker`). **Steps 3, 4a, 4b, 4c pushed 2026-11-14 (deploy green)** |
| 160afbf | Plan step 5: photo filters in the Photos tab (`lib/photoFilter.ts`, filter box, chips, year choice) |
| 8cebc29 | Plan step 6: quick capture on Android, stage 1: `?new=1` shortcut, text share target (GET), `lib/launch.ts`, Settings tip; startup measured, unchanged. **Steps 5 and 6 pushed 2026-11-14 (deploy green)** |
| 22c990a | Delete permanently (2026-11-13): Settings > Deleted entries (Restore, Delete permanently, Delete all); `lib/purge.ts` scrubs the row, `.meta/purged.json` makes other devices scrub theirs, `purgeDeleted` in `manager.ts` syncs first and removes only the photos these entries used; 18 new tests |
| ee39282 | Manual (2026-11-13): Settings > Manual card (`ManualCard.tsx`); the search help table moved to `search/syntax.ts` (shared with the `?` help, every example parsed by a test). **Both pushed 2026-11-13 (deploy green)** |
| 0d1bb0b | Focus stays in the entry box after Save (2026-11-14): the Save button no longer takes the focus (`onMouseDown` preventDefault in `Capture.tsx`) and `save()` focuses the box; it stops the keyboard closing on phones. **Pushed 2026-11-14 (deploy green); the user: "definitely better"** |
| 207c392 | Tracking step 1 (2026-11-15): header restructure: Settings is a gear icon, Events is Calendar's fourth switch (Month \| Year \| Week \| Events); `lib/startView.ts` reads `?view=` (`?view=events` opens Calendar > Events); `tracking-plan.md` added. **Pushed 2026-11-15 (deploy green); the user approved it** |
| 332f249 | Tracking step 2: the marker and its list, no UI: `lib/tracking.ts` (`+"Name"`, `+*"Name"`, `+x"Name" (date)`), `setTracking` in `db.ts`, tag code skips markers; 44 new tests |
| 90aa2f8 | Tracking step 3: the Tracking tab (`TrackingView.tsx`: Active \| Done \| All, Newest \| Oldest \| A–Z, cards, Star / Done / Track again / Delete, the item page); the phone header became two rows (five tabs); `?view=tracking` |
| 17eadef | Tracking step 4: the Track button in the capture box (name, note, one photo), tracking chips in the journal (`lib/markers.ts`, `EntryText`), `useDraftImages` photo limit, Manual text. **Steps 1 to 4 pushed 2026-11-15 on the user's request (deploy green); confirmed working on the phone** |
| (docs commit after these) | Docs: PROGRESS.md split into a short file plus `docs/` (history, cloud storage, limits and ideas) so a new session reads little; Dropbox set as the next step |
| f2250f2 | Notes plan (2026-11-16): `person-notes-plan.md` |
| 87ca0f9 | Notes step 1 (2026-11-17): the `=@name` marker and its logic (`lib/personNotes.ts`), no UI; 20 tests |
| 33c0684 | Notes: widened to places (`=~name`), renamed `lib/notes.ts`; the plan gains the Note button |
| 11faf6b | Notes step 2: notes kept out of the journal, calendar, photos, events, tracking and page entry lists (`journalEntries`); `TagStat.notes`; "📝 Note" label in search |
| 794e7d8 | Notes step 3: `NotesSection.tsx` on each person's/place's page (Add note, Edit, Delete); note counts in Tags |
| 3c9fff9 | Notes step 4: the 📝 Note button in the capture box (`lib/noteTarget.ts`: "Note about" with suggestions, new person / `~` place); "Saved as a note · Open" |
| (step 5 commit) | Notes step 5: Manual, DESIGN.md, this history; build 6. **Steps 1 to 5 pushed 2026-11-17 on the user's request** |
| c56281e | pCloud plan agreed (2026-11-17): `pcloud-plan.md` (Client ID, app-folder access, the `dev-localhost/` rule, four steps) |
| 4e6bfe9 | Docs: the four pCloud redirect URIs registered by the user |
| 4b92d34 | pCloud step 1: OAuth token flow in `oauth.ts` (reply in the fragment), `pcloud.ts` (module, `isDevHost`, `DEV_FOLDER`) |
| 50a6623 | pCloud step 2: `pcloud-store.ts` + `fake-pcloud.ts`, two-device sync test; pCloud listed in Settings |
| fe95c31 | pCloud step 3: read through `getzip` after `getfilelink` answered 7010 (turned out not to work either) |
| 777289b | pCloud stopped: a web page cannot read files back (measured); module kept, not offered; Settings shows why a sign-in is needed |
| b14e17d | Build 7: pCloud removed from Settings. **Pushed 2026-11-17 on the user's request** (deploy run 44216122403 green); apps rebuilt (run 44216731203) |
| 0d508d7 | The entry box grows with wrapped lines (`useAutoGrow`), capped at about 8 lines / a third of the screen |
| f57356b | Event titles suggested after `!"` (all titles; replaced next) + the 1 px scrollbar fix for the entry box |
| 9cafc02 | Only the last event's title is suggested, while what is typed still fits (the user's choice) |
| f38eefa | Build 8: both changes. **Pushed 2026-11-18 on the user's request** (deploy run 44332869492 green); apps rebuilt (run 44374189547) |
| (builds 9 to 15) | Typing mode, edit box, US conventions, hiding the gap line, the native-shell plan, photo drops: their commits are in PROGRESS.md's build list and the sections below, not in this table |
| 7fdb0a8 | Restaurants 1: the `$name` kind of tag (`TAG_KINDS` row, color, hints, search help, tests) |
| 8e69894 | Restaurants 2: notes on restaurants (`=$name`), the `$` escaped in the note pattern |
| b9c2cdd | Restaurants 3: "Make this a restaurant" on a place's page |
| b31c04d | Restaurants 4 = build 16: week review test, Manual, DESIGN.md. **Pushed 2026-11-23 on the user's request** (deploy run 45288158327 green); apps rebuilt (run 45288633402) |

**All hashes above before `f3c682f` are from before the 2026-11-10 history rewrite** (author change plus a scrub of old
doc text); the same commits now have different hashes. Match them by subject (`git log --oneline`). The pre-rewrite
history is only in the local backup bundle `~/interstitial-diary-pre-rewrite.bundle` (outside the repo, private; it still
holds the old identity, so never push or share it) and in the older Windows-folder archive of f4ef4d9.

## Tracking (2026-11-15): all four build steps pushed and working on the phone

What it is and every decision: [tracking-plan.md](../tracking-plan.md). In short: a list of things to keep an eye on
(a product, a film), written in an entry as `+"Name"`; nothing new is stored, so there is no sync or file-format change and
photos, search, export and delete are the entry's own. States are in the marker: `+` tracking, `+*` starred, `+x` done
(with an optional `(YYYY-MM-DD)`); Star, Done and Track again rewrite only those characters (`setTrackingState`).

- **How it was decided:** the user asked for a "tracking" tag with a name, an entry and one photo, and for Delete; the name
  stayed "Tracking" (Radar was the alternative); no habit tracker (declined); no search additions and no filter box (10 to
  20 items at most); no manual drag order (entries have no position field and one move would rewrite several entries), so a
  **Star** instead; **Done** and **Delete** both kept; a "Stop tracking" action was dropped because Done covers it. The
  header was restructured first (Settings gear, Events into Calendar) to make room.
- **Step 1** header (`207c392`): checked in the browser pane at 375 px and desktop: the chip, Back, the Week review link,
  the gear, `?view=events`, an unknown `?view=` word. Pushed on request; the user approved it.
- **Step 2** logic (`332f249`): 44 new tests (reading the three states, curly quotes, `C++"x"`, bad dates, state changes
  that leave every other character alone, ordering, tags and event markers not read inside titles, the Markdown round trip,
  `setTracking` in the database).
- **Step 3** tab (`90aa2f8`): five tabs plus the gear do not fit one phone row, so the phone header is two rows (name, badge
  and gear above, tabs below; `.top-end` groups the badge and gear so they wrap together). Checked with seeded items:
  star, done, track again, delete from the card and from the item page, empty states, the order, the rewritten text and
  `dirty: 1`.
- **Step 4** Track button and chips (`17eadef`): `lib/markers.ts` cuts text into event and tracking chips for `EntryText`
  (only an entry's first tracking marker is a chip); `fitImageLimit` and `useDraftImages` take a photo limit (1 in the Track
  form); the form is a name field above the note, Enter in the name field saves; name errors as for an event's title.
  Checked in the browser: two photos offered, one kept with a message; quote marks in the name refused; Enter saves; the
  text written (`+"Name" note #tag`); the chip and a chip opening the item. 580 tests.
- **Same day, a question:** `@sarah_jones's car` shows the person "Sarah Jones" and then plain `'s` (the apostrophe ends a
  name; a curly one too); tested in the app and added to the Manual.
- **The user's checks (phone, hosted site):** "i think it works" (a screenshot of the header, the Track button and a chip),
  then "sort and star button works", "photo, done, track again, and delete work", "these all work" (tapping a chip, the
  one-photo limit, Restore). The native apps were rebuilt afterwards on the user's request (2026-11-15, run 43756770687
  green, web `main` at `b084a7c`): `builds\` holds the new APK and Windows folder; only the Windows program's start was
  checked by Claude, the rest is the user's (PROGRESS check 29).
- **Limits and ideas:** docs/LIMITS-AND-IDEAS.md.

## Notes on people and places (2026-11-16/17): built, tried by the user on localhost, pushed as build 6

What it is and every decision: [person-notes-plan.md](../person-notes-plan.md). In short: a fact about a person or place
that does not belong to a day, written as an ordinary entry starting with `=@sam_jones` or `=~blue_door` (the forms write
it; nobody has to type it). Nothing new is stored. Notes stay out of the journal, calendar, week review and photos, and show
at the top of the person's or place's page and in search.

- **How it was decided:** the user first thought of a "quote" feature and dropped it (a `#quote` tag does it), then asked
  for notes about a person that are not time-bound. Decided: a marker plus buttons (like Tracking); shown on the page and in
  search only; people first. Next day the user found `=@sam` too much to remember, so a **Note button** became the main way
  in, and asked for **places** too (not events: what you write about an event is the journal). "Make this a note" on an
  existing entry was left for later.
- **Step 1** logic (`87ca0f9`, widened in `33c0684`): no change to the tag code was needed (`=` is not in its "not before"
  list), so Rename and Merge rewrite notes. The day file trims leading spaces of any entry (a note stays a note). 23 tests.
- **Step 2** (`11faf6b`): one split in `App.tsx` (`entries` vs `journal`). Checked on localhost with typed test data.
- **Step 3** (`794e7d8`): the Notes section; Add note, Edit, Delete checked in the browser, stored texts read back from
  IndexedDB; 375 px measured (the browser pane was hidden, so screenshots were unusable).
- **Step 4** (`3c9fff9`): the Note form; suggestions, pick, save, the message, Open, the prefill, the new-person and
  new-place hints, Esc checked in the browser. **The user tried it on localhost: "This works, I like it".**
- **A scare on 2026-11-17:** localhost in the user's own browser still had an old Dropbox connection, synced with the real
  folder, met the old Start-over marker and cleared only its own copy ("Journal started over"). Nothing in Dropbox was erased;
  test entries typed there while connected could have reached the real journal (the user was told to check 17 Nov). A guard
  (localhost refuses Dropbox) was offered: "not now" (PROGRESS.md "What next" 4).
- **Same day:** the user asked to trim the test suite some time ("700 unit tests" is too many for this app): PROGRESS.md
  "What next".

## pCloud (2026-11-17): built in two steps, stopped at the first real try; build 7

Plan, decisions and the full table of API results: [pcloud-plan.md](../pcloud-plan.md). pCloud approved the user's app
(Client ID `8rKcvw6AboV`, its own app folder, US account, four redirect URIs).

- **Built:** step 1, the sign-in (pCloud's OAuth token flow: the token comes back in the URL fragment and does not
  expire); step 2, the file store against a fake pCloud. Decided first, after the Dropbox scare the same day: on a
  development address (localhost, 127.0.0.1) the module only ever uses the `dev-localhost/` subfolder, decided from the
  address every time, never saved (`tauri.localhost` is not a development address).
- **The real try (step 3):** the user signed in on localhost; saving worked and the files landed in `My pCloud/Applications/
  Interstitial Diary/dev-localhost/` (so "/" is the app folder). Reading failed: `getfilelink` 7010 "Invalid link
  referer". A switch to `getzip` seemed to work, but only because nothing existed to read yet. On `127.0.0.1` (signed in by
  the user inside Claude's browser pane) Claude ran each call from the page and printed only result codes: `getzip`,
  `getziplink`, `gettextfile` answer 1000 "Log in required"; `getfilelink` as a POST gives a link, but the download host
  has no CORS; only thumbnails (`getthumb`) can be read; `diff` is refused for app-folder apps (2096). pCloud's SDK
  maintainers say browser downloads are not supported.
- **Stopped on the user's decision.** The code stays (not registered, not in the build); a later try would use pCloud's
  own login (email and password → an `auth` token), checking first that the read calls accept it. Kept improvements:
  Settings shows the reason after "Sign in to … again", and the pCloud reply's `userid` is read and cleaned from the URL.
- **Build 7** pushed on the user's request: pCloud gone from "coming later". Claude's pane showed the update banner ("A new
  version is ready", Reload → Build 7), the first time it was seen working. The apps were rebuilt the same night and copied
  to `builds\`; the `.exe` opened from a scratch copy.

## Two small changes (2026-11-18): the entry box and the last event; build 8

- **The entry box shrank to one scrolling line** (the user's Android screenshot: half a line cut off at the top of a long
  sentence). Cause: its height was `rows` = the number of typed line breaks, so wrapped lines never counted. Fix
  (`0d508d7`): `useAutoGrow` in `lib/hooks.ts` sets the height from `scrollHeight` on every change and window resize;
  `.capture textarea` caps it at `min(13rem, 33dvh)` (about 8 lines, a third of the screen with the keyboard up) and
  scrolls past that. A follow-up (in `f57356b`) adds 1 px: `scrollHeight` is rounded down (33 for 33.2 px), which showed a
  scrollbar on a one-line box at desktop width. Checked in Claude's pane at 375 px: 5 wrapped lines shown, 208 px at the
  cap, back to the hint text's height when cleared.
- **Event titles had no autocomplete** (by design since the events work: a title is mostly used once). First built
  (`f57356b`) as suggestions of every title used; the user then chose **only the last event** (`9cafc02`): after `!"` or
  `!“` the entry box offers the title of the newest entry that has an event (`lastEventTitle`; its last marker; deleted
  entries skipped; the date, if any, is not filled in), labeled "last event", only while what is typed still fits its
  start (`suggestLastEvent`), so a new event is not pushed toward the old one. Picking it (Enter, Tab or a tap) closes
  the quote with the matching straight or curly quote and adds a space. Detection is `eventBeingTyped` (same start rule
  as a marker); the hook is `useTagAutocomplete(…, lastEvent)` in `components/text.tsx`, and inside a title it does not
  look for tags. Not in the Edit box or the search bar. The Manual's Events section says so.
- **Build 8** pushed on the user's request (`f38eefa`, deploy run 44332869492 green; Claude's pane: Settings > About
  "Build 8"). The user: "I'm happy with the test". Apps rebuilt (run 44374189547; its `web-dist` has the new code; the
  `.exe` opened from a scratch copy); the APK was sent to the user, who installed it: "seems good". 685 tests.

## Typing mode on the phone (2026-11-19, step 1 of 2): built and checked in the pane, not pushed, not tried on the phone

The user: on the phone the vertical space is so cramped that typing or editing an entry is awkward; the entry box should
float above or fill the space above the keyboard. Two ideas were offered; **they chose step 1: typing mode** (step 2, a
full-screen writing sheet, only if this is not enough).
- **What it does:** on a touch screen, with the cursor in the entry box (new entry, the Track name, the Note person) or in
  an entry being edited, and the window narrower than 520 px (or lower than 500 px, a phone on its side), the header, the
  search bar, the backup reminder and the journal's date row are hidden (`.app.typing` in `index.css`). A thin bar
  ("Interstitial" and **Done typing**) takes their place; Done typing blurs the field, which closes the keyboard and brings
  everything back (needed because Android's Back key can hide the keyboard without blurring the box).
- **Code:** `isEntryField`, `isInEntryBox`, `typingAfterFocus` in `lib/dom.ts` (the rules, tested in `dom.test.ts` with
  stand-in elements), `useTypingMode` in `lib/hooks.ts` (focusin/focusout on the document), the class and the bar in
  `App.tsx`. Focus on a *button* of the same box (Photo) keeps the mode on so the header does not flash back while the
  photo picker is open; the search box never starts it (hiding it would end the search); a mouse never starts it.
- **Checked in Claude's pane** (127.0.0.1:5173, 375 px wide, touch emulation, its own empty database, deleted afterwards):
  focusing the box hid header, search and date row; the bar showed; Save kept the mode and the focus; Tab to the Photo
  button kept it; Done typing restored everything; Edit hid them too. 450 tests, tsc and lint as before.
- **Not checked:** the real Android keyboard (the pane has none: how much room is left, whether the list keeps its
  bottom when the layout changes, the native app's keyboard handling in `MainActivity.kt`). Seen in the pane: with an edit
  open, the new-entry box still sits at the bottom; hiding it while editing would give the edit box more room (done below).
- **Hide the new-entry box while editing (2026-11-19, build 10, user: "yes, and maybe on PC too"):** one CSS rule in
  `index.css`: `.app:has(.edit) .capture { display: none; }`, on every screen size. No React state: the box is only hidden,
  so a half-written new entry stays in it and comes back when the edit is saved or canceled. Checked in the pane: Edit
  hid the box (computed `display: none`), Cancel brought it back (`block`). 450 tests, tsc and lint as before. A
  keyboard shortcut that focuses the new-entry box while an edit is open does nothing (the box is hidden).
- **Bigger edit box (2026-11-19, build 11, user: the edit box "is actually kind of small and difficult to deal with, even
  on PC"):** in Days view the edited entry was a chat bubble only about as wide as its text (min 30 rem) with a 2-row
  box. Now (`index.css`): `.bubble:has(.edit)` takes the full width; `.edit textarea` has `min-height: min(14rem, 40dvh)`
  (about 14 lines, less on a short window so it still fits above a phone keyboard), `max-height: 60dvh` (then it
  scrolls), a bit more padding and 1.05 rem text. `EntryItem.tsx` grows it with `useAutoGrow` (the hook the new-entry box
  uses, so wrapped lines count, not only line breaks; its key includes `editing` so it is measured when it opens).
  Checked in the pane: desktop width, box 225 px high and as wide as the day card; at 375 px wide a 320-character text
  grew the box to 266 px with no inner scrollbar. 450 tests, tsc, lint as before (CSS and layout: no new test). Not
  tried on the real phone.
- **US conventions (2026-11-19, build 12, user: "do not want British English conventions"; then "time of day changes
  depending on the system time being 24 or 12 hour"):** the user asked whether the app used British conventions; the
  answer was five things, and they said to change all of them, including the Manual and the search. What changed:
  1. **Spelling.** On screen: the event Merge tooltip and the sign-in message (and the three tests that check it). Code,
     comments, the docs and two identifiers (`normalizeLimit`, `normalizeBase`) were changed by one
     `sed` script over every tracked text file, then the diff was read; `git grep` for the old spellings is the check.
  2. **Dates** month first: `longDayLabel`, `shortDayLabel`, `eventDateLabel` (every date on screen goes through them; the
     only other date formats are the browser's own). The saved Markdown file's `#` title is **unchanged** (`fileDayHeading`):
     it is only cosmetic, but changing it would rewrite every day file and devices on different versions would undo each
     other's headings. The user was told; ask before changing it.
  3. **Times follow the device's 12/24-hour setting** (the user's second request): new `lib/clock.ts`. `uses12HourClock`
     reads `Intl.DateTimeFormat().resolvedOptions().hour12` once per page load; `clockLabel`, `hourRange`, `searchHour`
     word a time for either clock. Used by the entry time, Lightbox, Photos, Deleted entries, the new-entry box, the week
     review's parts of the day (12 AM–6 AM ...) and the search chips and help. `timeLabel` stays 24-hour for the files
     and the datetime-local field. Only as good as what the browser reports: on Windows and Android it follows the
     system setting in Chrome/WebView as far as is known, not verified on the user's devices (the pane is `en-US`, 12 hour).
  4. **Weeks start on Sunday:** `weekStart`, the month grid and the week review (`DOW`), the week test, comments, the
     Manual. Sunday to Saturday; Week of "Nov 15–21, 2026".
  5. **Search accepts 12-hour times** next to 24-hour ones: `parseTime` takes `9am`, `5:30pm`, `12am` (any capitals, hour
     1–12); `12am` ends a range at the end of the day (`time:6pm-12am`, `before:12am`); `time:9-5pm` reads as 9:00–17:00.
     The help rows and the Manual's example are worded for the device's clock and mention the other form; `searchSyntax(twelve)`
     replaces the old `SEARCH_SYNTAX` constant and the syntax test runs both forms.
  The Manual's wording was updated (times and dates note, "birthday March 3", weeks Sunday to Saturday). Also: the
  week review's label column was widened (13 rem) so "Afternoon 12 PM–6 PM" does not wrap. Tests: 450 → 458 (a new
  `clock.test.ts`, 12-hour search rows, bad 12-hour values, the 12/24 syntax rows); the date, week and file-heading tests
  were changed to the new expectations (the file heading test still expects the day-first title). Checked in the pane
  (en-US): "Thu, Nov 19, 2026", "6:55 PM", Sun-first month grid, "Week of Nov 15–21, 2026" with Sun 15 ... Sat 21, the
  time-of-day bands in 12 hour, the help row, and the Evenings chip (`time:6pm-12am`) finding the 6:55 PM entry. **Not
  checked:** a 24-hour device (covered by unit tests only), the native apps, the phone.
- **Option to hide the time between entries (2026-11-20, build 13, user: "not a big fan of the time indicator that tells
  how much time elapsed ... the feature can be left in but I want to be able to turn it off"):** the indicator is the
  dashed "+3 h 30 min" line the journal draws between two entries of a day that are an hour or more apart
  (`GAP_DIVIDER_MINUTES` in `JournalView.tsx`, `formatGap` in `entry.ts`). It stays on by default. **Settings >
  Appearance > "Show the time between entries"** turns it off. The choice is a device-only preference in `localStorage`
  (key `showGaps`, `lib/prefs.ts`, like the theme and the Days/Stream layout; it does not sync, so each device has its own).
  `App.tsx` holds the state and passes `showGaps` to `JournalView` (no divider row is drawn when off) and to
  `SettingsView`. `EntryItem` has an old `.gap` label that nothing uses any more (no caller passes `gapMinutes`); it was
  left alone. The Manual's Journal bullet names the line and the setting. Tests: 458 → 459 (`prefs.test.ts`: on by
  default, only `"0"` turns it off). Checked in the pane: two entries 3.5 hours apart showed "+3 h 30 min"; with the
  box unticked the line was gone, `showGaps` was `"0"` in storage and stayed `"0"` after a reload. Not checked: the
  phone, the native apps.

## Restaurants (2026-11-23): a kind of tag of their own, four steps, pushed as build 16, the user: "it seems to work"

The user (2026-11-23): "We have an indicator or special tag type for places, and now I want to break out restaurants
separate from places." Plan, decisions and the per-step notes: [../restaurants-plan.md](../restaurants-plan.md). Decided
with the user: the symbol is **`$`** (`Lunch at $blue_door`; a name must start with a letter, so `$20` stays text), and
old `~places` are **never converted automatically**, only one at a time by a button.
- **Step 1, the kind (`7fdb0a8`):** one row in `TAG_KINDS` (🍽️, `--restaurant` olive green in light and dark), CSS for the
  chip and page heading, the hint line, the search-help rows. Parsing, search, counts, autocomplete, the Tags tab button
  and page all followed from the list, as `tagKinds.ts` was built to do. 2 new tests (the kind; search and counts apart
  from a place of the same name). Checked in the pane: the chip color, `$20` plain, `$bl` offers Blue Door, "Restaurants 1".
- **Step 2, notes (`8e69894`):** restaurants added to `NOTE_KINDS`; the Note form and `resolveNoteTarget` take `$`; the
  "shared name" error names the kinds ("A place and a restaurant are both called Salt Bar: type ~ or $ in front").
  **Trap found:** `notes.ts` built its pattern from the symbols unescaped, and a bare `$` means "end of text", so
  `=$name` would never have matched. Escaped; mutation-checked (2 tests fail without it). Lesson in `.claude/rules/tags-and-search.md` and `docs/CODE-MAP.md`.
- **Step 3, "Make this a restaurant" (`b9c2cdd`):** a button on a place's page; the app's question box asks first; then the
  existing `renameTag('~x', '$x')`, which already writes the target kind's symbol, leaves event and tracking titles alone,
  skips deleted entries and longer names, bumps `updatedAt` and `dirty`, and moves the place's notes. No new data code, so
  the work was the button and one thorough `db.test.ts` test (mutation-checked: without the sync marks or the deleted
  filter it fails). Merging into an existing restaurant uses the same path as a tag merge. No reverse button.
- **Step 4, wrap-up (`b31c04d`, build 16):** the week review lists the kind with no code change (a test pins it); the
  Manual, DESIGN.md and CLAUDE.md updated. 515 tests in all (507 before this work, 8 added: 2 in step 1, 5 in step 2, 1 in step 3).
- **Pushed** 2026-11-23 on the user's yes; deploy run 45288158327 green; the live bundle (read from the published files,
  not through a service worker) holds the kind and the button. **Apps rebuilt** the same day (run 45288633402 from app
  repo `9e0eb90`; APK and `.exe` copied to `builds\`; the `.exe` started from a scratch copy: window title and its own
  `journal-data`). The user then tried it and said "it seems to work" (a general OK; which of check 39's a to h were tried
  one by one is not known, and Dropbox with a place-to-restaurant move and the Android app are not individually confirmed).

## The Manual brought up to date (2026-11-27): builds 18 and 19, apps rebuilt, the user: "looks good"

- **Why:** the user asked to review the built-in Manual. Reading `ManualCard.tsx` against `PROGRESS.md` found what was missing since build 9
  (typing mode, quick entry, Text size, the native apps, Dropbox status). Added in `c3ed270` (build 18, `0828bd2`): bullets in
  "Writing an entry" and "Your data", and two new sections, "Appearance" and "The Windows and Android apps". Facts were taken from
  `SettingsView.tsx` (Text size, the Quick entry card) and this file's typing-mode story; nothing was invented (an idea about
  restaurants as a merge target was left out because the Tags section already covers rename and merge).
- **The bug report:** "the manual is kind of broken ... stuck in a really weird bottom section", then "squeezed into short strip at
  bottom" (browser on the PC). Not reproducible as a layout fault: in the pane (desktop and 375 px wide, localhost and the live site) the
  card has no fixed height or inner scroll and the only sticky element is the search bar. Cause: the card is last on a long
  Settings page, so Show only grows the page below the button. Fix (build 19, `ba49b36`): `useEffect` + `scrollIntoView({ block: 'start' })`
  when it opens, `scroll-margin-top: 5rem` on `.card.manual`. Checked in the pane (card top at 80 px, under the search bar); the user
  confirmed on the live site. No test added: the behavior is a DOM scroll (jsdom has no layout), guarded with `?.` so tests still run.
- **Apps:** `gh workflow run build.yml` in the app repo (run 46036993738). The Android job failed once on Maven Central
  "429 Too Many Requests" (not our code); `gh run rerun --failed` passed. APK 10,214,079 bytes and `.exe` 6,345,728 into `builds\`; the
  `.exe` started from a scratch copy; the APK installed with `adb install -r` on the Pixel 9a (`adb` exists on the user's PC, in scoop).

## Catch-up (2026-11-30): writing entries for missed days, three steps, build 20 (pushed as `c6846d0`, apps rebuilt)

Plan and decisions: [../catch-up-plan.md](../catch-up-plan.md). Step 1 `addEntry(..., at)` + `lib/catchUp.ts`; step 2 the "Writing for"
switch on the entry box; step 3 "Write for this day": a button on a past day's heading in the journal and a tap on an **empty** past
day in Calendar > Month / Year (a day with entries still opens the journal as before). The request lives in `App.tsx` (`writeFor`,
counter `n`, cleared by `Capture` once taken so a later visit to the journal does not switch again). Manual and DESIGN.md updated.
Checked in the pane: empty day from the calendar (bar, 12:00 PM, box focused), a save, back to the calendar and journal (box on
Today), the heading button (12:01 PM suggested). 529 tests, `tsc` and lint clean. Pushed 2026-11-30 (deploy run 46433000218
green); the user: "seems to work great" on the PC web version. Apps rebuilt the same day (run 46467377075, APK 10,402,495 bytes,
`.exe` 6,540,288; the APK installed on the Pixel 9a with `adb install -r`). Phone, Dropbox and the `.exe` unchecked.

## Dropbox sync findings, F1 to F4 and R1 to R3 (2026-12-23): build 27

From the sync interview ([DROPBOX-SYNC-FINDINGS.md](DROPBOX-SYNC-FINDINGS.md)); each one a failing test first, then the fix.

| Commit | What |
|---|---|
| `58f01c2` | F1: photos are sent again when their files vanished from storage |
| `36b89e9` | F2: the unsaved new entry is kept (leaving the journal, a reload, a restart) |
| `4717c42` | F3: "Delete permanently" removes the photos on the other devices and in storage too |
| `54ab4ed` | F4: an edit after a time zone change keeps the entry in its one day file |
| `efb0187` | R1: Save stops and shows the newer version when the entry was changed somewhere else |
| `06bb0a6` | R1b: unfinished edits are kept, and offered back when the entry was deleted |
| `c0951b6` | R2: the version a sync replaces is kept for 30 days |
| `bd3fb0b` | R2: "This device hasn't synced since …" |
| `c39cf7d` | R3: the pill says why saving failed; a warning in the phone's typing bar |
| `0b45d23` | R3: the backup reminder shows with Dropbox or a folder too, every 14 days |

702 tests, `tsc` and lint clean. Each was tried in the pane on 127.0.0.1:5173 where it shows (details per fix in
PROGRESS.md as of 2026-12-23); none on real Dropbox, with two real devices or in the native apps before the push.

## Dropbox sync findings, R4 to R7 (build 28) and O1 (build 29) (2026-12-23)

| Commit | What |
|---|---|
| `add3bbc` | R4: a warning when this device's clock is wrong (Dropbox); the limit written down |
| `2d53f5c` | R5: asks before using a different Dropbox account |
| `1ee58a5` | R6: signing in again no longer undoes Start over |
| `5a94581` | R7: a damaged day file no longer blanks or doubles entries |
| `b5547d7` | O1: Dropbox refuses an upload that arrives damaged (a checksum with every upload) |

Pushed as `595c252` (build 28, 780 tests) and `b8f6dd7` (build 29, 785 tests), both deploys green. Checked with fakes only,
not on real Dropbox, with two real devices or in the native apps before the push.

## Android Export, fixes 7 and 9 (2026-12-17): build 26

On the Pixel (build 25) "Export with photos" saved as `invalid.zip` and "Export as Markdown" saved nothing: the web view
has no download handling, and its save dialog loses the name. The user chose a save function in the Android app: app
repo `be3a5c5` (`window.InterstitialSaver` in `MainActivity.kt`: Android's Save dialog with the name filled in, the zip
streamed as base64 chunks) and web `19bfd0c` (`src/lib/saveFile.ts`, 12 tests; both Export buttons and Start over's
backup; the backup date only when a file was saved, review fix 7). App repo `3d258c8`: a read-only `journal-data` falls
back to AppData (fix 9). 561 tests, `tsc` and lint clean; desktop checked in the pane (download name, backup date).
Decisions: docs/DECISIONS.md 2026-12-17. Pushed as build 26 (`41beb1e`, deploy run 50207328648 green); apps rebuilt
(run 50207510918 green: the Kotlin and Rust compile; APK 10,308,287 bytes and `.exe` 6,321,152 copied to `builds\`, the
`.exe` opened from a scratch copy with no probe file left). Open: the Pixel and the user's real Windows copy.

## Code review fixes (2026-12-17): seven fixes, build 25

A review of both repos found 10 things; the seven in this repo that needed no input from the user were fixed one per turn,
each with a failing test first: `f5e6046` time zones (an entry stays in the day file it was written to), `f8dddb6` a storage
switch waits for a running sync, `7bcb034` a day file with no readable entry is not removed, `6203475` tag rename catches
`#wip-` and `#before/#after`, `1c16119` a double Save adds one entry (also checked in the pane: two entries without the
guard, one with it), `48235e8` a `tombstones.json` that is not an object no longer stops sync, `14d4072` `last:1m` / `last:1y`
at a month's end. 549 tests, `tsc` and lint clean. Pushed as build 25 (`0ffc376`) on the user's request, deploy run
50201028915 green. Apps rebuilt the same day (run 50201206094 green, web bundle identical to the local build 25; APK
10,287,807 bytes and `.exe` 6,319,104 copied to `builds\`, the `.exe` opened from a scratch copy). Open: the user's OK on the
time zone design, installing the apps, and fixes 7, 9 and 10 (see PROGRESS.md).

## Test-suite trim (2026-11-18): 685 → 448 tests, no app change, not pushed

The user (2026-11-17): "I don't think we need like 700 unit tests in a small app like this". Reviewed first: 685
tests in 0.9 s, so the gain is less to rewrite when a detail changes on purpose, not speed. **Kept untouched:** every
test that guards entries and photos (sync, manager, attachments, cleanup, markdown + merge, db, purge, start over,
Dropbox, oauth, timeout, originals, attach, export, retime), about 290. Six steps, one per turn, each with tests, type
check and lint, one commit each:

1. `3f8c64d`: the pCloud module, its fake and tests, and the pCloud-only OAuth token flow removed (685 → 663).
2. `515099c`: `build.test.ts` and `deployWorkflow.test.ts` dropped: they matched file text, and one read PROGRESS.md, so
   a docs edit could fail a deploy (→ 655).
3. `26ba080`: `dataSafety` checks facts (counts, "not a backup", days ago), not whole sentences; reminder timing kept
   (→ 644).
4. `322c838`: screen helpers (photo grid, journal rows, events list, week review, zoom, tag names, Enter key, launch,
   `?view=`) folded to 1 to 3 tests each; a 7,300-entry "scales" test dropped (→ 580).
5. `8e1ccae`: search folded into "query → expected" tables, every old query kept as a row; a 300-entry "scales" test
   dropped (→ 520).
6. Events, tracking and notes (112 → 40): marker edge cases as table rows; every text-changing test kept (rename,
   state change, segments joining back, blanking, tags inside titles, day-file round trips) (→ 448).

In steps 5 and 6 a deliberately wrong table row (on a throwaway copy) was confirmed to fail in each rewritten file.
Two expectations written wrongly during the rewrite were the test's mistake, not the app's (the photo grid's day count
is photos; the events list is in writing order, not date order).

## Completed steps

### 1. Images in entries: phases 1–3 done; phase 4 comes with the first cloud module (Dropbox, then pCloud)
- Planned in [../images-plan.md](../images-plan.md), which also holds the build log (what each step decided and how it was
  checked). The design is in DESIGN.md ("Photos", "Images in a sync run", "Platform plan and data safety").
- **Phase 1 (2026-11-09):** attach (paste, drop, pick), show in bubbles, open full size, export with photos, originals
  written to the storage folder.
- **Phase 2 (2026-11-09):** images on other devices: thumbnails arrive with the entry (or are rebuilt), originals
  download when opened (hash-checked, bounded cache), "Not synced yet" placeholder, "N photos waiting" in the badge.
- **Phase 3 (2026-11-09):** `has:image` search, a Photos tab, photo storage + cache limit in Settings, a confirmed
  cleanup of photos of deleted entries, and the "only in this browser" warning with photo wording.
- **Phase 4:** images on a cloud module: implement the blob methods in each module.

### 2. Installable PWA: done (2026-11-10)
- `pwa-manifest.ts` (name, short name "Interstitial", standalone, relative `start_url`/`scope`, icons incl. maskable,
  "New entry" shortcut = `./?view=journal`), `vite-plugin-pwa` in `vite.config.ts`, `components/UpdatePrompt.tsx`,
  `scripts/make-icons.mjs` (generated placeholder icons: three journal lines on the accent green; swap the files in
  `public/` for real artwork any time). Details in DESIGN.md "Platform plan".
- Checked in the Browser pane on a production build: manifest served, worker active, 12 files precached (the image
  worker chunk included), app reloads and runs with the server stopped, the shortcut URL focuses the capture box.
- **Confirmed by the user:** installs and works in Edge, and the "New entry" jump-list shortcut works. **Not yet
  verified:** the update banner (PROGRESS.md waiting item 7).
- Still a small polish idea: one ~500 kB JS chunk (Vite warns); code-splitting would shrink the first load.

### 3. Data-safety features: done (2026-11-10)
- **Settings > Data safety** (`DataSafetyCard`): whether the browser has granted persistent storage (granted / not
  granted with an "Ask the browser again" button / can't tell), the date of the last backup (export), and a switch for
  the backup reminder.
- **Header badge:** entries-only users get it too. With no storage chosen it shows "⚠ Only in this browser" as soon as
  there is one entry (or "Photos only in this browser" with photos). It stays quiet until the saved storage has been read
  at startup (the `restored` flag in the storage state), so folder users no longer see a false flash.
- **Backup reminder** (`BackupReminder`, above the search bar): for anyone whose entries are only in the browser (no
  storage, or "Files inside this browser"; this is what Android users are until a cloud module exists). First reminder
  once the oldest entry is 3 days old and there has been no export; afterwards 14 days after the last export. "Back up
  now" opens Settings, "Later" snoozes 7 days, "Stop reminding me" turns it off (the Settings switch turns it back on). A
  finished export records the date. Never shown with the folder module.
- Checked in the Browser pane at 375px. Logic is in `lib/dataSafety.ts` with 18 tests. **Not verified:** the real Export
  buttons recording the date (the pane can't take downloads), and a real Android phone.
- Possible later polish: a "Files inside this browser" user still sees a green "Saved" header badge.

### 4. Hosting on GitHub Pages: done (2026-11-12), except the update-banner test (4.6)
**Decisions (answered 2026-11-10):** GitHub account `JesseRacine` (numeric id 9375408); repo `interstitial-diary`, public;
address `https://jesseracine.github.io/interstitial-diary/` (so `base: '/interstitial-diary/'`); commits use
`JesseRacine <9375408+JesseRacine@users.noreply.github.com>` (the repo's local git identity); branch `main`.

**What the user was told (don't re-explain at length):** the hosted site is public and on the free plan the repo must be
too; their journal is never uploaded (entries and photos stay in their browser or their own folder; a stranger opening
the site gets their own empty journal); an installed copy has its own empty data per address and the address is permanent
in practice (a custom domain later, about $10/year, would be a new origin and installed copies would start empty again).

**What was done:**
1. **Clean-up before publishing (2026-11-10):** personal paths and the user's Gmail address removed from the repo's docs;
   the whole history rewritten with `git filter-branch` to the noreply identity, with the Gmail address also scrubbed from
   old doc versions (a scan of the full history for personal strings is clean; `Co-Authored-By` trailers kept);
   `master` renamed to `main`; `junior-plan.md` deleted; a new dated archive made in the Windows session folder
   (`archive-2026-11-10/` + zip, snapshot of 8ec4067, restore tested from the bundle).
2. **Base path:** `vite.config.ts` sets `base` from the `BASE_PATH` environment variable through `normalizeBase`
   (`base-path.ts`, tested in `src/basePath.test.ts`): unset means `/`, so `dev`, `preview` and a plain `npm run build` are
   unchanged; a malformed value fails the build. Checked on a build under `/interstitial-diary/` (launch config
   `interstitial-preview-sub`, port 4174, builds into the git-ignored `dist-sub`): assets, manifest scope, icons, the
   shortcut, the service worker scope and the offline reload all work under the sub-path.
3. **Deploy workflow:** `.github/workflows/deploy.yml`, on push to `main` (and manual): checkout, setup-node (Node 26, as in
   WSL), `npm ci`, `npm test`, `npm run build` with `BASE_PATH=/interstitial-diary/`, two `grep` checks that the build uses
   the sub-path, `configure-pages`, `upload-pages-artifact`, then a second job `deploy-pages`; permissions
   `contents: read`, `pages: write`, `id-token: write`; concurrency group `pages`. Action versions (looked up 2026-11-10):
   checkout v7, setup-node v7, configure-pages v6, upload-pages-artifact v5, deploy-pages v5 (all first-party, pinned to a
   major version; re-check if a run warns about a deprecated version). `src/deployWorkflow.test.ts` guarded trigger, order,
   base path, permissions and pinning (dropped in the 2026-11-18 test trim). Both runs so far were green (about 40 s). GitHub's only warning: `ubuntu-latest`
   is moving to Ubuntu 26.
4. **Repo and push:** created public and empty with `gh repo create`, `main` pushed (45 commits at the time, all under the
   noreply identity, history scanned first); the user set Settings > Pages > Source: GitHub Actions.
5. **Hosted site checked (read-only, Browser pane, 2026-11-12):** HTTPS; assets/icons/manifest/service worker (scope
   `/interstitial-diary/`) fine; 12 files precached, image worker included; `?view=journal` focuses the capture box; no
   console errors; the JS file name is identical to the local sub-path build. Offline reload on the hosted origin was not
   checked from the pane. Test data from the check was removed.

**How to push (Claude):** `gh` 2.103.3 lives in the WSL home at `~/.local/bin/gh` (not on PATH; installed in user space,
checksum-verified, no sudo). The user signed in themself with `gh auth login` (token scopes gist, read:org, repo,
workflow); Claude never sees the token. No git config was changed: push with
`git -c credential.helper= -c "credential.helper=!$HOME/.local/bin/gh auth git-credential" push origin main`, and check
runs with `~/.local/bin/gh run list --repo JesseRacine/interstitial-diary` (do not poll in a loop). Scan before every push:
`git grep -n -I -i -E "@gmail|/home/[a-z]|C:.Users|wsl.localhost" -- . ':!package-lock.json'` must print only generic
mentions like this one (no real paths or addresses), and `git log --format='%an <%ae>' | sort | uniq -c` must show only
the noreply address. Never write the user's personal email address or machine username into a file in this repo.

## Finished work from 2026-11-12 to 2026-11-14 (moved out of PROGRESS.md on 2026-11-14, as written then)

The "waiting item" numbers are the ones in PROGRESS.md "Waiting on the user".

### Current plan (agreed 2026-11-13): six improvements, one step per turn, in this order

1. **Enter adds a line on touch screens: built, PUSHED and deployed 2026-11-13** (with step 2, `ad749ae`, deploy green; the
   live bundle was not checked) (`enterAction` in `lib/dom.ts`,
   6 tests; checked in the pane with the phone preset: plain Enter is left to the browser, desktop unchanged). The hint line
   changes on touch. **Not tried on the real phone** (waiting item 14).
2. **Edit an entry's time and date, any date: built, PUSHED and deployed 2026-11-13 (`ad749ae`, deploy green).** A "When" field in the
   entry editor (not in the future). A new backup was made first (`archive-2026-11-13/`, commit 03c54dc, restore tested).
   Because a day change leaves a stale copy in the old day's file, the entry carries a local-only `prevDay` that
   `syncOnce` uses to rewrite that file (DESIGN.md "Editing an entry's time"; `lib/retime.ts`). 434 tests (7 new sync tests,
   mutation-checked, + db and retime tests); checked in the pane, including a real sync to "files inside this browser":
   the moved entry left the old day's file and the other entry stayed. **Not tried on the real Windows folder or with
   Dropbox on two devices** (waiting item 15).
3. **Weekly review inside the Calendar tab (Month | Year | Week): built, PUSHED and deployed 2026-11-14 (with steps 4a to 4c,
   `a65efbc`, deploy green; the live bundle was not checked).**
   `lib/weekReview.ts` + `WeekReview.tsx` (10 tests; 444 total, `tsc` clean, lint unchanged). Checked in the pane with
   seeded weeks (dark and light, 375px, no overflow): the numbers match the data, ‹ › / This week / empty week, a tag chip
   searches, a day bar opens the day, the event link opens the event. Not looked at on the real phone or with real data
   (waiting item 16).
4. **Events/people (4a, 4b, 4c all PUSHED and deployed 2026-11-14, `a65efbc`, deploy green):** **4a `event:` search filter and `has:event`: built 2026-11-13**
   (`search/query.ts` keeps `event:"Title"` together as one token, whole-title match on the markers, plus `-has:event`, a
   "With events" chip, syntax help, and a **Search this event** button on the event page; 459 tests, `tsc` clean, lint
   unchanged; checked in the pane with seeded events; waiting item 17); **4b "Merge into…" on the event page: built 2026-11-13** (pick the right event from a list, nearest in time first; it rewrites the title like Rename, and the
   confirmation warns when the entries are more than 7 days from the target's, so they stay a separate event with the same title;
   464 tests, `tsc` clean, lint unchanged; checked in the pane, near and far cases and at 375px; waiting item 18);
   **4c an event's own date: built 2026-11-13.** The user chose `!"Title" (2026-05-12)`
   (date in brackets, year-month-day only). Same title + date = one event however far apart the entries were written
   (its day is that date); a marker without a date joins the nearest dated event of its title within 7 days; chip shows
   "· 12 May 2026"; Rename/Merge keep the date; search unchanged. 483 tests, `tsc` clean, lint unchanged; checked in the pane
   (waiting item 19).
5. **Photo filters in the Photos tab: built, PUSHED and deployed 2026-11-14 (with step 6, `8cebc29`, deploy green).** A filter box with the search
   syntax (`lib/photoFilter.ts` runs `parseQuery` + `runSearch`, so no second parser), quick chips for the top tags/people/
   places among photos, a year choice, "N of M photos", errors, "No photos match / Clear the filter". 494 tests, `tsc`
   clean, lint unchanged; checked in the pane with seeded photo entries (all, `#trip`, `#trip @sam`, year, event, no match,
   bad word, chips on/off, 375px, no overflow). The grid showed empty tiles because the seeded photos have no files:
   not looked at with real photos (waiting item 20). Not included: jump to the entry from the lightbox.
6. **Quick capture on Android, stage 1 (PWA): built, PUSHED and deployed 2026-11-14 (`8cebc29`, deploy green; live bundle not
   checked)** (all six steps of the plan are now built and live; what remains is the user's device checks, items 14 to 21). `?new=1` (the shortcut) opens the journal on the entry box; Android's Share sheet sends title, text
   and link as a GET (manifest `share_target`) into the box, caret at the end, nothing saved until you save; the address is
   cleaned after reading; a Settings tip explains pinning the icon and sharing. **Startup was measured and left alone**
   (box first, 20,000 entries: ~60 ms read, ~80 ms index; DOMContentLoaded 21 ms with the service worker; details in
   android-capture-plan.md). 504 tests, `tsc` clean, lint unchanged; checked in the pane (dev and production build: manifest
   has the shortcut and share target, share-style address prefills, reload/back start empty, `?view=` still works; the
   hosted sub-path build `/interstitial-diary/`: share action and shortcut resolve inside the scope, prefill works). **Not
   verified:** everything that needs the phone (waiting item 21); the pane cannot test offline navigation at all (even a plain
   reload failed with the server stopped), so offline share rests on reading the service worker's code. Photo sharing is not
   built (needs a POST target and a custom service worker). Stage 2 (native widget) waits for Tauri.
The full plan: the session's plan file; each step ends with tests, a commit and a question before the next.

### Permanent delete and the Manual (agreed 2026-11-13): both built, PUSHED and deployed (`ee39282`, deploy green; live bundle not checked)

1. **Delete permanently + Deleted entries list: built and pushed 2026-11-13 (`22c990a`).** The user chose: Delete
   stays soft; Settings > **Deleted entries** lists soft-deleted entries with **Restore**, **Delete permanently…** (one,
   confirm) and **Delete all permanently…** (type DELETE FOREVER). Erasing scrubs the row (text/photos/tags gone,
   tombstone kept, local `purged: 1`) and lists its id in the new `.meta/purged.json` so other devices scrub theirs at
   their next sync; the manager syncs first, removes the photos only those entries used (keeps shared ones), then
   scrubs (DESIGN.md "Delete permanently"; `lib/purge.ts`, `purgeDeleted`, `DeletedEntriesCard.tsx`). 522 tests (18 new,
   two safeguards mutation-checked), `tsc` clean, lint unchanged; checked in the pane on an empty local copy (restore,
   erase one, erase-all confirm at 375px, text gone from IndexedDB). **Not tried with Dropbox or two devices** (waiting
   item 22).
2. **Manual (Settings card): built and pushed 2026-11-13 (`ee39282`).** A "Manual" card at the top of Settings
   (hidden until "Show the manual"): writing and editing, tags/people/places, events, search, the tabs, your data
   (`ManualCard.tsx`, static text). The search table moved to `search/syntax.ts` (`SEARCH_SYNTAX`), shared with the `?`
   help, with a test that parses every example (524 tests, `tsc` clean, lint unchanged); added the missing `-"phrase"`
   row; the Settings shortcut list now says `t` = "Jump to the latest entry" (it never jumped to today). Checked in the
   pane (desktop and 375px, no overflow). Not read through by the user (waiting item 23).

**23. Manual** (pushed): Settings > Manual > Show the manual: read it; say what is wrong, unclear or missing.

**22. Delete permanently** (pushed; reload both devices to the new version first, an older version ignores `purged.json`): delete an entry, find it in
Settings > Deleted entries, Restore it, delete it again and Delete permanently; with Dropbox its text leaves the day file
(already gone) and `Apps/Interstitial Journal/.meta/purged.json` lists its id; on the other device it vanishes from
Deleted entries after its next sync; a deleted entry with a photo: the photo files leave `images\` and `.thumbs\`.

### Events (`!"Jack's 40th birthday"`): all 5 steps built, PUSHED and live 2026-11-13 (`0995008`, deploy #10 green; live bundle checked)

Not a tag kind: an event is the unique name of something that happened, so it has its own module and its own
top-level **Events** view (timeline by date and title). The user tried it on an empty local copy (no storage connected)
and said **"it works"** (2026-11-13). Decisions: quoted titles with spaces (straight or curly quotes, up to 120 characters, `!` must
follow whitespace/start/an opening bracket), no autocomplete, nothing new stored (the marker stays in the entry text; the
list is computed), same title within 7 days = one event, a longer gap = a new event with the same title (no year in
the title needed).
- **Step 1 done:** `src/lib/events.ts` (`eventSpans`, `eventSegments`, `blankEvents`, `eventKey`, `parseEventTitle`,
  `renameEventInText`, `computeEvents`) + `events.test.ts` (20 tests); `extractTags` and `replaceTag` leave event titles
  alone. 400 tests, `tsc` clean, lint 0 errors (5 old warnings). Nothing visible in the app yet.
- **Step 2 done:** `EntryText` (`text.tsx`) shows a marker as a blue "🎉 Jack's 40th birthday" chip (`--event` color, light and
  dark; the marker as written is the tooltip); the entry box hint ends with `!"event"`. The chip is **not clickable yet**
  (step 3 makes it open the event). Checked in the browser pane (dark, light, 375px): `#party` inside a title is not in
  Tags, `he said "stop!" and "go"` stays plain. 400 tests, `tsc` clean, lint 0 errors.
- **Step 3 done:** new top-level **Events** tab (after Calendar; the phone nav was tightened so six tabs fit at 375px).
  `EventsView.tsx`: rows by month (date or range, title, entries), filter by title, year select (when more than one
  year), sort Newest / Oldest / A-Z; a row opens the event page (its entries, oldest first). The list logic is in
  `src/lib/eventRows.ts` (+ tests). An event chip anywhere (journal, search, tag pages) opens its event through
  `OpenEventContext` (`components/eventNav.ts`, provided in `App.tsx`, read by `EntryItem`). Checked in the browser pane
  with seeded entries (list, range, same birthday a year apart = two events, chip from the journal opens the right one, filter,
  year, 375px). 407 tests, `tsc` clean, lint 0 errors. The journal list was blank on first load in the emulated phone
  view until scrolled (not looked into; JournalView untouched, probably old).
- **Step 4 done:** a **Rename event** button on the event page (prompt, then a confirm that says how many entries).
  `renameEvent(entryIds, key, newTitle)` in `db.ts` rewrites the markers only in that event's entries (a same-titled event
  months away is untouched), keeps the quote marks the person typed, bumps `updatedAt` and marks them dirty so it syncs;
  `eventAfterRename` (`events.ts`) lets the page follow the event to its new id (it may join a neighbor with the same
  new title). Tests: 2 in `db.test.ts`, 2 in `events.test.ts`; 411 total, `tsc` clean, lint 0 errors. Checked in the
  browser pane (prompt/confirm stubbed): both entries and the page updated, `#trip` untouched.
- **Step 5 done:** DESIGN.md "Events" (+ Events view bullet), docs/HISTORY.md rows, docs/LIMITS-AND-IDEAS.md (limits and
  ideas), CLAUDE.md (code map, six tabs, the rule "events are not tags", now rule 12).
- **Next:** nothing in progress. **Not verified on the user's real devices** (item 13 below; reload until both devices
  have the new version).

### People and place tags: all 6 steps built, PUSHED and live 2026-11-12 (`cf88bea`, deploy #7 green; live bundle checked)

`#tag`, `@person`, `~place`; names with spaces use `_` (`@sarah_jones` is shown as "Sarah Jones"); `@`/`~` need a letter
first; more kinds later = one row in `src/lib/tagKinds.ts`. Stored keys: `work`, `@sarah`, `~home`. Markdown files are
unchanged; Dexie v3 recalculates tags on each device without marking anything changed. Done: reading (`entry.ts`),
showing/typing (`text.tsx`), search (`query.ts`), Tags / People / Places switch with per-kind rename (`TagsView.tsx`),
a page per person/place (`TagPage.tsx`). Details: DESIGN.md "Tags" and its Tags UI bullet; commits `006db68`..`5bad3f0` in
docs/HISTORY.md. 380 tests, `tsc` clean, lint unchanged; each step was checked in the browser pane (dark, light, 375px).
**Not verified on the user's real data/devices** (see waiting item 12; installed apps update on reload). Left out on purpose (docs/LIMITS-AND-IDEAS.md):
"mentioned together with", place suggestion from location, converting an old `#sarah` into `@sarah`.

### NEXT (after that); nothing else in progress as of 2026-11-13; ask the user which of these

1. **Separate Dropbox app for development** (offered 2026-11-12, user said "not now"): the Dropbox App key is hard-coded
   (`DROPBOX_APP_KEY`) and `http://localhost:5173/` is a registered redirect of the same app, so a dev-server Dropbox
   sign-in writes to the real `Apps/Interstitial Journal/` folder. Plan: the user registers a second app-folder app
   ("Interstitial Journal Dev", redirect `http://localhost:5173/`) and sends only its App key; read the key from
   `import.meta.env.VITE_DROPBOX_APP_KEY` (git-ignored `.env.local`, live build keeps the real key), plus a visible DEV
   badge. Until then: **never connect Dropbox on localhost.**
2. **Step 4.6, the update-banner test** (still open; see below).
3. **pCloud** (step 5, on hold), or **native apps with Tauri** (step 6). Both described below.
4. Confirm the open details of waiting items 10 and 11 if the user wants them recorded as verified.

### Step 5a, Dropbox: built, pushed, and working across devices (user, 2026-11-12)

**Pushed and deployed 2026-11-12** (`22a834c`, deploy succeeded; the live bundle contains the Dropbox sign-in). After
testing Windows ↔ Android on the hosted app the user said it **"appears to be working"**. Which parts were tried (a
photo both ways, the offline edits, staying signed in after a restart) was not reported one by one: ask before
calling those verified.

All five sub-steps are built and committed locally (2026-11-12): 5a.1 sign-in helper (`oauth.ts`), 5a.2 the
`FileStore` (`dropbox-store.ts`, tested against `fake-dropbox.ts`), 5a.3 the module and finishing the sign-in at
startup (`dropbox.ts`, `resume.ts`, `oauthPending.ts`, `manager.ts`), 5a.4 the App key and Settings wording, 5a.5 docs.
How it works and why: DESIGN.md "Dropbox notes"; the build log: [docs/CLOUD-STORAGE.md](docs/CLOUD-STORAGE.md).

- **Confirmed for real (localhost:5173, the user's own browser):** sign-in, token exchange, browser (CORS) calls, the
  `""` root listing; Settings showed "Dropbox · Saved".
- **Still open:** the details of item 10 below that the user hasn't reported individually.
- Testing note: the Claude browser pane can't use Dropbox passkeys; real sign-ins happen in the user's own browser.
- 2026-11-12: the user added two entries (one with a photo) on localhost with Dropbox; the photo showed "Not synced
  yet" because the dev server had stopped (session restart), so the open tab couldn't load the image worker and made
  no thumbnail. After restarting the server, reload + "Save now" rebuilt it from the local original: **the photo shows**.
  Dev-only (the built app precaches the worker). If a photo says "Not synced yet" on the device that added it, check
  the dev server first.

**After Dropbox:** pCloud (step 5, on hold: its app approval may need manual approval; notes in the same doc), then native
apps with Tauri (step 6: Windows `.exe` and Android `.apk` built in GitHub Actions, tray/hotkey, native Android folder;
quick capture on Android is planned in [android-capture-plan.md](android-capture-plan.md)).

**Open, skipped on request: step 4.6, the update-banner test.** Make a small visible change, run the tests, ask before
pushing, push (a second deploy); the installed app should show "A new version is ready" with Reload, and Reload shows the
change. Closes waiting item 7.

### Start over (pushed 2026-11-12, fix `0bea543` pushed too; second real try: user "I think it works")

Settings > **Start over** erases the journal here and in the storage; other devices clear their copy at their next
sync (marker `.meta/reset.json`; rules in DESIGN.md "Start over"). The user chose: other devices clear themselves;
confirm by typing START OVER, with a backup offered.
**First real test failed (2026-11-12):** Start over on the PC worked, but the phone (which got the new version only
afterwards) remembered no marker, kept its copy and uploaded it again, so the PC got the old entries back. **Fix:** a
device that remembers nothing but had synced with the storage before now clears too (regression test reproduces the
phone). It can't help a device still *running* the old version. Recovery for the user: after the fix is pushed, update
both devices, then Start over once more (item 11).

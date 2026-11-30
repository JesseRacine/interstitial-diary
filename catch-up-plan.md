# Catch-up: writing entries for days you missed (planned 2026-11-30)

_Status: **all 3 steps done** (2026-11-30, build 20, pushed as `c6846d0`, deploy run 46433000218 green; the user checked the PC web version: "seems to work
great"; the native apps were rebuilt with it, run 46467377075). Step 3: `writeFor` request in `App.tsx` (counter `n`,
cleared by `Capture` once taken); a "Write for this day" button on a past day's heading in the journal; a tap on an empty past
day in Calendar > Month/Year starts the switch (days with entries still open the journal); Manual and DESIGN.md updated.
Checked in the pane. The old step 3 brief below is kept for reference._

**Step 1 done:** `addEntry(text, images, at?)` in `db.ts` saves at an earlier time (refuses the future or a non-time,
saving nothing; `updatedAt` is still now). `src/lib/catchUp.ts`: `noonOf`, `nextCatchUpTime(day, times, lastSaved?)`
and `dayGaps(day, times)`. Decided on the way: the 11:59 pm case: the guess never leaves the day; when the next whole
minute is past midnight it goes 1 ms after instead, so it still sorts after (entries tie-break on id, which is random
within a millisecond, so equal times are avoided everywhere). Gaps: "before the first" is the whole minute before the
first entry's minute (left out right after midnight); between two entries the middle, rounded down to the minute,
left out when no whole minute fits strictly between; "after the last" equals the default. Which entries count as the
day's (notes are entries too but not shown in the journal) is the caller's choice, step 2. 529 tests (13 new: 11 in
`catchUp.test.ts`, 1 in `db.test.ts`, 1 in `sync.test.ts`: a past-day entry lands in that day's file between the
existing ones and reaches the other device), `tsc` and lint clean. No UI yet, so nothing to see in the pane.

**Step 2 done (2026-11-30, pushed with step 3 as build 20).** `Capture.tsx` takes the journal's `entries` as a prop (App passes `journal`).
The head of the box has a Yesterday button and a date field (`max` = yesterday); picking a day shows the "Writing for
<day> · Back to today" bar with a time field (starts on the guess), and for a day with entries its times with a ⬚ in
each gap (a tap fills the field). State is in `useState` only, so a reload starts on Today. Plain entries and Track
follow the switch; **Note ignores it** (a line says so while Note is on). A refused time keeps the text and says why.
The guess after a save is `nextCatchUpTime(day, times, saved.createdAt)`; an exact (to the millisecond) guess is used
while the field still shows it. Checked in the pane (desktop and 375 px, typing mode too): three saves at
12:00/12:01/12:02; a typed 8:00 then 8:01 suggested; a gap button gave 10:00 between 8:00 and 12:00 (not saved); Note
mode; Back to today; reload starts on Today. Test entries removed. No component test (the repo has no component tests);
the time logic is covered in `catchUp.test.ts`. Left for step 3: "Write for this day" from the calendar, the Manual,
DESIGN.md, build number. Seen and left alone: after a catch-up save the journal shows the picked day, not the bottom.

**Next: step 3, queued for a new session (the user, 2026-11-30). Start here:**
- **The switch's state must move up.** The picked day lives inside `Capture` (`day` state, `pickDay`, `backToToday`).
  "Write for this day" comes from the calendar, outside it, so lift the request to `App.tsx`: e.g. `writeFor: { day, n } | null`
  state (like `jump`, `openDay` at line ~143: the counter `n` makes a repeat request fire again), passed to `Capture` as a
  prop; a `useEffect` in `Capture` calls `pickDay(day)` when it changes. `pickDay` already refuses today and the future.
- **The button:** `CalendarView.tsx`, Month mode: day cells call `onOpenDay(k)` (line ~40, opens the journal on that day).
  Add a "Write for this day" action for a past day (not today or later): simplest is a button on the opened day's header
  in the journal (`JournalView`, the "Sunday, November 29, 2026 · N entries" card), plus optionally a small control on
  the calendar. Either way it sets `writeFor`, switches to the journal view, and focuses the entry box (`captureRef`).
  Check what suits the layout in the pane before choosing; days with no entries have no card in the journal, so the
  calendar needs its own way in for an empty day (e.g. tapping an empty day opens the journal there: check what
  `openDay` does for a day with no entries first).
- **Manual** (`ManualCard.tsx`, line ~37 has the Edit/When item): add a short "Catching up on missed days" item: Yesterday
  or the date field, the bar, noon then a minute later, gap buttons, Note ignores it, Back to today.
- **DESIGN.md:** "Editing an entry's time" (line ~177) is the neighbor: add a short "Catch-up entries" paragraph:
  `addEntry(text, images, at)`, `lib/catchUp.ts`, nothing marks an entry as written later, no file-format change.
- **`BUILD_NUMBER` + 1** (`src/build.ts`; currently 19), `npm test`, `npx tsc -b`, `npm run lint < /dev/null`, update
  PROGRESS.md ("What next" and a check 42 for the user, from "Checks for the user" below), HISTORY.md one line, then
  **ask before pushing**. The web repo's `CLAUDE.md` has uncommitted edits that are not Claude's: leave them out of commits.
- **Gotchas:** git in WSL only (`wsl -d Ubuntu -- bash -ic "..."`; no `<` redirects in PowerShell, use `</dev/null`
  inside the bash string); the pane's `127.0.0.1:5173` journal is its own and empty; clean test entries up afterwards
  (delete the `interstitial-diary` IndexedDB and reload). Typing too fast after Enter loses text in the pane (the save is
  async): wait a moment between saves when testing.

**(Old brief for step 2, kept for reference.)** Start here:
- **Where:** `src/components/Capture.tsx` (the entry box). Its head shows the live time (`clockLabel(now)`); the date
  chip goes there ("Today ▾" → Yesterday, or a date picker with `max` = yesterday). State lives in Capture
  (`useState`, not `localStorage`), so reopening the app starts on Today.
- **The day's times:** Capture has no entries today. `App.tsx` has `journal` (`journalEntries(entries)`, line ~48:
  the journal's entries, notes left out); pass it (or just the picked day's `createdAt`s) as a prop, so the default
  time and the gaps match what the journal shows. Use `nextCatchUpTime(day, times, lastSaved)` and
  `dayGaps(day, times)` from `lib/catchUp.ts`; keep `lastSaved` in state and clear it when the day changes.
- **Saving:** the three `addEntry` calls in `save()`. Recommended: plain entries and Track follow the switch
  (`addEntry(text, refs, at)`); **Note ignores it** (a note is "a fact with no day"), so either hide the switch in
  Note mode or save notes at now. If `addEntry` returns null (a refused time) keep the text in the box and say why.
- **The time field:** shown only for a past day; filled with the guess, editable (`<input type="time">`, read with
  the day into a timestamp); after each save it moves to the next guess. The gap buttons under it: the day's times
  with a ⬚ in each gap (`9:14 am · ⬚ · 8:05 pm`); tapping one sets the field to that gap's `at`. Times shown with
  `clockLabel` (follows the device's 12/24-hour setting).
- **The bar:** "Writing for Tue, Nov 25 · Back to today" above the box while a past day is picked; it must stay
  visible in typing mode on the phone (the header hides then; see `typing` in `index.css`/`App.tsx`).
- **Check in the pane** (`interstitial-dev`, an empty `127.0.0.1:5173` journal, never Dropbox there) at desktop and
  phone width: Yesterday, three saves land 12:00/12:01/12:02, a day with entries, a gap button, Back to today, Note
  mode. Clean the test entries up afterwards.
- **Gotchas found in step 1:** node/npm only load in an interactive WSL shell (`wsl -d Ubuntu -- bash -ic "..."`);
  `npx eslint <files>` hangs on an install question, use `npm run lint < /dev/null`. The web repo's `CLAUDE.md` had
  uncommitted edits not made by Claude on 2026-11-30: leave them alone, ask the user.

## What the user asked for

After a few days without writing, it should be easy to go back and write several entries for the missed days, without
writing each one, pressing Edit and changing its When (the only way today).

## Decisions (the user, 2026-11-30)

- **Shape: A + C.** A "Writing for" date switch on the entry box (A), and a "Write for this day" button reached from the
  calendar (C). **No guided day-by-day walk and no "you missed N days" prompt** (B was offered and not wanted).
- **The switch is sticky:** once set to a past day, every Save goes to that day until the user taps "Back to today". A
  bar above the entry box says so the whole time ("Writing for Tue, Nov 25 · Back to today").
- **Time stamp: noon, then one minute later each time.** When a past day is picked, a time field appears next to the
  date, already filled in:
  - an empty day: **12:00 pm**;
  - a day that already has entries: **one minute after its latest entry** (new ones never land in the middle);
  - after each Save: **one minute after the entry just saved** (12:00, 12:01, 12:02… keeps the order you wrote them);
  - the user can type any time; the next guess follows from it (7:00 pm → 7:01 pm).
  - Never in the future: only past days can be picked; today means the normal live clock (no time field).
- **Adding to a day that already has entries (the user, 2026-11-30):** the default stays "after the latest entry" (no
  guessed mid-day time), but the time field shows that day's existing times with a tap target in each gap, e.g.
  `9:14 am · ⬚ · 8:05 pm`; tapping a gap fills in the time halfway through it (rounded to the minute); typing a time
  still works. The next entry then follows the one just saved (+1 min), as above.
- **A "Yesterday" shortcut** in the date chip, next to the date picker (the most common case, one tap).
- **Not marked as written later.** No file-format change. Known side effect, accepted: such entries count as "midday"
  in the week review's time of day. Revisit only if it bothers the user.

## How it fits the code

- `addEntry(text, images)` in `src/lib/db.ts` stamps `Date.now()`; it gets an optional time (`at?: number`), checked
  the same way `updateEntry`'s `pickedTime` is (not in the future; a refused time saves nothing).
- `src/components/Capture.tsx` (the entry box) holds the switch: the picked day and time live in its state, not in
  `localStorage`, so reopening the app starts on Today again. Its three `addEntry` calls (plain, Track, Note) pass the
  time. Open point for step 2: whether Track and Note follow the switch or ignore it (notes are not in the journal, so
  a past date means little for them; simplest is to let them all follow it).
- A small pure helper (e.g. `src/lib/catchUp.ts`, `nextCatchUpTime(dayKey, entriesOfThatDay, lastSaved?)`) gives the
  default time, so the rules above are unit-tested apart from the UI. Noon is far from midnight, so a DST change on
  that day cannot push it to another day.
- The calendar's day buttons (`CalendarView.tsx`, `onOpenDay(k)`) open that day in the journal. Step 3 adds "Write for
  this day" there (on the opened past day, or straight from the calendar), which just sets the switch.

## Steps

1. **Data and the default time.** `addEntry` takes an optional time (refuses the future); `nextCatchUpTime` with tests
   for: empty day → noon, day with entries → latest + 1 min, after a save → +1 min, a typed time, a day whose latest
   entry is 11:59 pm (the guess must stay on that day: keep 11:59 pm and let the order follow the id, or stop at it;
   decide and test); the gap helper (the day's times → the gaps and their midpoints, including before the first
   entry and after the last). Sync test: an entry saved for a past day lands in that day's file. No UI yet.
2. **The switch on the entry box.** The date chip (Today ▾ → Yesterday, or a date picker limited to past days), the
   time field with the day's existing times and gap buttons, the "Writing for … · Back to today" bar, the sticky behavior, and the phone layout (typing mode hides the header; the bar
   must stay visible). Check in the pane on a phone-sized window.
3. **From the calendar, and the wrap-up.** "Write for this day" from Calendar > Month (and the opened day), the Manual
   (`ManualCard.tsx`), DESIGN.md (entry times), `BUILD_NUMBER` + 1, then ask before pushing.

## Checks for the user (after the push)

- Switch to a past day, write three entries: they land on that day at 12:00, 12:01, 12:02, in order; the bar stays up.
- Back to today: the next entry has the current time.
- A day that already has entries: new ones go after the last one; tapping a gap between two entries puts the new one
  in that gap, in the right order in the journal.
- Yesterday in the date chip picks yesterday in one tap.
- Type 7:00 pm for one entry: the next suggests 7:01 pm.
- From the calendar, Write for this day opens the switch on that day.
- With Dropbox, the entries show on the other device under the right day.
- Closing and reopening the app starts on Today.

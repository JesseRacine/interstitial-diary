# Catch-up: writing entries for days you missed (planned 2026-11-30)

_Status: **step 1 of 3 done** (2026-11-30, local, not pushed). Three steps, one per turn._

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

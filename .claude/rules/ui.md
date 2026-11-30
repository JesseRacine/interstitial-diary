---
paths:
  - "src/**/*.tsx"
  - "src/**/*.css"
  - "src/lib/clock.ts"
  - "src/lib/entry.ts"
---

# UI rules

- Keep the UI working at phone width (375px) and in light and dark mode. Colors come from CSS variables in `src/index.css`. The
  header has two rows at phone width: the name with the badge-and-gear group (`.top-end`) on top, the five tabs sharing the row
  below (`max-width: 520px` block); check it if you add a tab.
- **Virtualised lists must not change row height after render** (journal, Photos grid). Size boxes from data (stored `w`/`h`, or
  the grid width) before anything decodes.
- **The entry box keeps the focus after Save** (`Capture.tsx`): the Save button must not take the focus (it is disabled once the box
  is empty, and a disabled button drops the focus, which closes the phone keyboard).
- **American date and time conventions** (the spelling rule is global): dates month first through `longDayLabel` /
  `shortDayLabel` / `eventDateLabel` (never build "19 Nov" by hand); weeks start on **Sunday**; times on screen go through
  `clockLabel` / `hourRange` / `searchHour` in `lib/clock.ts`, which follow the device's 12/24-hour setting (`timeLabel` is
  24-hour and only for the saved files and the date field). The saved Markdown files keep their format (`## 09:14`, day-first
  `#` title). Search accepts both clocks.
- When a feature or shortcut changes, update `ManualCard.tsx` (static text) and DESIGN.md, and add a check for the user in PROGRESS.md.
- TypeScript settings: `verbatimModuleSyntax` + `erasableSyntaxOnly`, so use `import type` for types and no `enum`s.

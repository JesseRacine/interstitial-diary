---
paths:
  - "src/lib/entry.ts"
  - "src/lib/tagKinds.ts"
  - "src/lib/events.ts"
  - "src/lib/tracking.ts"
  - "src/lib/markers.ts"
  - "src/lib/notes.ts"
  - "src/search/**"
---

# Tags, events, tracking and search syntax

- **A tag is a stored key, not a bare name:** `work`, `@sarah`, `~home`, `$blue_door` (`lib/tagKinds.ts`). Never build `#${tag}` or
  strip a `#` by hand: use `tagToken`, `tagName`, `displayName`, `tagLabel`. A new kind of tag = one row in `TAG_KINDS` (symbol,
  prefix, color variable in `index.css`, a search-help row, tests). A symbol put into a regex must be escaped (`$` especially:
  see `escapeRe` in `entry.ts` and `notes.ts`).
- **Events are not tags** (`lib/events.ts`, DESIGN.md "Events"): `!"Title"` stays in the entry text, nothing extra is stored, and
  the event list is computed. Never add `!` to `TAG_KINDS`. Tracking markers (`+"Name"`, `lib/tracking.ts`) are the same idea:
  never add `+` to `TAG_KINDS`. Any code that reads tags out of text must skip event and tracking markers (`extractTags` and
  `replaceTag` do, via `blankEvents` / `blankTracking` and the marker spans).
- **Search syntax lives in three places:** `search/query.ts` (parser), the `SEARCH_SYNTAX` table in `search/syntax.ts` (shown by
  the `?` help and by the Settings Manual; `syntax.test.ts` parses every example), and DESIGN.md. Keep them in step, add parser
  tests for new syntax, and update `ManualCard.tsx`.

# Scope

The full contract (data model, file format, sync rules, search syntax) is in [../DESIGN.md](../DESIGN.md). This file is only the scope.

## It does

- Short timestamped freeform entries with `#tags`, `@people`, `~places`, `$restaurants`, `!"events"` and `+"tracking"`.
- Strong search, calendar (Month, Year, Week review, Events), photos, notes on people and places, catch-up entries for past days.
- Markdown day files as the durable copy; storage modules: folder, browser files, Dropbox. Export to a zip.
- Installable PWA (GitHub Pages) plus native apps (Tauri: Windows portable folder, Android APK).

## It does not

- No account or server of its own; no pCloud (stopped 2026-11-17); no HEIC conversion (LGPL).
- No automatic deletion of photo files; no guided "you missed days" prompts.

## Later

See [LIMITS-AND-IDEAS.md](LIMITS-AND-IDEAS.md).

---
paths:
  - "src/storage/**"
  - "src/lib/merge.ts"
  - "src/lib/markdown.ts"
  - "src/lib/db.ts"
  - "src/lib/purge.ts"
---

# Data safety (sync, merge, files, photos)

Sync and merge code can lose people's journal entries. A data-loss bug already happened once (hand edits overwritten, fixed in 9747fca).

1. **Any change here needs a test that fails before and passes after.** Run `npm test` before every commit. For anything that
   deletes or merges data, mutation-check the key test: temporarily break the safeguard, confirm tests fail, restore it (and grep
   that no marker is left behind).
   After a change to sync, merge, `db.ts` or photo code, also run `npm run simulate` (2,000 new random runs, about a minute;
   `-- 20000` for a big change).
2. **Photos too** (`storage/attachments.ts`, `syncAll.ts`, `originals.ts`, `cleanup.ts`, the blob helpers in `lib/db.ts`):
   - Local originals are only dropped when `onRemote: 1` (storage confirmed every copy), never with an `insideBrowser` module,
     never the photo on screen, and only after storage was asked once more (isStored); no answer means no drop. Other than
     that they go only with what used them: `cleanup.ts`, `purgeLocal` ("Delete permanently"), and photos only a deleted or expired old version used (`dropVersions`).
     Time never deletes one that no storage has (`onlyCopies`): only the person does.
   - Anything that takes a photo out of an entry calls `rememberTakenOut` (`db.ts`), or "Delete permanently" can't find its file later.
   - What decides whether a photo is in use looks at `entriesWithOldPhotos`, not at the bare entries.
   - Image files in storage are **never deleted automatically**. The only deletions are in `storage/cleanup.ts`: the
     user-confirmed cleanup of photos of deleted entries, and photos of entries the user erased for good on any device
     (`erasePhotos`, after the text sync; the user's choice, docs/DECISIONS.md 2026-12-23); keep every rule and test there (live-entry check, name validation, sync first,
     exclusive run, atomic local removal, forget removed paths from `images:<id>`).
   - Bytes are saved to Dexie when a photo is attached, so a lost draft never loses a photo.
3. **Storage is modular.** New storage = a new `StorageBackend` in `storage/backends/` plus one line in `backends/index.ts`. No
   backend-specific logic in `sync.ts`. To carry photos it implements `readBlob`/`writeBlob`/`hasBlob` (and `removeBlob` for the cleanup).
4. **The Markdown file format is a public contract.** Users edit the files by hand and older files must keep parsing: changes need
   backward-compatible parsing and tests.
5. **Every edit/delete bumps `updatedAt` (use `nextStamp` in `db.ts`) and sets `dirty: 1`.** One exception: a tag rename changes a
   deleted entry's text without either (`renameTag`), because its stamp is the deletion time. Deletes are soft (`deleted: 1`) so they
   sync as tombstones; only "Delete permanently" scrubs the text, and it never removes the tombstone (DESIGN.md "Delete
   permanently"). `withDerived` must carry every core field (`images`, `purged` included).
6. **Do not treat an entry missing from a file as deleted.** Deliberate (DESIGN.md, "Sync rules").
7. Anything that can only be wrong at the user's real folder, on a second device or inside the native apps is **not verified**
   until the user confirms it; say so in PROGRESS.md.

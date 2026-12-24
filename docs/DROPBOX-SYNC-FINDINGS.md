# Dropbox sync: interview findings (2026-12-23)

_Read this when working on an item of the "Dropbox sync findings" queue in [../PROGRESS.md](../PROGRESS.md). It is the
detail behind that queue: what goes wrong, the evidence, and where a fix could start. Fixed so far: F1 to F4, R1 to R7, O1._

**How it was found:** an interview at build 26. Two agents without the code played users (an everyday user, an unlucky
one) and asked "what happens if" questions for three rounds; one agent with the code answered with file and line; the
moderator then checked the answers that mattered. Line numbers are as of build 26 (`41beb1e`) and will drift.

**Labels:** **Confirmed** = proved by a failing test or tried in the app. **Read** = the code says so, no test or try
yet: write the failing test first, it may turn out different. **Open** = nobody could show it.

For every item the order is the usual one: a failing test first, the fix, the checks, a local commit, then ask.
Several items need a decision from the user before any code (marked **Decide**).

## Confirmed

### F1. Photos are not sent again after their files vanish from storage
- **Fixed 2026-12-23** (the user chose: check before a drop, and check all photos when a day file is gone). What is left
  is in `docs/LIMITS-AND-IDEAS.md`. The text below is how it was at build 26; proof test B now passes.
- **What:** each storage has a list of photo paths "confirmed there" (`images:<id>` in `meta`). A normal sync never
  checks it again. If the app folder (or a photo file) is deleted or moved in Dropbox, the day files are written back
  but the photos are not, and `blobs.onRemote` stays 1, so `trimOriginals` may later drop the last full copy on a device
  over its cache limit. Devices without the full copy show "The original isn't in storage yet", which is misleading.
- **Evidence:** `storage/attachments.ts` 75-78 (`jobs = wanted.filter(not in done)`), `storage/manager.ts` 167-180 and
  340-347, reset only in `adopt` (466-468), Start over and the cleanup. Proof test B below fails.
- **Repair today:** sign in again or "Choose again" on a device that still has full copies (resets the list).
- **Decide:** when to look again. Ideas: check `hasBlob` before an original is dropped (cheap, protects the last
  copy); look again when a day file was found missing and written back; a full re-check on "Save now".
- `docs/LIMITS-AND-IDEAS.md` already lists "a photo file deleted by hand is not written back" as a limit; dropping the
  last copy afterwards is not listed.

### F2. An unsaved draft is lost when the entry box leaves the screen
- **Fixed 2026-12-23** for new entries (the user chose: keep it across a restart too; open edits go with R1). See DESIGN.md
  "The unsaved new entry". The text below is how it was at build 26.
- **What:** the text of a new entry lives only in `Capture`'s state. `Capture` is rendered only in the Journal view
  with no search, so opening Settings, another tab, typing in search or tapping a tag empties it without asking. The
  "Problem saving" badge opens Settings, and "Sign in to Dropbox again" leaves the page, so reacting to a warning
  loses the draft too. Closing the window or Android clearing the app from memory loses it as well.
- **Evidence:** `App.tsx` 242-253, `components/Capture.tsx` 56, `components/StorageCard.tsx` 72-78. Tried on
  localhost:5173: typed, opened Settings, went back to Journal, the box was empty.
- **Decide:** keep the draft in `App` state (survives view changes only) or also in `meta` / `localStorage` (survives a
  restart). Draft photos (`useDraftImages`) need the same thought. An open edit of an existing entry has the same
  risk (`EntryItem.tsx` 31; scrolling it off screen is a known limit).

### F3. "Delete permanently" can leave a photo in storage that nothing refers to
- **Fixed 2026-12-23** (the user chose: erase everywhere, storage included). See DESIGN.md "Delete permanently". The text below
  is how it was at build 26; proof test A now passes (as "a photo added offline…" in `cleanup.test.ts`).
- **What:** a device that was offline with a photo not yet uploaded pushes its photos first (push images, then text),
  then learns in the text sync that the entry was erased, and scrubs it. The files stay in `<year>/images/` and
  `.thumbs/`, and the cleanup can't find them because no entry names them.
- **Evidence:** `storage/syncAll.ts` 32-43 (order), `storage/attachments.ts` 44-63 (`wantedFiles` from the snapshot
  before the text sync), `storage/sync.ts` 104-106. Proof test A below fails.
- **Where a fix could start:** read `.meta/purged.json` before the push and skip those entries' photos; or after a sync
  scrubs an entry, remove the photos only it used (as `purgeDeleted` does on the erasing device).
- **Same area (Read):** the warning in `DeletedEntriesCard.tsx` 50 says photos are erased on the other devices at
  their next sync. Sync only removes the references there; the bytes stay in that device's database. Either remove
  them there too or change the words.

### F4. A time zone change plus a text edit leaves the entry in two day files
- **Fixed 2026-12-23** (`editEntry` in `lib/db.ts`; DESIGN.md "Time zones"). The text below is how it was at build 26. The
  tests are in `src/storage/zoneChange.test.ts` (real edits, a real zone change); proof test C sets `day` by hand, so it
  still fails as written. The New Year photo case goes with it: the entry keeps its file's year. Copies that builds up to
  26 already left behind are not looked for; they go when that file is next rewritten.
- **What:** an entry is written and synced, the device changes time zone so that moment falls on another date, and the
  text is edited. `withDerived` recomputes `day`, there is no `fileDay` (the entry was never read from a file that was
  not its day's) and no `prevDay` (only a time edit sets it), so the entry is written to the new day's file and the
  old file is not rewritten. The app shows it once, and the old copy cannot win or revive a deletion (both tested).
  But the old text stays readable in storage until some device rewrites that file, even after "Delete permanently".
- **Evidence:** `lib/entry.ts` 204-221, `lib/db.ts` 106-107, `storage/sync.ts` 112-138. Proof test C below fails (the
  zone change is simulated by setting `day`).
- **Where a fix could start:** when an edit changes `day` without a time edit, keep the old day as `fileDay` (the entry
  stays in the file it is in), the same rule as for an entry read from another device.
- **Doc to correct with the fix:** `DESIGN.md` "Time zones" says only versions before the fix could leave an entry in
  two files.
- **Related (Read):** after such an edit across a New Year, the full photo is looked for in the new year's folder only
  (`manager.ts` 385-391) and reported missing although it is in the other year's.

## Read in the code (write the failing test first)

### R1. The edit box saves over a newer version from another device
- **Fixed 2026-12-23** (the user chose: warn; DESIGN.md "An edit box and a newer version"). The text below is how it was at
  build 26. The next point is fixed too (DESIGN.md "Unfinished edits"), also for an entry deleted while its box is open.
- **With it (from F2, the user's choice 2026-12-23):** an open edit is lost when the journal leaves the screen; decide
  whether to keep it, together with what happens when the entry changed or was deleted meanwhile.
`EntryItem` copies text, photos and time when Edit is pressed (31, 51-57) and nothing refreshes them. `updateEntry`
(`db.ts` 98-108) stamps the save after whatever the database holds, so it always wins, also when the other device's
change arrived while the box was open, and also when nothing was typed (the old text differs). Photos added or a time
changed on the other device are undone too. **Decide:** refuse or warn when the entry changed since Edit was pressed,
or refresh an untouched box.

### R2. A device that could not sync shows old text, and editing it wins
- **Fixed 2026-12-23** (the user chose both: keep replaced versions, 30 days, DESIGN.md "Replaced versions"; and the notice
  "This device hasn't synced since …"). The text below is how it was at build 26.

"Newest wins" by the device's own clock (`lib/merge.ts` 33-40), nothing is merged and the loser is kept nowhere. A
phone that failed to sync for weeks shows old versions; adding one word makes that the newest everywhere. Nothing at
the entry says the device is behind. **Decide:** keep the losing version somewhere (a local "replaced versions" list),
and/or show that this device has not synced since a given time. This is the users' worst worry and a design question,
not a small fix.

### R3. Trouble with saving is easy to miss
_Line numbers below are from build 26; where to look now is in PROGRESS.md under R3._
- **Fixed, 2026-12-23** (a warning in the typing bar, only when there is trouble): The status pill is in the header,
  which is hidden on a phone while the keyboard is up (`index.css` 553-557).
- **Fixed, 2026-12-23** (`storage/statusText.ts`): "Problem saving" is the same for no signal and for a full Dropbox;
  the reason is only in Settings.
- **Fixed with R2, 2026-12-23:** No "since when": `lastSync` is only in memory, is not shown during a problem, and `ago()`
  drops the date after an hour (`StorageCard.tsx` 15-22, 32-45).
- **Looked at, 2026-12-23, no retry added:** After a refused sign-in `store` is set to null, so nothing retries until
  the user signs in (`manager.ts` 184-186). A retry cannot work: Dropbox refused the saved sign-in (`invalid_grant`, or
  a 401 after a fresh token), so only a new sign-in helps. The typing bar now says "Sign in to Dropbox again" too.
- **Fixed, 2026-12-23:** After any failed sync the pill no longer counts waiting changes and photos.
- **Fixed, 2026-12-23** (a reminder every 14 days with every storage, the user's choice): No backup reminder while Dropbox is chosen (`lib/dataSafety.ts`), though the Manual says Dropbox alone is no backup.

### R4. A wrong clock picks the winner
- **Done 2026-12-23** (the user chose: the written limit plus a warning; DESIGN.md "This device's clock", the limit in
  LIMITS-AND-IDEAS.md). Who wins is unchanged. The text below is how it was at build 27.

Stamps are `Date.now()` (world time, so zones and summer time are harmless). A fast clock beats a later edit made on
a device that had not received its version; a fast-clock deletion can too. With stamps far in the future, two devices
editing the same entry can produce equal stamps, and `sync.ts` 92-102 then takes the text already in storage for a
hand edit, so the first to sync wins. At least write it down as a limit in `docs/LIMITS-AND-IDEAS.md`.

### R5. A different Dropbox account is not noticed
- **Fixed 2026-12-23** (the user chose: stop and ask, and also notice after "Stop"; DESIGN.md "Dropbox notes", "A
  different account"). The text below is how it was at build 27.

`accountId` is saved in the config (`backends/dropbox.ts` 16, 73-74) and never compared. Signing in again with another
account uploads the whole journal there and merges with what is there. **Decide:** ask before continuing when the
account differs from the saved one.

### R6. A device that must sign in again can undo Start over
- **Fixed 2026-12-23** (the user chose: clear but keep what was never sent, also on a device that stayed signed in; ask after
  "Stop"; DESIGN.md "Start over"). Found and fixed with it: Stop pressed during a sync could still clear the device or send
  entries. The text below is how it was at build 27.

`adopt` deletes the remembered Start over marker (`manager.ts` 467), so a device that signs in again counts as newly
connected and uploads its old journal (tested as intended for a new device). Start over also empties the tombstones
and the purged list, so entries whose deletion that device never heard of come back live. `DESIGN.md` calls signing
in again "safe". A signed-in device's unsent entries are erased at its next sync (a known limit).

### R7. A damaged day file is taken for a hand edit
- **Fixed 2026-12-23 for clear damage** (the user's choice; DESIGN.md "File format" and "Sync rules"). The text below is how it was
  at build 27.

Same stamp and different text means "edited by hand" (`sync.ts` 92-102), with no check for damage: a stray key or half
an entry deleted in Notepad replaces the good text on every device; a kept heading with no text gives a blank entry; a
damaged heading line glues the text onto the entry above and the entry appears twice. Whole missing entries are put
back (tested). **Decide:** whether any guard is wanted (for example, never accept an empty text from a file).

### Smaller, also seen (Read)
- "Not synced yet" stays forever when the device that held the photo is gone; nothing says it will never come.
  **Fixed 2026-12-23:** after 3 days it says "Photo hasn't arrived" and what to do (DESIGN.md "Images in a sync run").
- "Deleted entries" can hold different text on each device; restoring on the one with the old text makes it win.
- Retyping on the PC what the phone has not sent yet gives duplicates (by design; nothing on the PC hints at it).
- Nothing syncs in the background or when the signal comes back; only while the app is open or being opened.
- A file version restored from Dropbox's history does not bring a lost text back (the newer version overwrites it).

## Open (investigate)

- **O1. Battery or connection lost during an upload:** can Dropbox ever show a half-written day file or photo?
  **Fixed 2026-12-23:** every upload now carries its `content_hash` (DESIGN.md "Dropbox notes"); the rest is how it was at build 28.
  **Looked at 2026-12-23 (docs and code read, nothing tried on real Dropbox): unlikely, but Dropbox doesn't promise it.**
  - **Docs** (docs.dropboxapi.com, read 2026-12-23): `files/upload` makes the file from "the contents provided in the
    request". No page read (upload, upload sessions, content hash) mentions a partly uploaded file becoming visible, and
    none rules it out in words. The app sends each file in one request (no upload sessions), so there is no
    half-finished state of its own making.
  - **What the docs do allow for:** data "corrupted in transit". The optional `content_hash` argument makes Dropbox refuse
    an upload that doesn't match (`content_hash_mismatch`); they recommend it. The app doesn't send it.
  - **Why it matters here (Read, no test):** `write` takes the hash Dropbox answers with as this device's "up to date" mark
    without comparing it to what was sent, so a damaged day file would not be noticed by the sender, and other
    devices would read it as an edit (R7 repairs only clear damage). `writeBlob` ignores the answer: a damaged photo would
    count as safely stored, and the full copy here could later be dropped to save space.
  - **Fix idea, small:** send `content_hash` with every upload (SHA-256 of each 4 MiB block, then SHA-256 of those hashes
    joined, as hex). Covers day files, photos and the `.meta` files. A refused upload fails like any other and is
    tried again at the next sync. The fake Dropbox needs the check and Dropbox's way of hashing (it uses a plain SHA-256 now).
- **O2. Android Back pressed twice while typing:** from Tauri's source and Android's docs the app goes to the
  background on Android 12 or newer and the text is still there. The user's check on the Pixel: type a few words, press
  Back twice, reopen; the same while editing an entry.
- **O3. A slow photo holding back text for days. Confirmed and fixed 2026-12-23** (text first, then photos: the user's choice;
  DESIGN.md "Images in a sync run"). How it was at build 29: photos went first, one at a time. If the app was closed before the photo had finished,
  no text was sent or fetched, not even for entries without a photo, and the next opening began with the same photo again.
  Nothing was lost on the device. Shown by a test with a store in memory, not on a real phone.
  Left: an entry written during a photo upload waits for it (docs/LIMITS-AND-IDEAS.md).
- **O4. Restoring files from Dropbox's "Deleted files" after Start over: works, tested 2026-12-23** (`manager.test.ts`, "(O4)"; the real
  Dropbox module on the fake Dropbox, not dropbox.com itself).
  - **Works:** the entries and photos are read in again, on the device that started over and on one that had not heard of it yet.
    Entries written since stay, also when an older version of that day's file is put back.
  - **Only the year folder restored, not the hidden `.thumbs`:** the text is back, but photos show "Not synced yet" until each is opened
    (the full photo is there). Restoring `.thumbs` too avoids it.
  - **Found and fixed 2026-12-23:** if Start over was used twice and `.meta/reset.json` was put back to the version of the first time (for
    instance by rolling back the whole folder), every device took the old marker for a new start-over and cleared itself, and an entry
    written since whose file was rolled back too was gone. Now old markers are recognized (DESIGN.md "Start over"). Left: a start-over
    from before build 30 is only known to devices that still have it as their last one.

## Disproved

- An empty or new device wipes nothing ("not here" is never "deleted").
- A deleted or permanently deleted entry does not come back from an old device or an old copy of a file (tested).
- A failed photo upload does not block the text in that sync (tested).
- Dropbox "conflicted copy" files and renamed files cause no duplicates (only date-named files are read).
- Start over cannot happen by accident (four steps, typing START OVER, far from the storage buttons).

## Proof tests (A, B, C)

All three fail at build 26. Save as `src/storage/interview.test.ts` to run them (`npx vitest run
src/storage/interview.test.ts`); each becomes the failing test of its fix, moved into `attachments.test.ts` or
`sync.test.ts`.

```ts
import { describe, expect, it } from 'vitest'
import { type Entry, type ImageRef, makeEntry } from '../lib/entry'
import { scrubEntry } from '../lib/purge'
import type { ImageLocal } from './attachments'
import { memoryLocal, memoryStore } from './memory'
import { emptySyncState } from './sync'
import { syncAll } from './syncAll'
import type { FileStore, SyncState } from './types'

const at = (d: number, h: number) => new Date(2026, 10, d, h).getTime()
const P: ImageRef = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 3 }
const bytes = (n: number) => new Blob([new Uint8Array(n).fill(7)])

function device(entries: Entry[], originals: Record<string, Blob> = {}, thumbs: Record<string, Blob> = {}) {
  const local = memoryLocal(entries)
  const onRemote = new Set<string>()
  const images: ImageLocal = {
    snapshot: () => local.snapshot(),
    original: async (h) => originals[h] ?? null,
    thumb: async (h) => thumbs[h] ?? null,
    markOnRemote: async (h) => { onRemote.add(h) },
    unsaved: async () => Object.keys(originals).filter((h) => !onRemote.has(h)),
    saveThumb: async (h, b) => { thumbs[h] = b },
    thumbnail: async (b) => ({ w: 40, h: 30, thumb: bytes(Math.max(1, b.size >> 1)), tw: 4, th: 3 }),
  }
  let state: SyncState = emptySyncState()
  let confirmed = new Set<string>()
  return {
    local, images, originals, thumbs, onRemote,
    async sync(store: FileStore) {
      const r = await syncAll(local, images, store, state, confirmed)
      state = r.state
      confirmed = r.confirmed
      return r
    },
  }
}

describe('interview: Dropbox sync', () => {
  it('A: a photo uploaded late for an entry that was erased for good is not left in storage', async () => {
    const store = memoryStore()
    const phone = device([makeEntry('secret', at(8, 9), 'e1')])
    const pc = device([])
    await phone.sync(store)
    await pc.sync(store)

    // Phone, offline: adds a photo to the entry.
    const e = phone.local.entries.get('e1')!
    phone.local.entries.set('e1', { ...e, images: [P], updatedAt: e.updatedAt + 1, dirty: 1 })
    phone.originals[P.hash] = bytes(64)
    phone.thumbs[P.hash] = bytes(5)

    // PC: deletes the entry, syncs, then erases it for good (what purgeLocal does), and syncs.
    const pe = pc.local.entries.get('e1')!
    pc.local.entries.set('e1', { ...pe, deleted: 1, dirty: 1, updatedAt: pe.updatedAt + 10 })
    await pc.sync(store)
    pc.local.entries.set('e1', { ...scrubEntry(pc.local.entries.get('e1')!), dirty: 1 })
    await pc.sync(store)

    // Phone comes back online.
    await phone.sync(store)
    await phone.sync(store)
    expect(phone.local.entries.get('e1')).toMatchObject({ text: '', deleted: 1, purged: 1 }) // the entry is erased
    expect([...store.blobs.keys()]).toEqual([]) // expected: no photo file left that nothing refers to
  })

  it('B: photos are sent again when the files disappeared from storage', async () => {
    const store = memoryStore()
    const phone = device([makeEntry('a photo', at(8, 9), 'p1', [P])], { [P.hash]: bytes(64) }, { [P.hash]: bytes(5) })
    await phone.sync(store)
    expect(store.blobs.size).toBe(2)

    // The app folder is deleted in Dropbox (by hand, by a tidy-up).
    store.files.clear()
    store.blobs.clear()

    await phone.sync(store)
    await phone.sync(store)
    expect([...store.files.keys()]).toContain('2026/2026-11-08.md') // the text is written back
    expect(store.blobs.size).toBe(2) // expected: the photo and its thumbnail are written back too
  })

  it('C: an entry edited after this device changed time zone is not left in two day files', async () => {
    const store = memoryStore()
    const phone = device([makeEntry('late evening', new Date(2026, 10, 8, 23, 30).getTime(), 'z1')])
    await phone.sync(store)
    expect(store.files.get('2026/2026-11-08.md')!.content).toContain('late evening')

    // The phone moves two hours east: the same moment is now on Nov 9. An edit recomputes `day` (withDerived) and
    // there is no `fileDay`, because the entry was never read from a file that was not its day's.
    const e = phone.local.entries.get('z1')!
    phone.local.entries.set('z1', { ...e, text: 'late evening, edited', day: '2026-11-09', updatedAt: e.updatedAt + 1, dirty: 1 })
    await phone.sync(store)

    const holding = [...store.files].filter(([, f]) => f.content.includes('id:z1')).map(([p]) => p)
    expect(holding).toHaveLength(1) // expected: one day file holds the entry
  })
})
```

import { type Entry, homeDay, sameImages } from '../lib/entry'
import { dayFilePath, parseDay, sameDayFile, serializeDay } from '../lib/markdown'
import { merge, parseTombstones, type Tombstones } from '../lib/merge'
import { parsePurged, purgedIds } from '../lib/purge'
import type { FileStore, LocalStore, SyncReport, SyncState } from './types'

/*
 * Backend-agnostic two-way sync between the local database and a FileStore.
 *
 * 1. Pull: read every day file whose rev changed since the last sync, plus the tombstones file.
 * 2. Merge with local entries by id (newest updatedAt wins, deletions via tombstones).
 * 3. Push: rewrite day files that have local changes, that changed after merging, or that are
 *    missing remotely (e.g. a brand-new, empty folder). Remove files for days with no entries left.
 *    An entry stays in the day file it was read from, even when this device's time zone puts it on another day.
 * 4. Save merged entries locally and clear their dirty flags.
 *
 * Entries edited or added by hand in the files are picked up. Removing an entry by hand is NOT
 * treated as a deletion (it is written back), because a stale copy from a slow sync app would
 * otherwise wipe entries; delete entries in the app instead.
 *
 * If anything throws, nothing is marked synced, so the next run simply retries.
 */

export const TOMBSTONES_PATH = '.meta/tombstones.json'
/** Ids of entries erased for good (see lib/purge.ts): other devices scrub their copy of these. */
export const PURGED_PATH = '.meta/purged.json'
const DAY_PATH_RE = /^(\d{4})\/((\d{4})-\d{2}-\d{2})\.md$/

export function dayFromPath(path: string): string | null {
  const m = path.match(DAY_PATH_RE)
  return m && m[1] === m[3] ? m[2] : null
}

/** In place of a file's rev: the next sync reads the file again, also when it has not changed. No storage gives this rev. */
const READ_AGAIN = 'read again'

export const emptySyncState = (): SyncState => ({ revs: {} })

/** No photos and no text (a damaged file can hold zero bytes): not something the app writes, so never an edit. */
const isBlank = (e: Entry) => !e.images?.length && !e.text.replaceAll('\0', '').trim()

/** Same content as far as the files and the UI are concerned; anything else must be saved locally. */
export const sameVersion = (a: Entry, b: Entry) =>
  a.updatedAt === b.updatedAt && a.deleted === b.deleted && a.text === b.text && sameImages(a, b) && !a.purged === !b.purged

function stableJson(t: Tombstones): string {
  const sorted: Tombstones = {}
  for (const k of Object.keys(t).sort()) sorted[k] = t[k]
  return `${JSON.stringify(sorted, null, 1)}\n`
}

/**
 * `onLostDay` is called (and awaited) before anything is written when a day file this device had synced is gone from
 * storage although its entries are still live, so it is about to be written back: other files may be gone with it.
 *
 * `onErased` is called (and awaited) before anything is written or saved, with the entries erased for good that still have
 * photos, here (also before: LocalStore.withEveryPhoto) or in a day file: afterwards nothing names those photos. If it throws, so does the sync.
 */
export async function syncOnce(
  local: LocalStore,
  store: FileStore,
  prev: SyncState,
  onLostDay?: () => Promise<void>,
  onErased?: (entries: Entry[]) => Promise<void>,
): Promise<{ state: SyncState; report: SyncReport }> {
  const report: SyncReport = { read: 0, written: 0, removed: 0, updatedLocally: 0 }
  const files = await store.list()
  const remote = new Map(files.map((f) => [f.path, f.rev]))
  const revs: Record<string, string> = {}

  const snapshot = await local.snapshot()
  const base = new Map(snapshot.map((e) => [e.id, e.updatedAt]))
  const localById = new Map(snapshot.map((e) => [e.id, e]))

  // 1. Pull
  let tombText: string | null = null
  let remoteTombs: Tombstones = {}
  if (remote.has(TOMBSTONES_PATH)) {
    tombText = await store.read(TOMBSTONES_PATH)
    report.read++
    remoteTombs = parseTombstones(tombText)
  }

  let purgedText: string | null = null
  let remotePurged: string[] = []
  if (remote.has(PURGED_PATH)) {
    purgedText = await store.read(PURGED_PATH)
    report.read++
    remotePurged = parsePurged(purgedText)
  }

  const pulled = new Map<string, string>() // day -> file text as read
  const seenIn = new Map<string, string>() // entry id -> the day file it was read from (the earliest, if in more than one)
  let remoteEntries: Entry[] = []
  for (const [path, rev] of remote) {
    const day = dayFromPath(path)
    if (!day) continue
    revs[path] = rev
    if (prev.revs[path] === rev) continue // unchanged since last sync: local copy is already up to date
    const text = await store.read(path)
    report.read++
    if (text === null) { delete revs[path]; continue }
    pulled.set(day, text)
    for (const r of parseDay(text, day)) {
      remoteEntries.push(r)
      const seen = seenIn.get(r.id)
      if (!seen || day < seen) seenIn.set(r.id, day)
    }
  }

  // An entry whose text is gone in the file is damage: as if it were missing there, so what this device has is written back. Not when the blank one is newer than what is here: then a device with that version puts its text back.
  // (Otherwise two devices would take turns writing the file.)
  remoteEntries = remoteEntries.filter((r) => {
    const l = localById.get(r.id)
    return !(l && !l.deleted && r.updatedAt <= l.updatedAt && isBlank(r))
  })

  // Edits made directly in a file (e.g. in Notepad) keep the old "updated" stamp in the id comment.
  // Same stamp + different text or images can only mean an outside edit, so give it a fresh stamp and let it win.
  // (Images count too: otherwise an image line removed by hand would be written back.)
  const stamp = Date.now()
  for (let i = 0; i < remoteEntries.length; i++) {
    const r = remoteEntries[i]
    const l = localById.get(r.id)
    if (l && !l.deleted && r.updatedAt === l.updatedAt && (r.text !== l.text || !sameImages(r, l))) {
      remoteEntries[i] = { ...r, updatedAt: Math.max(stamp, l.updatedAt + 1) }
    }
  }

  // 2. Merge. Entries erased for good (here or on another device) end up scrubbed, whatever version turns up.
  const purged = purgedIds(snapshot, remotePurged)
  const purgedSet = new Set(purged)
  const { entries: mergedById, tombstones } = merge(snapshot, remoteEntries, remoteTombs, purgedSet)
  // Those that still have photos, or used to have them: saving (step 4) also deletes old versions and what was remembered.
  const goingHere = await local.withEveryPhoto(snapshot.filter((e) => purgedSet.has(e.id) && !e.purged))
  const goingThere = remoteEntries.filter((r) => purgedSet.has(r.id)).map((r) => ({ ...r, fileDay: seenIn.get(r.id) }))
  const erased = [...goingHere, ...goingThere].filter((e) => e.images?.length)

  // Which day file each live entry belongs in. An entry's `day` is worked out in this device's time zone, so one written
  // late in the evening in another time zone is on another day here: it stays in the file it was read from (`fileDay`),
  // or two devices in different zones would move it back and forth for ever. An entry given a new time here (`prevDay`)
  // goes to its new day's file. Found in two files (an older version could leave that), the earlier one keeps it.
  const merged = mergedById.map((e) => {
    if (e.deleted) return e
    const home = e.prevDay ? e.day : seenIn.get(e.id) ?? homeDay(e)
    const fileDay = home === e.day ? undefined : home
    if (fileDay === e.fileDay) return e
    const placed: Entry = { ...e }
    if (fileDay) placed.fileDay = fileDay
    else delete placed.fileDay
    return placed
  })

  // 3. Push
  const liveByDay = new Map<string, Entry[]>()
  for (const e of merged) {
    if (e.deleted) continue
    const list = liveByDay.get(homeDay(e))
    if (list) list.push(e)
    else liveByDay.set(homeDay(e), [e])
  }
  const days = new Set<string>(pulled.keys())
  for (const e of snapshot) {
    if (!e.dirty) continue
    days.add(homeDay(e))
    // An entry given another time still sits in the day file it was last synced to: rewrite that file without it.
    if (e.prevDay) days.add(e.prevDay)
  }
  // An entry that turns out to be in another day's file now, or deleted, was in this device's file for it until now. If that
  // file did not change since, it was not read above and still holds the old copy: its text could be read there for good.
  for (const e of merged) {
    const l = localById.get(e.id)
    if (l && !l.deleted && (e.deleted || homeDay(e) !== homeDay(l))) days.add(homeDay(l))
  }
  let lostDay = false
  for (const d of liveByDay.keys()) {
    const path = dayFilePath(d)
    if (remote.has(path)) continue
    days.add(d)
    if (prev.revs[path]) lostDay = true
  }
  if (lostDay) await onLostDay?.()
  if (erased.length) await onErased?.(erased)

  for (const day of [...days].sort()) {
    const path = dayFilePath(day)
    const live = liveByDay.get(day) ?? []
    if (!live.length) {
      // Removed only when the app can tell it is finished with: a file that has text but no entry the app can read
      // (typed by hand without a time heading, say) is not the app's to delete, so it is left as it is.
      if (remote.has(path)) {
        const text = pulled.has(day) ? pulled.get(day)! : await store.read(path)
        if (text !== null && text.trim() && !parseDay(text, day).length) continue
        await store.remove(path)
        delete revs[path]
        report.removed++
      }
      continue
    }
    const content = serializeDay(day, live)
    const inStorage = pulled.get(day)
    // Not for other heading times only: devices in two time zones would take turns rewriting the file for ever.
    if (inStorage !== undefined && sameDayFile(inStorage, content)) continue
    revs[path] = await store.write(path, content)
    report.written++
  }

  const newTombText = stableJson(tombstones)
  if (Object.keys(tombstones).length && newTombText !== tombText) {
    await store.write(TOMBSTONES_PATH, newTombText)
    report.written++
  }

  // Ids only, never text. Written only when the list grew, and never shortened (like the tombstones).
  const newPurgedText = `${JSON.stringify(purged, null, 1)}\n`
  if (purged.length && newPurgedText !== purgedText) {
    await store.write(PURGED_PATH, newPurgedText)
    report.written++
  }

  // 4. Save locally
  const updates: Entry[] = []
  for (const e of merged) {
    const l = localById.get(e.id)
    const changed = !l || !sameVersion(l, e)
    if (changed) report.updatedLocally++
    // Also saved when only its file changed (`fileDay` is local bookkeeping, so that is not counted as an update).
    if (changed || l.dirty || l.fileDay !== e.fileDay) {
      const synced: Entry = { ...e, dirty: 0 }
      delete synced.prevDay // the old day's file was rewritten above
      updates.push(synced)
    }
  }
  const skipped = new Set(updates.length ? await local.apply(updates, base) : [])
  // Changed here meanwhile, so this device does not know which file the entry is in now. If the next sync puts it in another
  // one, or deletes it, the copy in this one must go.
  for (const e of updates) {
    const path = dayFilePath(homeDay(e))
    if (skipped.has(e.id) && !e.deleted && revs[path]) revs[path] = READ_AGAIN
  }

  return { state: { revs }, report }
}

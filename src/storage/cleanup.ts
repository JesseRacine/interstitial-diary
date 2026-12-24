import { type Entry, type ImageRef, entryImages } from '../lib/entry'
import { imagePath, thumbPath } from '../lib/images'
import { RequestTimeoutError } from './backends/timeout'
import { otherYears } from './originals'
import { type FileStore, supportsBlobRemoval } from './types'

/*
 * The only place image files are ever deleted. Backend-agnostic, like attachments.ts. Two ways in:
 * 1. "Remove photos of deleted entries", on the device where the user asks and confirms.
 * 2. For entries that were erased for good ("Delete permanently"), here or on another device: `erasePhotos`, below.
 *
 * The rules for the first, every one of them there to avoid losing a photo:
 *
 * - A photo is a candidate only if a DELETED entry this device knows about uses it and NO live entry uses it (anywhere,
 *   in any year). An image the app has never seen referenced (e.g. uploaded by another device whose day file hasn't
 *   arrived yet) is never touched, because nothing here names it.
 * - Only that exact photo is touched: `<year>/images/<hash>.<ext>` and `.thumbs/<hash>.webp`. Not only in the deleted
 *   entries' own years: a file can be left in the folder of a year its entry was in before (`inEveryYear`). Names and years
 *   are checked against the same patterns the file parser accepts before a path is built.
 * - Nothing is decided from a stale view: `removeUnusedImages` works from the entries as they are NOW and only removes
 *   photos the user was shown (`approved`) that are still unused.
 * - If a file in storage can't be removed, the photo's copy on this device is kept too, and it is reported.
 * - Paths that were removed are forgotten from `confirmed` (the per-storage list of paths known to exist), so a photo
 *   attached again later is written to storage again instead of being assumed to be there.
 * - The copy on this device is removed in one database transaction that re-checks the live entries (`removeLocal`).
 */

const SAFE_HASH = /^[0-9a-f]{8,64}$/
const SAFE_EXT = /^[a-z0-9]{1,5}$/
const SAFE_YEAR = /^\d{4}$/

/** What this device holds locally for a photo. */
export interface CleanupLocal {
  snapshot(): Promise<Entry[]> // all entries, including deleted ones
  localSizes(hash: string): Promise<{ original: number; thumb: number }> // 0 when this device doesn't have it
  /**
   * Remove these photos' original and thumbnail from this device, atomically skipping any that a live entry uses at
   * that moment. Returns the hashes actually removed.
   */
  removeLocal(hashes: string[]): Promise<string[]>
}

export interface UnusedImage {
  hash: string
  paths: string[] // original paths implied by the deleted entries that used it, plus its thumbnail path
}

/**
 * Photos used only by deleted entries, from the entries this device knows: sorted by hash, each with the storage paths
 * to look at. Pure. A photo any live entry uses is never listed, whatever year or extension.
 */
export function unusedImages(entries: readonly Entry[]): UnusedImage[] {
  const live = new Set<string>()
  for (const e of entries) if (!e.deleted) for (const i of entryImages(e)) live.add(i.hash)

  const found = new Map<string, Set<string>>()
  for (const e of entries) {
    if (!e.deleted) continue
    for (const i of entryImages(e)) {
      if (live.has(i.hash)) continue
      const year = e.day.slice(0, 4)
      if (!SAFE_HASH.test(i.hash) || !SAFE_EXT.test(i.ext) || !SAFE_YEAR.test(year)) continue // can't be a file we wrote
      const paths = found.get(i.hash) ?? new Set<string>([thumbPath(i.hash)])
      paths.add(imagePath(e.day, i))
      found.set(i.hash, paths)
    }
  }
  return [...found].sort(([a], [b]) => a.localeCompare(b)).map(([hash, paths]) => ({ hash, paths: [...paths].sort() }))
}

/**
 * Adds to a photo's paths the same file in every other year folder where it may have been left: an entry that moved to
 * another year leaves its photo's file in the old one, and then no entry names that path any more. The years are those the
 * photo viewer looks in too (`otherYears`). Only for photos that may be removed everywhere: no entry uses them.
 */
function inEveryYear(entries: readonly Entry[]): (paths: readonly string[]) => string[] {
  const thisYear = new Date().getFullYear()
  const known = new Map<string, string[]>() // the same for every photo of a year, and it goes through all entries
  return (paths) => {
    const all = new Set(paths)
    for (const path of paths) {
      const [, year, file] = /^(\d{4})(\/images\/.+)$/.exec(path) ?? []
      if (!year) continue // the thumbnail
      let others = known.get(year)
      if (!others) known.set(year, (others = otherYears(entries, '', `${year}-01-01`, thisYear).filter((y) => SAFE_YEAR.test(y))))
      for (const y of others) all.add(y + file)
    }
    return [...all]
  }
}

export interface CleanupPlan {
  hashes: string[] // the photos that have something to remove (what the user approves)
  storageBytes: number // files found in storage (originals and thumbnails)
  storageFiles: number
  localBytes: number // originals and thumbnails on this device
  storageRemovable: boolean // false when a storage is connected that can't delete files: only this device is cleaned
}

/** Look at what could be removed and how much space it frees. Changes nothing. */
export async function planCleanup(local: CleanupLocal, store: FileStore | null): Promise<CleanupPlan> {
  const storage = store && supportsBlobRemoval(store) ? store : null
  const plan: CleanupPlan = { hashes: [], storageBytes: 0, storageFiles: 0, localBytes: 0, storageRemovable: !store || !!storage }
  const entries = await local.snapshot()
  const everywhere = inEveryYear(entries)
  for (const img of unusedImages(entries)) {
    let found = false
    if (storage) {
      for (const path of everywhere(img.paths)) {
        const there = await storage.hasBlob(path)
        if (!there) continue
        found = true
        plan.storageFiles++
        plan.storageBytes += there.size
      }
    }
    const sizes = await local.localSizes(img.hash)
    if (sizes.original || sizes.thumb) {
      found = true
      plan.localBytes += sizes.original + sizes.thumb
    }
    if (found) plan.hashes.push(img.hash)
  }
  return plan
}

export interface CleanupResult {
  removed: number // photos taken off this device and out of storage
  files: number // files deleted from storage
  freedBytes: number
  errors: string[] // photos left as they were (and why)
  confirmed: Set<string> // the updated list of paths known to be in storage
}

/**
 * Remove the approved photos, working from the entries as they are now. A photo someone started using since the plan was
 * made is skipped. Never throws for a single file: it is reported and left alone. `confirmed` is the per-storage list of
 * paths known to exist (see attachments.ts); removed paths are taken out of the returned copy.
 */
export async function removeUnusedImages(
  local: CleanupLocal,
  store: FileStore | null,
  approved: ReadonlySet<string>,
  confirmed: ReadonlySet<string>,
): Promise<CleanupResult> {
  const storage = store && supportsBlobRemoval(store) ? store : null
  const result: CleanupResult = { removed: 0, files: 0, freedBytes: 0, errors: [], confirmed: new Set(confirmed) }
  const done: string[] = [] // photos whose storage files are gone (or that have none): safe to drop locally

  const entries = await local.snapshot()
  const everywhere = inEveryYear(entries)
  for (const img of unusedImages(entries)) {
    if (!approved.has(img.hash)) continue
    let ok = true
    if (storage) {
      for (const path of everywhere(img.paths)) {
        try {
          const there = await storage.hasBlob(path)
          if (there) {
            await storage.removeBlob(path)
            result.files++
            result.freedBytes += there.size
          }
          result.confirmed.delete(path) // gone (or never there): don't assume it exists any more
        } catch (e) {
          ok = false
          result.errors.push(`${path}: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    }
    if (ok) done.push(img.hash)
  }

  if (done.length) {
    const sizes = new Map<string, number>()
    for (const h of done) {
      const s = await local.localSizes(h)
      sizes.set(h, s.original + s.thumb)
    }
    // Re-checks the live entries atomically. A photo skipped here was picked up by an entry since the snapshot: its copy
    // on this device is kept, and the next sync writes its files back to storage (their paths are no longer confirmed).
    const removed = await local.removeLocal(done)
    for (const h of removed) result.freedBytes += sizes.get(h) ?? 0
    result.removed = removed.length
  }
  return result
}

/*
 * Photos of entries erased for good. Once an entry is scrubbed nothing names its photos, so they are written down first
 * (`noteErased`, before the scrubbed entry is saved) and removed afterwards (`erasePhotos`). What fails stays on the list, and
 * every sync goes on with it until it is empty.
 * - On the device that erases: manager.ts `purgeDeleted`, which tries to remove them right away.
 * - On every other device: the sync that hears of it, after its text, when every entry that just arrived is known. It may
 *   hold photos the erasing device never heard of (added offline, or uploaded by a sync that broke off).
 */

/** What erasing needs from this device. The list belongs to one storage module (its paths are there). */
export interface EraseLocal {
  pending(): Promise<UnusedImage[]>
  savePending(list: UnusedImage[]): Promise<void>
  draft(): ReadonlySet<string> | Promise<ReadonlySet<string>> // photos on the unsaved new entry, and of old versions of entries
  /** Like CleanupLocal.removeLocal, but also skips photos of deleted entries that can still be restored, and the draft's. */
  removeLocal(hashes: string[]): Promise<string[]>
}

/** Remember the photos of these entries (as they were before they were scrubbed) for `erasePhotos`. */
export async function noteErased(local: EraseLocal, entries: readonly Entry[]): Promise<void> {
  const found = new Map((await local.pending()).map((p) => [p.hash, new Set(p.paths)]))
  const add = (day: string, i: ImageRef) => {
    if (!SAFE_HASH.test(i.hash) || !SAFE_EXT.test(i.ext) || !SAFE_YEAR.test(day.slice(0, 4))) return // can't be a file we wrote
    const paths = found.get(i.hash) ?? new Set([thumbPath(i.hash)])
    found.set(i.hash, paths.add(imagePath(day, i)))
  }
  for (const e of entries) {
    for (const i of entryImages(e)) for (const day of [e.day, e.fileDay, e.prevDay]) if (day) add(day, i)
  }
  await local.savePending([...found].map(([hash, paths]) => ({ hash, paths: [...paths] })))
}

export interface EraseReport {
  removed: number // photos taken off this device
  left: number // photos storage did not let go of: the next sync tries again
  errors: string[] // why
}

/**
 * Remove the photos on the list from storage and from this device. One that an entry uses now (live, or deleted but
 * restorable) stays and leaves the list; one on the unsaved new entry stays on the list until that is saved or dropped.
 * `entries`: all entries after the text sync. Never throws for a single file. Returns the updated confirmed paths.
 */
export async function erasePhotos(
  local: EraseLocal,
  entries: () => Promise<readonly Entry[]>,
  store: FileStore,
  confirmed: ReadonlySet<string>,
): Promise<{ confirmed: Set<string>; report: EraseReport }> {
  const next = new Set(confirmed)
  const report: EraseReport = { removed: 0, left: 0, errors: [] }
  const pending = await local.pending()
  if (!pending.length) return { confirmed: next, report }

  const used = new Set<string>()
  const all = await entries()
  const everywhere = inEveryYear(all)
  for (const e of all) if (!e.purged) for (const i of entryImages(e)) used.add(i.hash)
  const draft = await local.draft()
  const storage = supportsBlobRemoval(store) ? store : null
  const wait: UnusedImage[] = []
  const gone: UnusedImage[] = [] // out of storage: safe to drop here
  let stalled = false
  for (const p of pending) {
    if (used.has(p.hash)) continue
    if (draft.has(p.hash)) { wait.push(p); continue }
    if (stalled) { wait.push(p); report.left++; continue }
    try {
      for (const path of storage ? everywhere(p.paths) : []) {
        if (await storage!.hasBlob(path)) await storage!.removeBlob(path)
        next.delete(path)
      }
      gone.push(p)
    } catch (e) {
      wait.push(p)
      report.left++
      report.errors.push(`${p.paths[0]}: ${e instanceof Error ? e.message : String(e)}`)
      stalled = e instanceof RequestTimeoutError // trying the rest would only wait for each of them
    }
  }
  if (gone.length) {
    const removed = new Set(await local.removeLocal(gone.map((p) => p.hash)))
    report.removed = removed.size
    wait.push(...gone.filter((p) => !removed.has(p.hash))) // picked up by an entry or the draft just now: looked at again next time
  }
  await local.savePending(wait)
  return { confirmed: next, report }
}

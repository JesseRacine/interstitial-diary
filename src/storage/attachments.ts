import { type Entry, type ImageRef, entryImages, homeDay } from '../lib/entry'
import type { Thumbnailer } from '../lib/imageClient'
import { formatBytes, imagePath, isDisplayable, thumbPath } from '../lib/images'
import { RequestTimeoutError } from './backends/timeout'
import type { EraseLocal } from './cleanup'
import { BlobCollisionError, type BlobStore } from './types'

/*
 * Image passes, backend-agnostic like sync.ts. They run in their own try/catch around syncOnce (see manager.ts), so an
 * image problem never blocks or fails the text sync.
 *
 * pushImages runs AFTER syncOnce: a photo can take minutes, and the text must not wait for it (see syncAll.ts).
 * An original is written once per year folder that has a live entry using it (<year>/images/<hash>.<ext>), plus its
 * thumbnail (.thumbs/<hash>.webp). Paths confirmed to exist are remembered per storage module (`confirmed`), so a
 * sync with nothing new does no file access at all.
 *
 * Image files are never deleted here, not even when the entry using them is deleted (see cleanup.ts).
 */

/** What the image passes need from the local database. */
export interface ImageLocal {
  snapshot(): Promise<Entry[]>
  original(hash: string): Promise<Blob | null> // the full original, if this device has it
  thumb(hash: string): Promise<Blob | null>
  markOnRemote(hash: string): Promise<void> // the storage module now has the original
  unsaved(): Promise<string[]> // hashes of local originals not marked as in storage (yet, or any more)
  forgetStored(): Promise<void> // files vanished from storage: clear the saved list of confirmed paths and every mark
  saveThumb(hash: string, blob: Blob, w: number, h: number): Promise<void> // w/h: the original's size, 0 if unknown
  thumbnail: Thumbnailer // makes a thumbnail from an original (the worker in the app)
  erase: EraseLocal // photos of entries erased for good on another device
}

export interface PushReport {
  written: number // files written this run
  pending: number // files still to write (failed this run; retried next sync)
  errors: string[]
  stalled?: true // the storage stopped answering, so the rest was left for the next sync (the caller retries soon)
}

interface Job {
  path: string
  hash: string
  kind: 'original' | 'thumb'
}

/**
 * Every file storage should have, for images this device holds, in a stable order: photo by photo, each followed by its
 * thumbnail. The app can be closed at any point, and another device calls a photo without a thumbnail missing. The photo
 * goes first, because a thumbnail alone would hide that the photo never came.
 */
async function wantedFiles(local: ImageLocal, erased?: ReadonlySet<string>): Promise<Job[]> {
  const years = new Map<string, Set<string>>() // `${hash}.${ext}` -> years
  for (const e of await local.snapshot()) {
    if (e.deleted || erased?.has(e.id)) continue
    for (const img of entryImages(e)) {
      const key = `${img.hash}.${img.ext}`
      const set = years.get(key) ?? new Set<string>()
      set.add(homeDay(e).slice(0, 4)) // the year folder of the day file that refers to it
      years.set(key, set)
    }
  }
  const jobs: Job[] = []
  for (const [key, ys] of [...years].sort()) {
    const [hash, ext] = key.split('.')
    for (const y of [...ys].sort()) jobs.push({ path: imagePath(`${y}-01-01`, { hash, ext }), hash, kind: 'original' })
    jobs.push({ path: thumbPath(hash), hash, kind: 'thumb' })
  }
  return jobs
}

/**
 * Whether a thumbnail could not be written because there is one already. Two devices can make different ones of the same photo,
 * and either will do. An empty file is none: the folder module can leave one behind when the app is closed while writing.
 */
const hasOtherThumb = (e: unknown) => e instanceof BlobCollisionError && e.existing > 0

/**
 * Write missing images to storage, one file at a time. A failure is counted and retried on the next sync; it never
 * throws for a single file. Returns the updated set of confirmed paths (save it per storage module).
 *
 * An original without the "in storage" mark is always looked for, also when its paths were confirmed before: the mark is
 * taken away when its file turned out to be gone (see `isStored` in originals.ts).
 *
 * `erased` tells which entries were erased for good on another device (this one may not know yet): their photos are not
 * sent. Only asked when there is something to send; if it can't be answered, this throws and sends nothing.
 */
export async function pushImages(
  local: ImageLocal,
  store: BlobStore,
  confirmed: ReadonlySet<string>,
  onProgress?: (text: string) => void,
  erased?: () => Promise<ReadonlySet<string>>,
): Promise<{ confirmed: Set<string>; report: PushReport }> {
  const done = new Set(confirmed)
  const report: PushReport = { written: 0, pending: 0, errors: [] }
  const unsaved = new Set(await local.unsaved()) // read once: a mark taken away during this run is for the next one
  let wanted = await wantedFiles(local)
  for (const j of wanted) if (unsaved.has(j.hash)) done.delete(j.path)
  if (erased && wanted.some((j) => !done.has(j.path))) wanted = await wantedFiles(local, await erased())
  const jobs = wanted.filter((j) => !done.has(j.path))
  const originalFailed = new Set<string>()

  for (const [i, job] of jobs.entries()) {
    const blob = job.kind === 'original' ? await local.original(job.hash) : await local.thumb(job.hash)
    if (!blob) continue // not on this device (e.g. added elsewhere, or a format without a thumbnail): nothing to push
    onProgress?.(`Sending photo file ${i + 1} of ${jobs.length} (${formatBytes(blob.size)})`)
    try {
      const there = await store.hasBlob(job.path)
      if (there) {
        if (there.size !== blob.size) throw new BlobCollisionError(job.path, there.size, blob.size)
      } else {
        await store.writeBlob(job.path, blob)
        report.written++
      }
      done.add(job.path)
    } catch (e) {
      if (job.kind === 'thumb' && hasOtherThumb(e)) {
        done.add(job.path)
        continue
      }
      if (job.kind === 'original') originalFailed.add(job.hash)
      report.pending++
      report.errors.push(e instanceof Error ? e.message : String(e))
      if (e instanceof RequestTimeoutError) {
        // The connection has stalled: trying the rest would only wait for each of them. Leave them for the next sync, so
        // text written meanwhile (which waits for this run to end) is not held up any longer.
        report.pending += jobs.length - i - 1
        report.stalled = true
        break
      }
    }
  }

  // An original counts as safely stored once every year copy it needs is there. Every unmarked one was looked for above
  // (also one attached again after the cache dropped it), so the "waiting" count always gets back to 0.
  const paths = new Map<string, string[]>() // hash -> its original paths
  for (const j of wanted) if (j.kind === 'original') paths.set(j.hash, [...(paths.get(j.hash) ?? []), j.path])
  const check = new Set(jobs.filter((j) => j.kind === 'original').map((j) => j.hash))
  for (const hash of check) {
    const need = paths.get(hash)
    if (!need || originalFailed.has(hash) || !need.every((p) => done.has(p))) continue
    if (await local.original(hash)) await local.markOnRemote(hash)
  }
  return { confirmed: done, report }
}

/**
 * How many photos are waiting to be saved: originals this device holds that storage doesn't have yet (`notOnRemote`)
 * and that a live entry uses. Photos of deleted entries or discarded drafts never count, so the number always reaches
 * 0 after a good sync. Each photo counts once, however many entries use it.
 */
export function imagesWaiting(entries: readonly Entry[], notOnRemote: ReadonlySet<string>): number {
  if (!notOnRemote.size) return 0
  const waiting = new Set<string>()
  for (const e of entries) {
    if (e.deleted) continue
    for (const img of entryImages(e)) if (notOnRemote.has(img.hash)) waiting.add(img.hash)
  }
  return waiting.size
}

export interface PullReport {
  fetched: number // thumbnails downloaded from storage
  rebuilt: number // thumbnails made again from an original on this device
  missing: string[] // hashes of shown-type images with no thumbnail anywhere yet (e.g. the other device hasn't synced)
  failed: number // reads/writes that failed this run (retried next sync)
  errors: string[]
}

/**
 * Runs AFTER syncOnce, so entries that just arrived from another device are included. For every image a live entry
 * uses that has no thumbnail on this device:
 * 1. download `.thumbs/<hash>.webp` from storage (small, so done eagerly);
 * 2. otherwise, if this device has the original, make the thumbnail again and write it back to storage;
 * 3. otherwise report it as missing (shown as "not synced yet"); it is tried again next sync.
 * Originals are never downloaded here; the photo viewer fetches them when opened. Formats the app can't show (HEIC,
 * AVIF) never have thumbnails and are skipped. Never deletes anything.
 */
export async function pullImages(
  local: ImageLocal,
  store: BlobStore,
  confirmed: ReadonlySet<string>,
): Promise<{ confirmed: Set<string>; report: PullReport }> {
  const done = new Set(confirmed)
  const report: PullReport = { fetched: 0, rebuilt: 0, missing: [], failed: 0, errors: [] }
  const fail = (e: unknown) => {
    report.failed++
    report.errors.push(e instanceof Error ? e.message : String(e))
  }

  const refs = new Map<string, ImageRef>()
  for (const e of await local.snapshot()) {
    if (e.deleted) continue
    for (const img of entryImages(e)) {
      const seen = refs.get(img.hash)
      if (!seen || (!seen.w && img.w)) refs.set(img.hash, img) // prefer a reference that knows the size
    }
  }

  for (const [hash, ref] of [...refs].sort(([a], [b]) => a.localeCompare(b))) {
    if (!isDisplayable(ref)) continue
    if (await local.thumb(hash)) continue
    const path = thumbPath(hash)

    let remote: Blob | null
    try {
      remote = await store.readBlob(path)
    } catch (e) {
      fail(e)
      continue
    }
    if (remote) {
      await local.saveThumb(hash, remote, ref.w, ref.h)
      done.add(path)
      report.fetched++
      continue
    }

    const original = await local.original(hash)
    const t = original ? await local.thumbnail(original) : null
    if (!t) {
      report.missing.push(hash)
      continue
    }
    await local.saveThumb(hash, t.thumb, t.w, t.h)
    report.rebuilt++
    try {
      await store.writeBlob(path, t.thumb)
      done.add(path)
    } catch (e) {
      if (hasOtherThumb(e)) done.add(path) // another device was first
      else fail(e) // the local thumbnail is kept; pushImages writes it on a later sync
    }
  }
  return { confirmed: done, report }
}

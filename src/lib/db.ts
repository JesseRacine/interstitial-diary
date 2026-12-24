import Dexie, { type Table } from 'dexie'
import { type CachedOriginal, ORIGINALS_CACHE_BYTES, chooseEvictions, limitBytes, normalizeLimit } from '../storage/originals'
import { draftPhotoHashes } from './draft'
import { type Entry, type ImageRef, dayKey, extractTags, homeDay, makeEntry, replaceTag, sameImages, withDerived } from './entry'
import { renameEventInText } from './events'
import { renameInNewNotes } from './newNotes'
import { noteOf, noteText } from './notes'
import { type EditBase, type OpenEdit, editPhotoHashes, keepErased } from './openEdits'
import { scrubEntry } from './purge'
import { isAllowedTime, retimeEntry, retimedCreatedAt } from './retime'
import { type TrackingState, setTrackingState } from './tracking'
import { type OldVersion, SECOND_LOOK_MS, expiredBefore, oldVersion, withOldPhotos, worthKeeping } from './versions'

export interface Meta {
  key: string
  value: unknown
}

/** A rebuildable thumbnail (about 512 px wide, WebP). */
export interface ThumbRow {
  hash: string
  blob: Blob
  w: number // size of the ORIGINAL after EXIF rotation (the thumbnail's own size is in the blob)
  h: number
}

/**
 * The full original of an attached image, byte for byte. Saved when the image is attached, before the entry is saved,
 * so a lost edit can only lose the reference, never the photo.
 */
export interface BlobRow {
  hash: string
  blob: Blob
  mime: string
  size: number
  onRemote: 0 | 1 // the active storage module confirmed it has the file
  addedAt: number
  usedAt?: number // last opened full size; with addedAt, decides which cached originals go first
}

class DiaryDB extends Dexie {
  entries!: Table<Entry, string>
  meta!: Table<Meta, string>
  thumbs!: Table<ThumbRow, string>
  blobs!: Table<BlobRow, string>
  versions!: Table<OldVersion, string>

  constructor() {
    super('interstitial-diary')
    this.version(1).stores({
      entries: 'id, createdAt, day, *tags, dirty',
      meta: 'key',
    })
    // v2: images. Entries need no migration: a missing `images` field means no images.
    this.version(2).stores({
      thumbs: 'hash',
      blobs: 'hash, onRemote',
    })
    // v3: people (@name) and places (~name) are tags too. Recalculate the derived tags of the entries already here.
    // Only `tags` changes: dirty and updatedAt stay, because the text is the same and nothing needs to sync.
    this.version(3)
      .stores({})
      .upgrade((tx) =>
        tx
          .table<Entry, string>('entries')
          .toCollection()
          .modify((e) => {
            e.tags = extractTags(e.text)
          }),
      )
    // v4: old versions of entries (versions.ts).
    this.version(4).stores({ versions: 'key, entryId, replacedAt' })
  }
}

export const db = new DiaryDB()

const nextStamp = (prev: number) => Math.max(Date.now(), prev + 1)

/**
 * An entry with new text and/or images, marked for sync: every edit that does not change the time goes through here (a
 * time edit: retimeEntry). `day` is recalculated in the time zone this device is in now, which can be another day than
 * when it was saved, so the day file it is in is kept as `fileDay` (withDerived drops it when it is just `day`); else the
 * old file would keep a stale copy. Not after a time edit that has not synced: that entry goes to the file of its `day`,
 * and `prevDay` already names the old file (storage/sync.ts).
 */
const editEntry = (e: Entry, changes: Partial<Pick<Entry, 'text' | 'images'>>): Entry =>
  withDerived({ ...e, ...changes, fileDay: e.prevDay ? undefined : homeDay(e), updatedAt: nextStamp(e.updatedAt), dirty: 1 })

// Everything below that changes an entry reads and writes it in one transaction: a sync (applySynced) that lands in between
// would have its version overwritten without anyone knowing. (updateEntry relies on saveEdit's transaction.)

/** A photo an entry used to have, and a day the entry was on then (the photo's file is in the folder of its year). */
interface PastPhoto {
  image: ImageRef
  day: string
}

/** In `meta`, on this device only: the photos (PastPhoto[]) that were taken out of the entry, until it is erased for good. */
const pastPhotosKey = (id: string) => `had:${id}`

/**
 * Remember the photos of `old` that are not among `left`. Taking a photo out keeps its file in storage, and then nothing
 * names it any more: "Delete permanently" of the entry must still find it (withEveryPhoto). It does not count as a use of
 * the photo. Call it in the transaction that changes the entry.
 */
async function rememberTakenOut(old: Entry, left: readonly ImageRef[] = []): Promise<void> {
  const stays = new Set(left.map((i) => i.hash))
  const gone = (old.images ?? []).filter((i) => !stays.has(i.hash))
  if (!gone.length) return
  const past = await getMeta<PastPhoto[]>(pastPhotosKey(old.id), [])
  for (const image of gone) {
    for (const day of [old.day, old.fileDay, old.prevDay]) {
      const known = (p: PastPhoto) => p.image.hash === image.hash && p.image.ext === image.ext && p.day.slice(0, 4) === day?.slice(0, 4)
      if (day && !past.some(known)) past.push({ image, day })
    }
  }
  await setMeta(pastPhotosKey(old.id), past)
}

/**
 * Text is required; images are optional. `at` (catch-up, see catchUp.ts) writes the entry at an earlier time instead of
 * now; a time in the future (or not a time) saves nothing. Such an entry's `updatedAt` is still now: it was written now.
 */
export async function addEntry(text: string, images: ImageRef[] = [], at?: number): Promise<Entry | null> {
  const t = text.trim()
  if (!t) return null
  const now = Date.now()
  if (at !== undefined && !isAllowedTime(at, now)) return null
  const e = at === undefined ? makeEntry(t, now, undefined, images) : { ...makeEntry(t, at, undefined, images), updatedAt: now }
  await db.entries.add(e)
  return e
}

export async function updateEntryText(id: string, text: string): Promise<void> {
  return db.transaction('rw', db.entries, async () => {
    const e = await db.entries.get(id)
    if (!e) return
    await db.entries.put(editEntry(e, { text: text.trim() }))
  })
}

/**
 * Save an edit of text, images and (optionally) time together (one updatedAt bump). Text is required: an empty text
 * leaves the entry as it was. `pickedTime` is the time the person chose (ms, to the minute); it may move the entry to
 * another day (see retime.ts) but never into the future, and a refused time saves nothing at all. Returns whether
 * anything changed.
 */
export async function updateEntry(id: string, text: string, images: ImageRef[], pickedTime?: number): Promise<boolean> {
  const t = text.trim()
  const e = await db.entries.get(id)
  if (!e || !t) return false
  const createdAt = pickedTime === undefined ? e.createdAt : retimedCreatedAt(e.createdAt, pickedTime)
  const retimed = createdAt !== e.createdAt
  if (retimed && !isAllowedTime(createdAt, Date.now())) return false
  if (!retimed && t === e.text && sameImages(e, { images })) return false
  const changes = { text: t, images }
  await rememberTakenOut(e, images)
  await db.entries.put(retimed ? retimeEntry({ ...e, ...changes }, createdAt, nextStamp(e.updatedAt)) : editEntry(e, changes))
  return true
}

/** The entry that an edit box was for is not there any more (saveEdit, saveNote). */
export const GONE = Symbol('gone')

/**
 * Save an edit box. `base` is the entry as it was when the box opened. If the entry was changed since (by a sync, or in
 * another window), nothing is written and the newer version is returned, to show to the person. To save over it anyway,
 * call this again with that version as `base`, so a version newer still stops it again. Null when it is done: saved, or
 * nothing to save. GONE when the entry was deleted meanwhile: nothing is written, so the caller must keep the text. A box
 * in which nothing was changed never undoes the newer version. `time` is the picked time, as in updateEntry; leave it out
 * to keep the time of `base`.
 */
export async function saveEdit(base: EditBase, edit: { text: string; images: ImageRef[]; time?: number }): Promise<Entry | typeof GONE | null> {
  type Content = Pick<Entry, 'text' | 'images' | 'createdAt'>
  const same = (a: Content, b: Content) => a.text === b.text && a.createdAt === b.createdAt && sameImages(a, b)
  const mine: Content = {
    text: edit.text.trim(),
    images: edit.images,
    createdAt: edit.time === undefined ? base.createdAt : retimedCreatedAt(base.createdAt, edit.time),
  }
  // One transaction: a sync cannot put a newer version in between the check and the save.
  return db.transaction('rw', db.entries, db.meta, async () => {
    const now = await db.entries.get(base.id)
    if (same(mine, base)) return null
    if (!now || now.deleted) return GONE
    if (same(mine, now)) return null
    if (!same(now, base)) return now
    await updateEntry(base.id, mine.text, edit.images, mine.createdAt)
    return null
  })
}

/**
 * saveEdit for a note's box (lib/notes.ts), which holds only the fact: `base` is the fact as it was when the box opened,
 * and a newer fact is returned. The note stays with the person or place it is about now, also when that was renamed. GONE
 * also when the entry is no longer a note.
 */
export async function saveNote(id: string, base: string, note: string): Promise<string | typeof GONE | null> {
  const mine = note.trim()
  return db.transaction('rw', db.entries, async () => {
    const e = await db.entries.get(id)
    const now = e && !e.deleted ? noteOf(e.text) : null
    if (mine === base) return null
    if (!now) return GONE
    if (mine === now.note) return null
    if (now.note !== base) return now.note
    await updateEntryText(id, noteText(now.key, mine))
    return null
  })
}

/**
 * An unfinished edit whose entry is gone, as a new entry with its photos, at the time that was picked or else the time of
 * the old entry. Null (nothing written) when the text is empty.
 */
export async function saveEditAsNew(edit: OpenEdit): Promise<Entry | null> {
  const at = edit.time !== null && isAllowedTime(edit.time, Date.now()) ? edit.time : edit.base.createdAt
  return addEntry(edit.text, edit.photos, Math.min(at, Date.now()))
}

/** Replace an entry's images (add, remove or reorder). */
export async function setEntryImages(id: string, images: ImageRef[]): Promise<void> {
  return db.transaction('rw', db.entries, db.meta, async () => {
    const e = await db.entries.get(id)
    if (!e) return
    await rememberTakenOut(e, images)
    await db.entries.put(editEntry(e, { images }))
  })
}

/** Soft delete: kept as a tombstone so the deletion can sync to other devices. Its images are kept too. */
export async function deleteEntry(id: string): Promise<void> {
  return db.transaction('rw', db.entries, async () => {
    const e = await db.entries.get(id)
    if (!e) return
    await db.entries.put({ ...e, deleted: 1, updatedAt: nextStamp(e.updatedAt), dirty: 1 })
  })
}

/**
 * Bring a deleted entry back. The newer updatedAt beats its tombstone, so it comes back on every device. False when
 * there is nothing to restore (not deleted, or already erased for good).
 */
export async function restoreEntry(id: string): Promise<boolean> {
  return db.transaction('rw', db.entries, async () => {
    const e = await db.entries.get(id)
    if (!e || !e.deleted || e.purged) return false
    await db.entries.put({ ...e, deleted: 0, updatedAt: nextStamp(e.updatedAt), dirty: 1 })
    return true
  })
}

/**
 * Save what a sync brought in. An entry that was changed here since the sync began (`base`: id -> updatedAt then) is left
 * alone. A version whose text or photos are replaced is kept as an old version, in the same transaction; an entry that was
 * erased for good takes its old versions with it. Changes to it that were never sent are kept aside first (keepErased), and
 * photos still wanted for that, or by an unfinished edit, count as not in storage: the other device removed them there.
 * Photos the new version does not have are remembered (rememberTakenOut), until the entry is erased.
 * Returns the ids that were left alone.
 */
export async function applySynced(updates: Entry[], base: ReadonlyMap<string, number>): Promise<string[]> {
  return db.transaction('rw', db.entries, db.versions, db.blobs, db.thumbs, db.meta, async () => {
    const current = await db.entries.bulkGet(updates.map((u) => u.id))
    const now = Date.now()
    const put: Entry[] = []
    const kept: OldVersion[] = []
    const skipped: string[] = []
    const replaced: [Entry, Entry][] = []
    updates.forEach((u, i) => {
      const old = current[i]
      if (old?.updatedAt !== base.get(u.id)) {
        skipped.push(u.id)
        return
      }
      put.push(u)
      if (old && !u.purged) replaced.push([old, u])
      if (old && worthKeeping(old, u)) kept.push(oldVersion(old, 'sync', now))
      if (u.purged && old && !old.purged && !old.deleted && old.dirty) keepErased(old)
    })
    for (const [old, u] of replaced) await rememberTakenOut(old, u.images)
    await db.versions.bulkPut(kept)
    await db.entries.bulkPut(put)
    const erased = put.filter((e) => e.purged).map((e) => e.id)
    if (erased.length) {
      await db.blobs.where('hash').anyOf(editPhotoHashes()).modify({ onRemote: 0 })
      await dropVersions(await db.versions.where('entryId').anyOf(erased).toArray())
      await db.meta.bulkDelete(erased.map(pastPhotosKey))
    }
    return skipped
  })
}

/** Delete these old versions, and their photos from this device unless something else uses them. */
async function dropVersions(rows: OldVersion[]): Promise<void> {
  if (!rows.length) return
  await db.transaction('rw', db.entries, db.versions, db.blobs, db.thumbs, db.meta, async () => {
    // Remembered when they were replaced, but not by an app from before that was done.
    const entries = await db.entries.bulkGet(rows.map((v) => v.entryId))
    for (const [n, e] of entries.entries()) if (e && !e.purged) await rememberTakenOut({ ...e, images: rows[n].images }, e.images)
    await db.versions.bulkDelete(rows.map((v) => v.key))
    await removeLocalImagesUnlessUsed(rows.flatMap((v) => (v.images ?? []).map((i) => i.hash)), { keepRestorable: true })
  })
}

export async function deleteVersion(key: string): Promise<void> {
  const v = await db.versions.get(key)
  if (v) await dropVersions([v])
}

/**
 * The keys of the old versions that hold a photo which may be nowhere else: this device has it, no storage confirmed it,
 * and no entry (nor a deleted one that can be restored) or unsaved text here uses it. Only photos of entries are sent, so
 * it would never leave this device. When several versions have the same photo, only the newest one counts.
 */
export async function onlyCopies(): Promise<Set<string>> {
  return db.transaction('r', db.entries, db.versions, db.blobs, async () => {
    const found = new Set<string>()
    const versions = (await db.versions.orderBy('replacedAt').reverse().toArray()).filter((v) => v.images?.length)
    if (!versions.length) return found
    const unsent = new Set(await db.blobs.where('onRemote').equals(0).primaryKeys())
    if (!unsent.size) return found
    const elsewhere = draftPhotoHashes()
    for (const e of await db.entries.toArray()) if (!e.purged) for (const i of e.images ?? []) elsewhere.add(i.hash)
    for (const v of versions) {
      if (v.images!.some((i) => unsent.has(i.hash) && !elsewhere.has(i.hash))) found.add(v.key)
      for (const i of v.images!) elsewhere.add(i.hash)
    }
    return found
  })
}

/**
 * Delete the old versions whose time is up (KEEP_DAYS), but never one with the only copy of a photo: the person decides.
 * The clock can be wrong for a moment, so the first look that finds the time up only notes it (`overSince`), and a look a day
 * or more later deletes. A look that finds the time not up, or a note from the future, shows that the clock was wrong then.
 */
export async function expireVersions(now = Date.now()): Promise<void> {
  await db.transaction('rw', db.entries, db.versions, db.blobs, db.thumbs, db.meta, async () => {
    const limit = expiredBefore(now)
    const expired: OldVersion[] = []
    for (const v of await db.versions.toArray()) {
      if (v.replacedAt > limit) {
        if (v.overSince !== undefined) await db.versions.update(v.key, { overSince: undefined })
      } else if (v.overSince === undefined || v.overSince > now) await db.versions.update(v.key, { overSince: now })
      else if (now - v.overSince >= SECOND_LOOK_MS) expired.push(v)
    }
    if (!expired.length) return
    const stay = await onlyCopies()
    await dropVersions(expired.filter((v) => !stay.has(v.key)))
  })
}

/**
 * Give an entry the text and photos of an old version again: an ordinary edit, so it wins on every device. The version it
 * replaces is kept in its place. The entry's time stays, and a deleted entry comes back. False when there is nothing to
 * bring back, or the entry was erased for good.
 */
export async function bringBack(key: string): Promise<boolean> {
  return db.transaction('rw', db.entries, db.versions, db.meta, async () => {
    const v = await db.versions.get(key)
    const e = v && (await db.entries.get(v.entryId))
    if (!v || !e || e.purged) return false
    await rememberTakenOut(e, v.images)
    if (worthKeeping(e, v)) await db.versions.put(oldVersion(e, 'here', Date.now()))
    await db.entries.put({ ...editEntry(e, { text: v.text, images: v.images ?? [] }), deleted: 0 })
    await db.versions.delete(key)
    return true
  })
}

/** Every entry with the photos of its old versions added (see withOldPhotos). */
export const entriesWithOldPhotos = (): Promise<Entry[]> =>
  db.transaction('r', db.entries, db.versions, async () => withOldPhotos(await db.entries.toArray(), await db.versions.toArray()))

/**
 * For erasing these entries for good: they (as given, not read again) with the photos of their old versions, and after them a
 * copy of an entry for each photo that was taken out of it, on the day it was on then.
 */
export async function withEveryPhoto(entries: Entry[]): Promise<Entry[]> {
  if (!entries.length) return entries
  const ids = entries.map((e) => e.id)
  return db.transaction('r', db.versions, db.meta, async () => {
    const versions = await db.versions.where('entryId').anyOf(ids).toArray()
    const past = await db.meta.bulkGet(ids.map(pastPhotosKey))
    const copies = entries.flatMap((e, n) =>
      ((past[n]?.value ?? []) as PastPhoto[]).map(({ image, day }): Entry => ({ ...e, day, fileDay: undefined, prevDay: undefined, images: [image] })),
    )
    return [...withOldPhotos(entries, versions), ...copies]
  })
}

/**
 * Erase these deleted entries' text, old versions and photos on this device for good (see purge.ts). Only entries that are
 * deleted and not yet erased. With `requireSynced` (a storage is connected) also only ones whose deletion has already
 * synced (`dirty: 0`): otherwise the tombstone would never reach the storage and another device would bring the entry
 * back. The scrubbed rows are marked dirty so the next sync lists them in purged.json. Returns how many were erased.
 * All or nothing. A photo that something else uses (also a deleted entry that can be restored) stays. The caller writes down
 * which files to remove from storage first (`noteErased` in storage/cleanup.ts), because afterwards nothing names them.
 */
export async function purgeLocal(ids: string[], requireSynced: boolean): Promise<number> {
  return db.transaction('rw', db.entries, db.versions, db.blobs, db.thumbs, db.meta, async () => {
    const rows = (await db.entries.bulkGet(ids)).filter((e): e is Entry => !!e && !!e.deleted && !e.purged && !(requireSynced && e.dirty))
    await db.entries.bulkPut(rows.map((e) => ({ ...scrubEntry(e), dirty: 1 as const })))
    const erased = rows.map((e) => e.id)
    const photos = (await withEveryPhoto(rows)).flatMap((e) => (e.images ?? []).map((i) => i.hash))
    await db.versions.where('entryId').anyOf(erased).delete()
    await db.meta.bulkDelete(erased.map(pastPhotosKey))
    await removeLocalImagesUnlessUsed(photos, { keepRestorable: true })
    return rows.length
  })
}

/**
 * Rename (or merge into an existing) tag across all entries. Returns how many entries changed, not counting deleted ones.
 * A deleted entry gets the new name too, so restoring it does not bring the old one back. But that is not an edit: its
 * `updatedAt` is when it was deleted, and a later one would beat an edit made after that on another device. Only this
 * device's copy changes; nothing but the deletion itself is in the storage. A new note that was not saved yet goes along.
 */
export async function renameTag(from: string, to: string): Promise<number> {
  const changed = await db.transaction('rw', db.entries, async () => {
    const affected = await db.entries.where('tags').equals(from).toArray()
    await db.entries.bulkPut(affected.map((e) => {
      const text = replaceTag(e.text, from, to)
      return e.deleted ? { ...e, text, tags: extractTags(text) } : editEntry(e, { text })
    }))
    return affected.filter((e) => !e.deleted).length
  })
  renameInNewNotes(from, to)
  return changed
}

/**
 * Give one event a new title: rewrites the `!"title"` markers with `key` (see events.ts) in the entries listed, which
 * are that event's entries (a same-titled event months away is not touched). Entries change like any edit: updatedAt
 * is bumped and they are marked for sync. Returns how many entries changed. `newTitle` must be valid (parseEventTitle).
 */
export async function renameEvent(entryIds: string[], key: string, newTitle: string): Promise<number> {
  return db.transaction('rw', db.entries, async () => {
    const rows = (await db.entries.bulkGet(entryIds)).filter((e): e is Entry => !!e && !e.deleted)
    const updated = rows
      .map((e) => ({ e, text: renameEventInText(e.text, key, newTitle) }))
      .filter(({ e, text }) => text !== e.text)
      .map(({ e, text }) => editEntry(e, { text }))
    await db.entries.bulkPut(updated)
    return updated.length
  })
}

/**
 * Change the state of a tracked item (see tracking.ts): Star, Done and Track again rewrite the entry's marker. An ordinary
 * edit: updatedAt is bumped and the entry is marked for sync. Becoming done writes today's day after the title.
 * Returns false (and changes nothing) if the entry is gone or deleted, has no marker, or is already in that state.
 */
export async function setTracking(id: string, state: TrackingState): Promise<boolean> {
  return db.transaction('rw', db.entries, async () => {
    const e = await db.entries.get(id)
    if (!e || e.deleted) return false
    const text = setTrackingState(e.text, state, dayKey(new Date()))
    if (text === e.text) return false
    await db.entries.put(editEntry(e, { text }))
    return true
  })
}

/** Note that an original was just viewed (it is kept longer in the cache). */
export async function touchOriginal(hash: string): Promise<void> {
  await db.blobs.update(hash, { usedAt: Date.now() })
}

/**
 * Keep an original downloaded from storage. Never replaces a row that is already there (the bytes are the same,
 * and the existing row's onRemote is the truth). Returns the blob that is now stored.
 */
export async function saveFetchedOriginal(hash: string, blob: Blob, mime: string): Promise<Blob> {
  return db.transaction('rw', db.blobs, async () => {
    const existing = await db.blobs.get(hash)
    if (existing) return existing.blob
    const now = Date.now()
    await db.blobs.add({ hash, blob, mime, size: blob.size, onRemote: 1, addedAt: now, usedAt: now })
    return blob
  })
}

/**
 * Drop cached originals beyond `limit` bytes (see chooseEvictions: only ones storage confirmed, least recently used
 * first, never those in `keep`). The CALLER must only call this when the active storage is a separate copy.
 *
 * `isStored` asks the storage whether it really has the photo, one by one right before each drop. If not, the photo stays
 * and loses its "in storage" mark, so the next sync sends it again. If it throws (offline), this throws and drops no
 * more. At most `max` photos are looked at. Returns the hashes dropped.
 */
export async function evictOriginals(
  limit: number,
  isStored: (hash: string, size: number) => Promise<boolean>,
  keep: ReadonlySet<string> = new Set(),
  max = Infinity,
): Promise<string[]> {
  const rows = new Map<string, CachedOriginal>()
  await db.blobs.each((r) => { rows.set(r.hash, { hash: r.hash, size: r.size, onRemote: r.onRemote, addedAt: r.addedAt, usedAt: r.usedAt }) })
  const dropped: string[] = []
  for (const hash of chooseEvictions([...rows.values()], limit, keep).slice(0, max)) {
    const seen = rows.get(hash)!
    if (!(await isStored(hash, seen.size))) {
      await db.blobs.update(hash, { onRemote: 0 })
      continue
    }
    await db.transaction('rw', db.blobs, async () => {
      const now = await db.blobs.get(hash)
      if (!now || now.onRemote !== 1 || now.usedAt !== seen.usedAt) return // unmarked or opened while storage was asked
      await db.blobs.delete(hash)
      dropped.push(hash)
    })
  }
  return dropped
}

/** Sizes of this device's copies of a photo (0 when absent). */
export async function localImageSizes(hash: string): Promise<{ original: number; thumb: number }> {
  return { original: (await db.blobs.get(hash))?.size ?? 0, thumb: (await db.thumbs.get(hash))?.blob.size ?? 0 }
}

/**
 * Remove these photos' original and thumbnail from this device, but NOT any that a live entry (or an old version of it) or
 * the unsaved new entry (lib/draft.ts) uses. The check and the delete are one transaction, so an entry saved a moment ago (even with a photo
 * attached just now) can't lose its photo. `keepRestorable`: also keep those of deleted entries that can still be
 * restored. Only for storage/cleanup.ts, purgeLocal and dropVersions. Returns the hashes removed.
 */
export async function removeLocalImagesUnlessUsed(hashes: string[], opts: { keepRestorable?: boolean } = {}): Promise<string[]> {
  return db.transaction('rw', db.entries, db.versions, db.blobs, db.thumbs, async () => {
    const live = draftPhotoHashes()
    for (const e of await entriesWithOldPhotos()) if (!e.deleted || (opts.keepRestorable && !e.purged)) for (const i of e.images ?? []) live.add(i.hash)
    const drop = hashes.filter((h) => !live.has(h))
    await db.blobs.bulkDelete(drop)
    await db.thumbs.bulkDelete(drop)
    return drop
  })
}

const ORIGINALS_LIMIT_KEY = 'originalsLimit'

/** The saved cache limit in bytes (0 = no limit); the default if nothing valid is saved. */
export async function getOriginalsLimit(): Promise<number> {
  return normalizeLimit(await getMeta<unknown>(ORIGINALS_LIMIT_KEY, ORIGINALS_CACHE_BYTES))
}

export async function setOriginalsLimit(bytes: number): Promise<void> {
  await setMeta(ORIGINALS_LIMIT_KEY, normalizeLimit(bytes))
}

/** evictOriginals with the saved limit. The same rule applies: the CALLER must only call it when storage is a separate copy. */
export async function evictOriginalsToLimit(
  isStored: (hash: string, size: number) => Promise<boolean>,
  keep: ReadonlySet<string> = new Set(),
  max = Infinity,
): Promise<string[]> {
  return evictOriginals(limitBytes(await getOriginalsLimit()), isStored, keep, max)
}

/** What this device holds for photos, for Settings. Sizes are the stored files' sizes. */
export interface PhotoUsage {
  originals: number
  originalBytes: number
  unsavedOriginals: number // originals storage hasn't confirmed (never dropped automatically)
  unsavedBytes: number
  thumbs: number
  thumbBytes: number
}

export async function photoUsage(): Promise<PhotoUsage> {
  const u: PhotoUsage = { originals: 0, originalBytes: 0, unsavedOriginals: 0, unsavedBytes: 0, thumbs: 0, thumbBytes: 0 }
  await db.blobs.each((b) => {
    u.originals++
    u.originalBytes += b.size
    if (!b.onRemote) { u.unsavedOriginals++; u.unsavedBytes += b.size }
  })
  await db.thumbs.each((t) => { u.thumbs++; u.thumbBytes += t.blob.size })
  return u
}

/**
 * "Start over" on this device: delete every entry (incl. deleted ones' tombstones and old versions), every photo original and
 * thumbnail, and what was remembered about syncing them (`sync:*`, `images:*`, `erase:*`, `missing:*`), and which photos entries used to have (`had:*`). Settings, the chosen storage and the
 * backup/reminder dates stay. Can't be undone; only storage/manager.ts calls it, after the user confirmed or after
 * another device started over. What stays: the photos in `keep.photos` (the unsaved new entry's), and the live entries
 * that `keep.entry` says yes to, with their old versions and photos, to be sent. Photos that stay count as not in storage.
 * And the empty rows of entries erased for good (purge.ts), so that every storage this device uses hears of them and an old file
 * can't bring them back.
 */
export async function eraseLocalJournal(keep: { photos?: ReadonlySet<string>; entry?: (e: Entry) => boolean } = {}): Promise<void> {
  await db.transaction('rw', [db.entries, db.versions, db.blobs, db.thumbs, db.meta], async () => {
    const kept = keep.entry ? (await entriesWithOldPhotos()).filter((e) => !e.deleted && keep.entry!(e)) : []
    const ids = kept.map((e) => e.id)
    const photos = [...(keep.photos ?? []), ...kept.flatMap((e) => (e.images ?? []).map((i) => i.hash))]
    await db.entries.where('id').noneOf(ids).and((e) => !e.purged).delete()
    await db.entries.toCollection().modify({ dirty: 1 })
    await db.versions.where('entryId').noneOf(ids).delete()
    await db.blobs.where('hash').noneOf(photos).delete()
    await db.blobs.toCollection().modify({ onRemote: 0 })
    await db.thumbs.where('hash').noneOf(photos).delete()
    const keys = (await db.meta.toCollection().primaryKeys()).filter((k) => /^(sync|images|erase|missing|had):/.test(String(k)))
    await db.meta.bulkDelete(keys)
  })
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const m = await db.meta.get(key)
  return (m?.value as T | undefined) ?? fallback
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value })
}

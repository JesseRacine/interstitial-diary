import { type Entry, type ImageRef, entryImages, sameImages } from './entry'

/*
 * Old versions of entries. "Newest wins" when two devices changed the same entry (merge.ts), so a sync can replace text
 * that is nowhere else. The version it replaces is kept here for a while, on this device only: it never syncs and is not
 * in the files or in Export. db.ts saves a copy in the same transaction that replaces the entry (applySynced).
 */

/** How long an old version is kept, counted from when it was replaced (the user's choice). */
export const KEEP_DAYS = 30

/** How long after the app first finds an old version's time up it is deleted: one look at a wrong clock must not do it. */
export const SECOND_LOOK_MS = 86_400_000

export interface OldVersion {
  key: string // entry id and updatedAt: the same version is never kept twice
  entryId: string
  text: string
  images?: ImageRef[]
  replacedAt: number
  overSince?: number // when the app first found its time up (expireVersions); not set while it is not
  by: 'sync' | 'here' // a version from another device (or a file edited by hand), or an older one brought back here
}

export const oldVersion = (e: Entry, by: OldVersion['by'], now: number): OldVersion => ({
  key: `${e.id}:${e.updatedAt}`,
  entryId: e.id,
  text: e.text,
  ...(e.images?.length ? { images: e.images } : {}),
  replacedAt: now,
  by,
})

/** Whether replacing `old` by `next` loses text or photos. Not when the entry is erased for good: then it must go. */
export const worthKeeping = (old: Entry, next: Pick<Entry, 'text' | 'images' | 'purged'>): boolean =>
  !old.purged && !next.purged && (old.text !== next.text || !sameImages(old, next))

/** Replaced at this time or earlier means its time is up. */
export const expiredBefore = (now: number): number => now - KEEP_DAYS * 86_400_000

/**
 * The entries, each with the photos of its old versions added. Everything that decides whether a photo is still used, or
 * goes away with an entry, must look at these and not at the bare entries.
 */
export function withOldPhotos(entries: readonly Entry[], versions: readonly OldVersion[]): Entry[] {
  const extra = new Map<string, ImageRef[]>()
  for (const v of versions) if (v.images) extra.set(v.entryId, [...(extra.get(v.entryId) ?? []), ...v.images])
  return entries.map((e) => (extra.has(e.id) && !e.purged ? { ...e, images: [...entryImages(e), ...extra.get(e.id)!] } : e))
}

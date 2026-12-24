import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import * as m from './db'
import { type Entry, type ImageRef, makeEntry, withDerived } from './entry'
import { KEEP_DAYS } from './versions'

const DAY_MS = 86_400_000
const T = Date.UTC(2026, 10, 8, 9)
const IMG_A: ImageRef = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 4 }
const IMG_B: ImageRef = { hash: 'bbbbbbbbbbbbbbbb', ext: 'jpg', w: 4, h: 4 }

const row = (id = 'e1') => m.db.entries.get(id)
const copies = async () => (await m.db.versions.orderBy('replacedAt').toArray()).map((v) => v.text)
const photos = async () => (await m.db.blobs.toCollection().primaryKeys()).sort()

/** The app opened when the 30 days are over, and again a day later: only the second look deletes. */
const timePasses = async () => {
  for (const days of [31, 32]) await m.expireVersions(Date.now() + days * DAY_MS)
}

/** What a sync does when it brings in another version of the entry. */
async function arrives(changes: Partial<Entry>, id = 'e1') {
  const now = (await row(id))!
  await m.applySynced([withDerived({ ...now, updatedAt: now.updatedAt + 1000, dirty: 0, ...changes })], new Map([[id, now.updatedAt]]))
}

beforeEach(async () => {
  await Promise.all([m.db.entries.clear(), m.db.versions.clear(), m.db.blobs.clear(), m.db.thumbs.clear()])
  await m.db.entries.put({ ...makeEntry('three paragraphs', T, 'e1', [IMG_A]), dirty: 0 })
  for (const i of [IMG_A, IMG_B]) await m.db.blobs.put({ hash: i.hash, blob: new Blob(['x']), mime: 'image/jpeg', size: 1, onRemote: 1, addedAt: 1 })
})

describe('a sync that replaces an entry keeps the old version', () => {
  it.each<[string, Partial<Entry>, string[]]>([
    ['other text', { text: 'old text plus one' }, ['three paragraphs']],
    ['other photos', { images: [IMG_B] }, ['three paragraphs']],
    ['only another time', { createdAt: T + 60_000 }, []],
    ['only a deletion', { deleted: 1 }, []],
    ['erased for good', { text: '', images: undefined, deleted: 1, purged: 1 }, []],
  ])('%s', async (_what, changes, kept) => {
    await arrives(changes)
    expect(await copies()).toEqual(kept)
  })

  it('keeps nothing when the entry was edited here during the sync, because then it is not replaced', async () => {
    const e = (await row())!
    expect(await m.applySynced([{ ...e, text: 'theirs', updatedAt: e.updatedAt + 5 }], new Map([['e1', e.updatedAt - 1]]))).toEqual(['e1']) // says so: sync reads that file again
    expect((await row())!.text).toBe('three paragraphs')
    expect(await copies()).toEqual([])
  })
})

describe('bringing an old version back', () => {
  const bringBack = async () => m.bringBack((await m.db.versions.toCollection().first())!.key)

  it('is an ordinary edit that syncs, and keeps the version it replaces', async () => {
    await arrives({ text: 'theirs', images: [IMG_B] })
    const before = (await row())!
    expect(await bringBack()).toBe(true)
    const after = (await row())!
    expect(after).toMatchObject({ text: 'three paragraphs', images: [IMG_A], dirty: 1, deleted: 0, createdAt: T })
    expect(after.updatedAt).toBeGreaterThan(before.updatedAt)
    expect(await copies()).toEqual(['theirs'])
  })

  it('also restores an entry that was deleted meanwhile, but never one that was erased for good', async () => {
    await arrives({ text: 'theirs' })
    await m.deleteEntry('e1')
    expect(await bringBack()).toBe(true)
    expect(await row()).toMatchObject({ text: 'three paragraphs', deleted: 0 })

    const key = (await m.db.versions.toCollection().first())!.key
    await m.db.entries.update('e1', { purged: 1, deleted: 1, text: '' })
    expect(await m.bringBack(key)).toBe(false)
    expect((await row())!.text).toBe('')
  })
})

describe('what deletes old versions', () => {
  it(`time: after ${KEEP_DAYS} days, counted from when it was replaced`, async () => {
    await arrives({ text: 'theirs' })
    const { replacedAt } = (await m.db.versions.toCollection().first())!
    const over = replacedAt + KEEP_DAYS * DAY_MS
    for (const look of [over - 1, over, over + DAY_MS - 1]) {
      await m.expireVersions(look)
      expect(await copies()).toEqual(['three paragraphs'])
    }
    await m.expireVersions(over + DAY_MS)
    expect(await copies()).toEqual([])
    expect((await row())!.text).toBe('theirs') // the entry itself is never touched
  })

  // Days since it was replaced, by this device's clock at each look; the version is gone only after the last one.
  it.each<[string, number[]]>([
    ['a date ahead for a moment, twice, does not count towards it', [45, 1, 45.5, 2, 47, 29, 30, 31]],
    ['nor does a date years ahead put it off', [4000, 31, 32]],
    ['a date set right after it was behind leaves a day to see it', [400, 400.5, 401]],
  ])('time, with a wrong clock (N7): %s', async (_what, looks) => {
    await arrives({ text: 'theirs' })
    const { replacedAt } = (await m.db.versions.toCollection().first())!
    for (const days of looks) {
      expect(await copies()).toEqual(['three paragraphs'])
      await m.expireVersions(replacedAt + days * DAY_MS)
    }
    expect(await copies()).toEqual([])
  })

  it('"Delete permanently", here or on another device, but only the copies of that entry', async () => {
    await m.db.entries.bulkPut([makeEntry('second', T, 'e2'), makeEntry('third', T, 'e3')])
    for (const id of ['e1', 'e2', 'e3']) await arrives({ text: 'theirs' }, id)
    await m.deleteEntry('e1')
    await m.purgeLocal(['e1'], false)
    expect((await copies()).sort()).toEqual(['second', 'third'])
    await arrives({ text: '', deleted: 1, purged: 1 }, 'e2')
    expect(await copies()).toEqual(['third'])
  })

  it('"Start over"', async () => {
    await arrives({ text: 'theirs' })
    await m.eraseLocalJournal()
    expect(await copies()).toEqual([])
  })
})

describe('photos of old versions', () => {
  it('stay as long as the copy, then go, unless something still uses them', async () => {
    await m.db.entries.put(makeEntry('also has B', T, 'e2', [IMG_B]))
    await arrives({ text: 'theirs', images: undefined }) // the copy has A
    await arrives({ text: 'theirs', images: [IMG_B] })
    await arrives({ text: 'theirs', images: undefined }) // a copy has B
    expect(await m.removeLocalImagesUnlessUsed([IMG_A.hash, IMG_B.hash])).toEqual([])
    for (const v of await m.db.versions.toArray()) await m.deleteVersion(v.key)
    expect(await photos()).toEqual([IMG_B.hash])
  })

  it('a photo that no storage has is not deleted by time: its copy stays, and is named, until the person deletes it', async () => {
    await m.db.blobs.update(IMG_A.hash, { onRemote: 0 }) // never sent
    await m.db.entries.put(makeEntry('has B', T, 'e2', [IMG_B]))
    await arrives({ text: 'taken out', images: undefined }) // the copy has A
    await arrives({ text: 'theirs' })
    await arrives({ text: 'taken out' }, 'e2') // no photo lost
    await timePasses()
    await timePasses()
    expect(await copies()).toEqual(['three paragraphs']) // the others are gone
    expect(await photos()).toEqual([IMG_A.hash, IMG_B.hash])
    const [v] = await m.db.versions.toArray()
    expect(await m.onlyCopies()).toEqual(new Set([v.key]))
    await m.deleteVersion(v.key)
    expect(await photos()).toEqual([IMG_B.hash])
  })

  it.each<[string, () => Promise<unknown>]>([
    ['it was sent after all', () => m.db.blobs.update(IMG_A.hash, { onRemote: 1 })],
    ['another entry uses it', () => m.db.entries.put(makeEntry('also has A', T, 'e2', [IMG_A]))],
    ['a deleted entry that can be restored uses it', () => m.db.entries.put({ ...makeEntry('also has A', T, 'e2', [IMG_A]), deleted: 1 })],
    ['this device does not have it either', () => m.db.blobs.delete(IMG_A.hash)],
  ])('time does delete the copy when %s', async (_why, change) => {
    await m.db.blobs.update(IMG_A.hash, { onRemote: 0 })
    await arrives({ text: 'taken out', images: undefined })
    await change()
    expect(await m.onlyCopies()).toEqual(new Set())
    await timePasses()
    expect(await copies()).toEqual([])
  })
})

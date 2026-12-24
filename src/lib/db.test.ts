import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Entry, type ImageRef, dayKey, entryImages, makeEntry, withDerived } from './entry'
import { oldVersion } from './versions'

const IMG_A: ImageRef = { hash: '3f9a2c1b7d04e8aa', ext: 'jpg', w: 640, h: 480 }
const IMG_B: ImageRef = { hash: '9c01aa22f3b6d710', ext: 'png', w: 800, h: 600 }

let m: typeof import('./db')

beforeAll(async () => {
  // A database written by the previous app version (schema v1, no images), so the upgrade path is exercised.
  const old = new Dexie('interstitial-diary')
  old.version(1).stores({ entries: 'id, createdAt, day, *tags, dirty', meta: 'key' })
  await old.table('entries').add(makeEntry('written before images existed #old', Date.UTC(2026, 0, 1, 9), 'legacy'))
  // Written before people and places were tags: its stored tags are stale, and it is already synced (dirty 0).
  await old.table('entries').add({
    ...makeEntry('met @Sarah_Jones at ~the_cafe #old', Date.UTC(2026, 0, 2, 9), 'legacy-people'),
    tags: ['old'],
    dirty: 0,
  })
  old.close()
  m = await import('./db')
})

describe('withDerived', () => {
  it('carries images', () => {
    const e = makeEntry('hi', Date.UTC(2026, 0, 1), 'x', [IMG_A, IMG_B])
    expect(withDerived({ ...e, text: 'changed' }).images).toEqual([IMG_A, IMG_B])
  })

  it('leaves the field out when there are no images, so old entries are unchanged', () => {
    expect('images' in makeEntry('hi', 0, 'x')).toBe(false)
    expect('images' in withDerived({ ...makeEntry('hi', 0, 'x'), images: [] })).toBe(false)
  })

  it('copies the refs instead of sharing them', () => {
    const refs = [{ ...IMG_A }]
    const e = makeEntry('hi', 0, 'x', refs)
    refs[0].w = 1
    expect(e.images![0].w).toBe(640)
  })

  it('treats a missing field as no images', () => {
    expect(entryImages(makeEntry('hi', 0, 'x'))).toEqual([])
  })
})

describe('db with images', () => {
  beforeEach(async () => {
    await m.db.entries.where('id').noneOf(['legacy', 'legacy-people']).delete()
    await m.db.thumbs.clear()
    await m.db.blobs.clear()
  })

  it('upgrades a v1 database without losing entries', async () => {
    const legacy = await m.db.entries.get('legacy')
    expect(legacy?.text).toBe('written before images existed #old')
    expect(entryImages(legacy!)).toEqual([])
    expect(m.db.verno).toBe(4)
  })

  it('recalculates tags on upgrade without marking the entry changed, so nothing syncs', async () => {
    const e = await m.db.entries.get('legacy-people')
    expect(e?.tags).toEqual(['@sarah_jones', '~the_cafe', 'old'])
    expect(e?.dirty).toBe(0)
    expect(e?.updatedAt).toBe(Date.UTC(2026, 0, 2, 9))
    expect(e?.text).toBe('met @Sarah_Jones at ~the_cafe #old')
  })

  it('renames people and places, keeping their symbol', async () => {
    await m.db.entries.put(makeEntry('lunch with @sarah and @sarahs, ~home #sarah', Date.UTC(2026, 0, 3, 9), 'r1'))
    expect(await m.renameTag('@sarah', '@sara')).toBe(1)
    expect((await m.db.entries.get('r1'))?.text).toBe('lunch with @sara and @sarahs, ~home #sarah')
    expect((await m.db.entries.get('r1'))?.tags).toEqual(['@sara', '@sarahs', '~home', 'sarah'])
    expect(await m.renameTag('~home', '~flat')).toBe(1)
    expect((await m.db.entries.get('r1'))?.text).toContain('~flat')
  })

  it('moves a place to a restaurant: only that place, its notes too, events untouched, marked for sync, images kept', async () => {
    const at = (h: number) => Date.UTC(2026, 0, 5, h)
    const rows = [
      makeEntry('Dinner at ~blue_door with @sam #food', at(9), 'm1', [IMG_A]),
      makeEntry('=~blue_door Free parking behind', at(10), 'm2'), // a note on the place
      makeEntry('Party !"Night at ~blue_door" then ~blue_door again', at(11), 'm3'), // the event title is not a tag
      makeEntry('Near ~blue_door_two and ~blue_doors, not the same place', at(12), 'm4'),
      makeEntry('Already $blue_door and ~blue_door', at(13), 'm5'), // both in one entry
      { ...makeEntry('Old visit ~blue_door', at(14), 'm6'), deleted: 1 as const },
    ].map((e) => ({ ...e, dirty: 0 as const }))
    await m.db.entries.bulkPut(rows)
    const before = new Map((await m.db.entries.toArray()).map((e) => [e.id, e.updatedAt]))

    expect(await m.renameTag('~blue_door', '$blue_door')).toBe(4) // m1, m2, m3, m5; the deleted m6 changes too but is not counted
    const get = async (id: string) => (await m.db.entries.get(id))!

    expect((await get('m1')).text).toBe('Dinner at $blue_door with @sam #food')
    expect((await get('m1')).tags).toEqual(['$blue_door', '@sam', 'food'])
    expect((await get('m1')).images).toEqual([IMG_A])
    expect((await get('m2')).text).toBe('=$blue_door Free parking behind')
    expect((await get('m3')).text).toBe('Party !"Night at ~blue_door" then $blue_door again')
    expect((await get('m4')).text).toBe('Near ~blue_door_two and ~blue_doors, not the same place')
    expect((await get('m5')).text).toBe('Already $blue_door and $blue_door')
    expect((await get('m5')).tags).toEqual(['$blue_door'])
    expect((await get('m6')).text).toBe('Old visit $blue_door')

    for (const id of ['m1', 'm2', 'm3', 'm5']) {
      const e = await get(id)
      expect(e.dirty, id).toBe(1)
      expect(e.updatedAt, id).toBeGreaterThan(before.get(id)!)
    }
    for (const id of ['m4', 'm6']) {
      const e = await get(id)
      expect(e.dirty, id).toBe(0)
      expect(e.updatedAt, id).toBe(before.get(id))
    }
  })

  it('moves a restaurant back to a place the same way, and a name in both kinds merges', async () => {
    const at = (h: number) => Date.UTC(2026, 0, 6, h)
    const rows = [
      makeEntry('Dinner at $nobu with @sam', at(9), 'b1', [IMG_A]),
      makeEntry('=$nobu Book ahead', at(10), 'b2'),
      makeEntry('Party !"Night at $nobu" then $nobu again', at(11), 'b3'),
      makeEntry('Also $nobu_two, not the same', at(12), 'b4'),
      makeEntry('Parked near ~nobu', at(13), 'b5'), // a place of the same name already exists
    ].map((e) => ({ ...e, dirty: 0 as const }))
    await m.db.entries.bulkPut(rows)

    expect(await m.renameTag('$nobu', '~nobu')).toBe(3) // b1, b2, b3
    const get = async (id: string) => (await m.db.entries.get(id))!
    expect((await get('b1')).text).toBe('Dinner at ~nobu with @sam')
    expect((await get('b1')).tags).toEqual(['~nobu', '@sam']) // in the order they appear in the text
    expect((await get('b1')).images).toEqual([IMG_A])
    expect((await get('b2')).text).toBe('=~nobu Book ahead')
    expect((await get('b3')).text).toBe('Party !"Night at $nobu" then ~nobu again')
    expect((await get('b4')).text).toBe('Also $nobu_two, not the same')
    expect((await get('b4')).dirty).toBe(0)
    expect((await get('b5')).text).toBe('Parked near ~nobu') // untouched: it already was the place
    expect((await get('b5')).dirty).toBe(0)
    for (const id of ['b1', 'b2', 'b3']) expect((await get(id)).dirty, id).toBe(1)
    expect((await m.db.entries.where('tags').equals('~nobu').toArray()).map((e) => e.id).sort()).toEqual(['b1', 'b2', 'b3', 'b5'])
    expect(await m.db.entries.where('tags').equals('$nobu').count()).toBe(0)
  })

  it('renames one event: only the listed entries change, they are marked for sync, other text and images stay', async () => {
    const a = makeEntry('Packing for !"Beach wekend" #trip', Date.UTC(2031, 5, 1, 9), 'ev-a', [IMG_A])
    const b = makeEntry('At the !"beach WEKEND" now', Date.UTC(2031, 5, 3, 9), 'ev-b')
    const far = makeEntry('Again !"Beach wekend" a year on', Date.UTC(2032, 5, 1, 9), 'ev-far') // another event, same title
    const gone = { ...makeEntry('!"Beach wekend" deleted', Date.UTC(2031, 5, 2, 9), 'ev-gone'), deleted: 1 as const }
    await m.db.entries.bulkPut([a, b, far, gone].map((e) => ({ ...e, dirty: 0 as const })))

    expect(await m.renameEvent(['ev-a', 'ev-b', 'ev-gone', 'ev-missing'], 'beach wekend', 'Beach weekend')).toBe(2)

    const ra = await m.db.entries.get('ev-a')
    expect(ra?.text).toBe('Packing for !"Beach weekend" #trip')
    expect(ra?.tags).toEqual(['trip'])
    expect(ra?.dirty).toBe(1)
    expect(ra?.updatedAt).toBeGreaterThan(a.updatedAt)
    expect(ra?.images).toEqual([IMG_A])
    expect((await m.db.entries.get('ev-b'))?.text).toBe('At the !"Beach weekend" now')
    expect((await m.db.entries.get('ev-far'))?.text).toBe('Again !"Beach wekend" a year on')
    expect((await m.db.entries.get('ev-far'))?.dirty).toBe(0)
    expect((await m.db.entries.get('ev-gone'))?.text).toBe('!"Beach wekend" deleted')
  })

  it('renameEvent changes nothing when no listed entry has the title', async () => {
    const e = makeEntry('plain note', Date.UTC(2031, 6, 1, 9), 'ev-plain')
    await m.db.entries.put({ ...e, dirty: 0 })
    expect(await m.renameEvent(['ev-plain'], 'no such event', 'Whatever')).toBe(0)
    expect((await m.db.entries.get('ev-plain'))?.dirty).toBe(0)
  })

  it('setTracking stars, finishes and restarts an item as an ordinary edit', async () => {
    const e = makeEntry('+"Dyson V15" $450 #shop', Date.UTC(2031, 7, 1, 9), 'tr-a', [IMG_A])
    await m.db.entries.put({ ...e, dirty: 0 })

    expect(await m.setTracking('tr-a', 'starred')).toBe(true)
    const starred = await m.db.entries.get('tr-a')
    expect(starred?.text).toBe('+*"Dyson V15" $450 #shop')
    expect(starred?.dirty).toBe(1)
    expect(starred?.updatedAt).toBeGreaterThan(e.updatedAt)
    expect(starred?.images).toEqual([IMG_A])
    expect(starred?.tags).toEqual(['shop'])

    expect(await m.setTracking('tr-a', 'done')).toBe(true)
    expect((await m.db.entries.get('tr-a'))?.text).toBe(`+x"Dyson V15" (${dayKey(new Date())}) $450 #shop`)
    expect(await m.setTracking('tr-a', 'done')).toBe(false) // already done: nothing changes

    expect(await m.setTracking('tr-a', 'active')).toBe(true)
    const back = await m.db.entries.get('tr-a')
    expect(back?.text).toBe('+"Dyson V15" $450 #shop')
    expect(back?.images).toEqual([IMG_A])
  })

  it('setTracking changes nothing for a missing, deleted or unmarked entry', async () => {
    const plain = makeEntry('no marker here', Date.UTC(2031, 7, 2, 9), 'tr-plain')
    const gone = { ...makeEntry('+"Old thing"', Date.UTC(2031, 7, 3, 9), 'tr-gone'), deleted: 1 as const }
    await m.db.entries.bulkPut([plain, gone].map((x) => ({ ...x, dirty: 0 as const })))
    expect(await m.setTracking('tr-missing', 'done')).toBe(false)
    expect(await m.setTracking('tr-plain', 'done')).toBe(false)
    expect(await m.setTracking('tr-gone', 'done')).toBe(false)
    expect((await m.db.entries.get('tr-plain'))?.dirty).toBe(0)
    expect((await m.db.entries.get('tr-gone'))?.text).toBe('+"Old thing"')
  })

  it('adds an entry with images; text is still required', async () => {
    const e = await m.addEntry('  with photos  ', [IMG_A])
    expect((await m.db.entries.get(e!.id))?.images).toEqual([IMG_A])
    expect(await m.addEntry('   ', [IMG_A])).toBeNull()
  })

  it('catch-up: adds an entry at an earlier time, on that day, written now; refuses the future', async () => {
    const past = new Date(2026, 10, 25, 12).getTime()
    const before = Date.now()
    const e = await m.addEntry('forgot lunch #food', [IMG_A], past)
    const got = await m.db.entries.get(e!.id)
    expect([got?.createdAt, got?.day, got?.dirty, got?.tags, got?.images]).toEqual([past, '2026-11-25', 1, ['food'], [IMG_A]])
    expect(got!.updatedAt).toBeGreaterThanOrEqual(before)
    const count = await m.db.entries.count()
    expect(await m.addEntry('not yet', [], Date.now() + 60_000)).toBeNull()
    expect(await m.addEntry('not a time', [], Number.NaN)).toBeNull()
    expect(await m.db.entries.count()).toBe(count)
  })

  it('updateEntryText keeps images', async () => {
    const e = await m.addEntry('before', [IMG_A, IMG_B])
    await m.updateEntryText(e!.id, 'after')
    const got = await m.db.entries.get(e!.id)
    expect(got?.text).toBe('after')
    expect(got?.images).toEqual([IMG_A, IMG_B])
  })

  it('renameTag keeps images', async () => {
    const e = await m.addEntry('note #work', [IMG_A])
    expect(await m.renameTag('work', 'job')).toBe(1)
    const got = await m.db.entries.get(e!.id)
    expect(got?.text).toBe('note #job')
    expect(got?.images).toEqual([IMG_A])
  })

  it('renameTag reaches a deleted entry, so restoring it does not bring the old tag back; its deletion stays as it was', async () => {
    const e = await m.addEntry('note #errand', [IMG_A])
    await m.deleteEntry(e!.id)
    await m.db.entries.update(e!.id, { dirty: 0 }) // the deletion was synced
    const deleted = (await m.db.entries.get(e!.id))!
    expect(await m.renameTag('errand', 'chore')).toBe(0) // no entry the person can see
    // Only the text here: a later stamp would beat an edit made on another device after the deletion.
    expect(await m.db.entries.get(e!.id)).toEqual({ ...deleted, text: 'note #chore', tags: ['chore'] })
    await m.restoreEntry(e!.id)
    expect(await m.db.entries.get(e!.id)).toMatchObject({ deleted: 0, dirty: 1, text: 'note #chore', images: [IMG_A] })
  })

  it('deleteEntry keeps images on the tombstone', async () => {
    const e = await m.addEntry('gone', [IMG_A])
    await m.deleteEntry(e!.id)
    const got = await m.db.entries.get(e!.id)
    expect(got?.deleted).toBe(1)
    expect(got?.images).toEqual([IMG_A])
  })

  it('restoreEntry brings a deleted entry back with a newer stamp, marked for sync', async () => {
    const e = await m.addEntry('oops #keep', [IMG_A])
    await m.deleteEntry(e!.id)
    const deleted = await m.db.entries.get(e!.id)
    expect(await m.restoreEntry(e!.id)).toBe(true)
    const got = await m.db.entries.get(e!.id)
    expect(got).toMatchObject({ deleted: 0, dirty: 1, text: 'oops #keep', images: [IMG_A] })
    expect(got!.updatedAt).toBeGreaterThan(deleted!.updatedAt)
    expect(await m.restoreEntry(e!.id)).toBe(false) // not deleted now
  })

  it('purgeLocal erases a deleted entry’s text and photos but keeps the tombstone row', async () => {
    const e = await m.addEntry('secret #private', [IMG_A])
    await m.deleteEntry(e!.id)
    expect(await m.purgeLocal([e!.id], false)).toBe(1)
    const got = await m.db.entries.get(e!.id)
    expect(got).toMatchObject({ id: e!.id, text: '', tags: [], deleted: 1, purged: 1, dirty: 1 })
    expect('images' in got!).toBe(false)
    expect(await m.restoreEntry(e!.id)).toBe(false) // erased for good
    expect(await m.purgeLocal([e!.id], false)).toBe(0) // already done
  })

  it('purgeLocal never touches a live entry, and with a storage waits for the deletion to sync', async () => {
    const live = await m.addEntry('still here')
    const gone = await m.addEntry('gone, not synced yet')
    await m.deleteEntry(gone!.id) // dirty: the tombstone has not reached the storage
    expect(await m.purgeLocal([live!.id, gone!.id], true)).toBe(0)
    expect((await m.db.entries.get(live!.id))!.text).toBe('still here')
    expect((await m.db.entries.get(gone!.id))!.text).toBe('gone, not synced yet')
    await m.db.entries.update(gone!.id, { dirty: 0 }) // synced
    expect(await m.purgeLocal([live!.id, gone!.id], true)).toBe(1)
    expect((await m.db.entries.get(gone!.id))!.text).toBe('')
  })

  it('setEntryImages replaces images, bumps updatedAt and marks dirty', async () => {
    const e = await m.addEntry('x', [IMG_A])
    await m.db.entries.update(e!.id, { dirty: 0 })
    await m.setEntryImages(e!.id, [IMG_B])
    const got = await m.db.entries.get(e!.id)
    expect(got?.images).toEqual([IMG_B])
    expect(got!.updatedAt).toBeGreaterThan(e!.updatedAt)
    expect(got?.dirty).toBe(1)

    await m.setEntryImages(e!.id, [])
    expect('images' in (await m.db.entries.get(e!.id))!).toBe(false)
  })

  it('updateEntry saves text and images with one bump, and only when something changed', async () => {
    const e = await m.addEntry('text', [IMG_A])
    expect(await m.updateEntry(e!.id, 'text', [IMG_A])).toBe(false)
    expect((await m.db.entries.get(e!.id))!.updatedAt).toBe(e!.updatedAt)
    expect(await m.updateEntry(e!.id, 'text', [IMG_A, IMG_B])).toBe(true) // image-only change
    const got = (await m.db.entries.get(e!.id))!
    expect(got.images).toEqual([IMG_A, IMG_B])
    expect(got.updatedAt).toBeGreaterThan(e!.updatedAt)
    expect(await m.updateEntry(e!.id, '   ', [])).toBe(false) // text is required
    expect((await m.db.entries.get(e!.id))!.images).toEqual([IMG_A, IMG_B])
  })

  it('updateEntry can give an entry another time and day: derived fields follow, seconds stay, the old day is remembered', async () => {
    const created = new Date(2020, 5, 10, 14, 30, 45, 123).getTime()
    await m.db.entries.add(makeEntry('late note', created, 'retime-1'))
    const picked = new Date(2020, 5, 9, 23, 5).getTime() // a date-time field has no seconds
    expect(await m.updateEntry('retime-1', 'late note', [], picked)).toBe(true)
    const got = (await m.db.entries.get('retime-1'))!
    expect(got.createdAt).toBe(new Date(2020, 5, 9, 23, 5, 45, 123).getTime())
    expect([got.day, got.hour, got.minute, got.weekday]).toEqual(['2020-06-09', 23, 23 * 60 + 5, 2])
    expect(got.updatedAt).toBeGreaterThan(created)
    expect(got.dirty).toBe(1)
    expect(got.prevDay).toBe('2020-06-10')

    // Moved again before any sync: the day that last reached a file is still the one to rewrite.
    expect(await m.updateEntry('retime-1', 'late note', [], new Date(2020, 5, 8, 9, 0).getTime())).toBe(true)
    expect((await m.db.entries.get('retime-1'))!.prevDay).toBe('2020-06-10')
  })

  it('a time change alone counts as an edit; a time in the same minute, or none, is no change', async () => {
    const created = new Date(2020, 5, 10, 14, 30, 45).getTime()
    await m.db.entries.add(makeEntry('same text', created, 'retime-2'))
    expect(await m.updateEntry('retime-2', 'same text', [], new Date(2020, 5, 10, 14, 30).getTime())).toBe(false)
    expect(await m.updateEntry('retime-2', 'same text', [])).toBe(false)
    expect((await m.db.entries.get('retime-2'))!.createdAt).toBe(created)
    expect(await m.updateEntry('retime-2', 'same text', [], new Date(2020, 5, 10, 9, 15).getTime())).toBe(true)
    const got = (await m.db.entries.get('retime-2'))!
    expect(got.minute).toBe(9 * 60 + 15)
    expect('prevDay' in got).toBe(false) // same day: no other file to rewrite
  })

  it('a time in the future, or not a time, is refused and nothing changes', async () => {
    const created = new Date(2020, 5, 10, 14, 30).getTime()
    await m.db.entries.add(makeEntry('stays', created, 'retime-3'))
    expect(await m.updateEntry('retime-3', 'edited too', [], Date.now() + 3 * 3_600_000)).toBe(false)
    expect(await m.updateEntry('retime-3', 'edited too', [], Number.NaN)).toBe(false)
    const got = (await m.db.entries.get('retime-3'))!
    expect([got.text, got.createdAt, got.updatedAt]).toEqual(['stays', created, created])
  })

  // A sync that lands between the read and the write must be told that its version was not taken, so the next sync merges it.
  // If it were taken and then overwritten, its text would be gone and nobody would know.
  it.each<[string, () => Promise<unknown>, Partial<Entry>?]>([
    ['deleteEntry', () => m.deleteEntry('race')],
    ['restoreEntry', () => m.restoreEntry('race'), { deleted: 1 }],
    ['setEntryImages', () => m.setEntryImages('race', [IMG_B])],
    ['updateEntryText', () => m.updateEntryText('race', 'edited here')],
    ['renameEvent', () => m.renameEvent(['race'], 'trip', 'Journey')],
    ['setTracking', () => m.setTracking('race', 'starred')],
  ])('%s never overwrites a version that a sync brings in at the same moment', async (_name, act, start) => {
    const e: Entry = { ...makeEntry('+"Tent" for !"Trip"', Date.UTC(2031, 8, 1, 9), 'race', [IMG_A]), dirty: 0, ...start }
    await m.db.entries.put(e)
    const newer: Entry = { ...e, text: 'from the other device', updatedAt: e.updatedAt + 10 }

    // The sync starts right after the first read of the entry, outside whatever transaction that read is in.
    const { entries } = m.db
    let synced: Promise<string[]> | undefined
    const syncNow = () => { synced ??= Dexie.ignoreTransaction(() => m.applySynced([newer], new Map([['race', e.updatedAt]]))) }
    const { get, bulkGet } = entries
    const afterRead = <T>(read: PromiseLike<T>) => read.then((r) => { vi.restoreAllMocks(); syncNow(); return r })
    vi.spyOn(entries, 'get').mockImplementation(((id: string) => afterRead((get as (id: string) => PromiseLike<unknown>).call(entries, id))) as never)
    vi.spyOn(entries, 'bulkGet').mockImplementation(((ids: string[]) => afterRead(bulkGet.call(entries, ids))) as never)
    try {
      await act()
    } finally {
      vi.restoreAllMocks()
    }

    expect(await synced).toEqual(['race'])
    const now = (await m.db.entries.get('race'))!
    expect(now.dirty).toBe(1)
    expect(now.updatedAt).toBeGreaterThan(e.updatedAt)
  })

  it('stores thumbnails and originals in their own tables', async () => {
    const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' })
    await m.db.blobs.put({ hash: IMG_A.hash, blob, mime: 'image/jpeg', size: 3, onRemote: 0, addedAt: 1 })
    await m.db.thumbs.put({ hash: IMG_A.hash, blob, w: 512, h: 384 })
    expect(await m.db.blobs.where('onRemote').equals(0).count()).toBe(1)
    expect((await m.db.thumbs.get(IMG_A.hash))?.w).toBe(512)
  })
})

describe('cached originals', () => {
  const row = (hash: string, size: number, onRemote: 0 | 1, addedAt: number) =>
    ({ hash, blob: new Blob([new Uint8Array(size)]), mime: 'image/jpeg', size, onRemote, addedAt })

  const stored = async () => true // the storage has every photo it is asked about

  beforeEach(async () => { await m.db.blobs.clear() })

  it('a downloaded original is kept as confirmed by storage, and never replaces one already there', async () => {
    const mine = row('a', 5, 0, 1)
    await m.db.blobs.put(mine)
    await m.saveFetchedOriginal('a', new Blob([new Uint8Array(5)]), 'image/jpeg')
    expect((await m.db.blobs.get('a'))?.onRemote).toBe(0) // unchanged: storage hasn't confirmed this device's copy
    await m.saveFetchedOriginal('b', new Blob([new Uint8Array(7)]), 'image/png')
    expect(await m.db.blobs.get('b')).toMatchObject({ size: 7, mime: 'image/png', onRemote: 1 })
  })

  it('drops the least recently used confirmed originals beyond the limit, never unconfirmed or held ones', async () => {
    await m.db.blobs.bulkPut([row('old', 10, 1, 1), row('only-copy', 10, 0, 0), row('held', 10, 1, 2), row('new', 10, 1, 3)])
    await m.touchOriginal('old') // just viewed: now the most recent
    expect(await m.evictOriginals(30, stored, new Set(['held']))).toEqual(['new']) // 40 bytes in total
    expect(await m.evictOriginals(5, stored, new Set(['held']))).toEqual(['old'])
    expect((await m.db.blobs.toCollection().primaryKeys()).sort()).toEqual(['held', 'only-copy'])
  })

  it('a photo the storage turns out not to have stays and loses its mark; the others are still dropped', async () => {
    await m.db.blobs.bulkPut([row('gone', 10, 1, 1), row('there', 10, 1, 2)])
    expect(await m.evictOriginals(0, async (hash, size) => hash === 'there' && size === 10)).toEqual(['there'])
    expect((await m.db.blobs.get('gone'))?.onRemote).toBe(0)
  })

  it('a photo opened, or unmarked, while the storage is being asked is not dropped', async () => {
    await m.db.blobs.bulkPut([row('opened', 10, 1, 1), row('unmarked', 10, 1, 2)])
    const dropped = await m.evictOriginals(0, async (hash) => {
      if (hash === 'opened') await m.touchOriginal(hash)
      else await m.db.blobs.update(hash, { onRemote: 0 })
      return true
    })
    expect(dropped).toEqual([])
    expect(await m.db.blobs.count()).toBe(2)
  })

  it('looks at no more photos than asked in one go', async () => {
    await m.db.blobs.bulkPut([row('a', 10, 1, 1), row('b', 10, 1, 2), row('c', 10, 1, 3)])
    expect(await m.evictOriginals(0, stored, new Set(), 2)).toEqual(['a', 'b'])
  })

  const MB = 1024 * 1024
  const big = (hash: string, mb: number, onRemote: 0 | 1, addedAt: number) => ({ ...row(hash, 1, onRemote, addedAt), size: mb * MB })

  it('the cache limit defaults to 1 GB and is remembered', async () => {
    await m.db.meta.delete('originalsLimit')
    expect(await m.getOriginalsLimit()).toBe(1024 * MB)
    await m.setOriginalsLimit(256 * MB)
    expect(await m.getOriginalsLimit()).toBe(256 * MB)
    await m.setOriginalsLimit(0)
    expect(await m.getOriginalsLimit()).toBe(0) // 0 = no limit, and must not turn back into the default
  })

  it('an invalid saved limit falls back to the default instead of dropping photos', async () => {
    await m.db.meta.put({ key: 'originalsLimit', value: 5 })
    expect(await m.getOriginalsLimit()).toBe(1024 * MB)
    await m.setOriginalsLimit(7)
    expect(await m.getOriginalsLimit()).toBe(1024 * MB)
  })

  it('trimming follows the saved limit: a lower one drops more, no limit drops nothing, unconfirmed ones always stay', async () => {
    await m.db.blobs.bulkPut([big('a', 200, 1, 1), big('b', 200, 1, 2), big('c', 200, 0, 3), big('d', 200, 1, 4)])
    await m.setOriginalsLimit(1024 * MB)
    expect(await m.evictOriginalsToLimit(stored)).toEqual([]) // 800 MB fits in 1 GB
    await m.setOriginalsLimit(512 * MB)
    expect(await m.evictOriginalsToLimit(stored)).toEqual(['a', 'b']) // 800 -> 400 MB, oldest confirmed first
    await m.setOriginalsLimit(256 * MB)
    expect(await m.evictOriginalsToLimit(stored, new Set(['d']))).toEqual([]) // 'd' is on screen, 'c' is the only copy
    await m.setOriginalsLimit(256 * MB)
    expect(await m.evictOriginalsToLimit(stored)).toEqual(['d']) // still over; 'c' is never dropped
    await m.db.blobs.bulkPut([big('e', 5000, 1, 5)])
    await m.setOriginalsLimit(0)
    expect(await m.evictOriginalsToLimit(stored)).toEqual([]) // no limit
    expect((await m.db.blobs.toCollection().primaryKeys()).sort()).toEqual(['c', 'e'])
  })

  describe('removing the photos of deleted entries from this device', () => {
    const photoRef = (hash: string): ImageRef => ({ hash, ext: 'jpg', w: 4, h: 3 })
    const seedPhoto = async (hash: string) => {
      await m.db.blobs.put(row(hash, 10, 1, 1))
      await m.db.thumbs.put({ hash, blob: new Blob([new Uint8Array(3)]), w: 4, h: 3 })
    }
    beforeEach(async () => { await m.db.entries.clear(); await m.db.thumbs.clear() })

    it('reports the sizes of this device\'s copies, 0 when absent', async () => {
      await seedPhoto('p1')
      expect(await m.localImageSizes('p1')).toEqual({ original: 10, thumb: 3 })
      expect(await m.localImageSizes('nope')).toEqual({ original: 0, thumb: 0 })
    })

    it('removes the original and the thumbnail of photos no live entry uses', async () => {
      await seedPhoto('gone')
      const e = await m.addEntry('had a photo', [photoRef('gone')])
      await m.deleteEntry(e!.id)
      expect(await m.removeLocalImagesUnlessUsed(['gone'])).toEqual(['gone'])
      expect(await m.db.blobs.get('gone')).toBeUndefined()
      expect(await m.db.thumbs.get('gone')).toBeUndefined()
      expect(await m.db.entries.get(e!.id)).toMatchObject({ deleted: 1 }) // the entry itself is untouched
    })

    it('never removes a photo that a live entry uses, even one that a deleted entry also used', async () => {
      await seedPhoto('shared')
      await seedPhoto('other')
      const gone = await m.addEntry('old', [photoRef('shared')])
      await m.deleteEntry(gone!.id)
      await m.addEntry('new entry, same photo', [photoRef('shared')])
      expect(await m.removeLocalImagesUnlessUsed(['shared', 'other'])).toEqual(['other'])
      expect(await m.db.blobs.get('shared')).toBeDefined()
      expect(await m.db.thumbs.get('shared')).toBeDefined()
    })

    it('can also keep the photos of deleted entries that can still be restored', async () => {
      await seedPhoto('waiting')
      await seedPhoto('erased')
      const e = await m.addEntry('restorable', [photoRef('waiting')])
      await m.deleteEntry(e!.id)
      expect(await m.removeLocalImagesUnlessUsed(['waiting', 'erased'], { keepRestorable: true })).toEqual(['erased'])
      expect(await m.db.blobs.get('waiting')).toBeDefined()
    })

    it('never removes a photo that the unsaved new entry uses', async () => {
      const { clearDraft, writeDraft } = await import('./draft')
      await seedPhoto(IMG_A.hash)
      await seedPhoto('other')
      writeDraft({ photos: [IMG_A] })
      expect(await m.removeLocalImagesUnlessUsed([IMG_A.hash, 'other'])).toEqual(['other'])
      expect(await m.db.blobs.get(IMG_A.hash)).toBeDefined()
      clearDraft()
      expect(await m.removeLocalImagesUnlessUsed([IMG_A.hash])).toEqual([IMG_A.hash])
    })

    it('is all or nothing per call: nothing changes if the transaction fails', async () => {
      await seedPhoto('keep')
      const real = m.db.thumbs.bulkDelete.bind(m.db.thumbs)
      m.db.thumbs.bulkDelete = (() => Promise.reject(new Error('boom'))) as unknown as typeof m.db.thumbs.bulkDelete
      await expect(m.removeLocalImagesUnlessUsed(['keep'])).rejects.toThrow('boom')
      m.db.thumbs.bulkDelete = real
      expect(await m.db.blobs.get('keep')).toBeDefined() // the original was not removed on its own
    })
  })

  it('photoUsage adds up originals, those storage has not confirmed, and thumbnails', async () => {
    await m.db.blobs.clear()
    await m.db.thumbs.clear()
    expect(await m.photoUsage()).toEqual({ originals: 0, originalBytes: 0, unsavedOriginals: 0, unsavedBytes: 0, thumbs: 0, thumbBytes: 0 })
    await m.db.blobs.bulkPut([row('a', 10, 1, 1), row('b', 5, 0, 2), row('c', 7, 0, 3)])
    await m.db.thumbs.bulkPut([
      { hash: 'a', blob: new Blob([new Uint8Array(3)]), w: 1, h: 1 },
      { hash: 'b', blob: new Blob([new Uint8Array(4)]), w: 1, h: 1 },
    ])
    expect(await m.photoUsage()).toEqual({ originals: 3, originalBytes: 22, unsavedOriginals: 2, unsavedBytes: 12, thumbs: 2, thumbBytes: 7 })
    await m.db.blobs.clear()
    await m.db.thumbs.clear()
  })
})

describe('eraseLocalJournal (start over)', () => {
  it('removes entries, photos and what was remembered about syncing them, and keeps the settings', async () => {
    await m.db.entries.put(makeEntry('bye', Date.UTC(2026, 10, 8), 'gone'))
    await m.db.entries.put({ ...makeEntry('deleted', Date.UTC(2026, 10, 8), 'tomb'), deleted: 1 })
    await m.db.blobs.put({ hash: 'p', blob: new Blob(['x']), mime: 'image/jpeg', size: 1, onRemote: 1, addedAt: 1 })
    await m.db.thumbs.put({ hash: 'p', blob: new Blob(['t']), w: 1, h: 1 })
    for (const [k, v] of Object.entries({
      'sync:dropbox': { revs: { a: 'r' } }, 'images:dropbox': ['x'], 'sync:folder': { revs: {} },
      storage: { backendId: 'dropbox', config: {} }, originalsLimit: 5, lastBackupAt: 9, 'reset:dropbox': 'm1',
    })) await m.setMeta(k, v)

    await m.eraseLocalJournal()

    expect(await m.db.entries.count()).toBe(0)
    expect(await m.db.blobs.count()).toBe(0)
    expect(await m.db.thumbs.count()).toBe(0)
    const keys = (await m.db.meta.toCollection().primaryKeys()).map(String).sort()
    expect(keys).not.toContain('sync:dropbox')
    expect(keys).not.toContain('images:dropbox')
    expect(keys).not.toContain('sync:folder')
    expect(keys).toEqual(expect.arrayContaining(['lastBackupAt', 'originalsLimit', 'reset:dropbox', 'storage']))
  })

  it('keeps the empty rows of entries erased for good, so they stay erased, with nothing of what they had (N6)', async () => {
    const at = Date.UTC(2026, 10, 8)
    await m.db.entries.bulkPut([
      { ...makeEntry('', at, 'erased'), deleted: 1, purged: 1, dirty: 0 },
      { ...makeEntry('deleted', at, 'tomb'), deleted: 1 },
      makeEntry('bye', at, 'gone'),
    ])
    await m.db.versions.put({ ...oldVersion(makeEntry('older', at, 'erased'), 'sync', at) })
    await m.eraseLocalJournal({ entry: (e) => e.id === 'tomb' })
    expect((await m.db.entries.toArray()).map((e) => [e.id, e.text, e.purged, e.dirty])).toEqual([['erased', '', 1, 1]])
    expect(await m.db.versions.count()).toBe(0)
    await m.db.entries.clear()
  })

  it('keeps the live entries it is told to, with their old versions and photos, to be sent', async () => {
    const at = Date.UTC(2026, 10, 8)
    const photo = (hash: string) => ({ hash, ext: 'jpg', w: 1, h: 1 })
    await m.db.entries.bulkPut([
      { ...makeEntry('keep', at, 'keep', [photo('mine')]), dirty: 0 },
      makeEntry('bye', at, 'gone', [photo('theirs')]),
      { ...makeEntry('deleted', at, 'keep-not'), deleted: 1 },
    ])
    for (const entryId of ['keep', 'gone']) {
      await m.db.versions.put({ ...oldVersion(makeEntry('older', at, entryId, [photo(`old-${entryId}`)]), 'sync', at) })
    }
    for (const hash of ['mine', 'theirs', 'old-keep', 'old-gone', 'draft']) {
      await m.db.blobs.put({ hash, blob: new Blob(['x']), mime: 'image/jpeg', size: 1, onRemote: 1, addedAt: 1 })
      await m.db.thumbs.put({ hash, blob: new Blob(['t']), w: 1, h: 1 })
    }

    await m.eraseLocalJournal({ photos: new Set(['draft']), entry: (e) => e.id.startsWith('keep') })

    expect((await m.db.entries.toArray()).map((e) => [e.id, e.dirty, e.images?.length])).toEqual([['keep', 1, 1]])
    expect((await m.db.versions.toArray()).map((v) => v.entryId)).toEqual(['keep'])
    expect((await m.db.blobs.toArray()).map((b) => [b.hash, b.onRemote])).toEqual([['draft', 0], ['mine', 0], ['old-keep', 0]])
    expect(await m.db.thumbs.toCollection().primaryKeys()).toEqual(['draft', 'mine', 'old-keep'])
    await m.eraseLocalJournal()
    expect([await m.db.entries.count(), await m.db.versions.count(), await m.db.blobs.count(), await m.db.thumbs.count()]).toEqual([0, 0, 0, 0])
  })
})

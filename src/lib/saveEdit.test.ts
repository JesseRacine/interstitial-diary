import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import * as m from './db'
import { type Entry, type ImageRef, makeEntry } from './entry'

/* Saving an edit box when the entry changed underneath it, by a sync or in another window (saveEdit, saveNote in db.ts). */

const IMG_A: ImageRef = { hash: '3f9a2c1b7d04e8aa', ext: 'jpg', w: 640, h: 480 }
const IMG_B: ImageRef = { hash: '9c01aa22f3b6d710', ext: 'png', w: 800, h: 600 }
const CREATED = new Date(2020, 5, 10, 14, 30, 45, 123).getTime()
const EARLIER = new Date(2020, 5, 9, 9, 15).getTime()

const get = async () => (await m.db.entries.get('e'))!
/** What a sync does when the other device's version wins. */
async function otherDevice(change: Partial<Entry>): Promise<Entry> {
  const e = await get()
  await m.db.entries.put({ ...e, updatedAt: e.updatedAt + 5000, dirty: 0, ...change })
  return get()
}

describe('saveEdit', () => {
  let opened: Entry
  beforeEach(async () => {
    await m.db.entries.clear()
    await m.db.entries.add({ ...makeEntry('first', CREATED, 'e', [IMG_A]), dirty: 0 })
    opened = await get()
  })

  it('saves when nothing changed underneath', async () => {
    expect(await m.saveEdit(opened, { text: 'mine', images: [IMG_A, IMG_B], time: EARLIER })).toBeNull()
    expect(await get()).toMatchObject({ text: 'mine', images: [IMG_A, IMG_B], day: '2020-06-09', prevDay: '2020-06-10', dirty: 1 })
  })

  it.each<[string, Partial<Entry>]>([
    ['text', { text: 'theirs' }],
    ['photos', { images: [IMG_B] }],
    ['time', { createdAt: EARLIER }],
  ])('newer %s stops the save: nothing is written and the newer version is returned', async (_, change) => {
    const newer = await otherDevice(change)
    expect(await m.saveEdit(opened, { text: 'mine', images: [IMG_A], time: CREATED })).toEqual(newer)
    expect(await get()).toEqual(newer)
  })

  it('"save mine" (the version shown becomes the base) replaces it, time and photos included', async () => {
    await otherDevice({ text: 'theirs', images: [IMG_B], createdAt: EARLIER })
    const shown = (await m.saveEdit(opened, { text: 'mine', images: [IMG_A], time: CREATED })) as Entry
    expect(await m.saveEdit(shown, { text: 'mine', images: [IMG_A], time: CREATED })).toBeNull()
    const got = await get()
    expect(got).toMatchObject({ text: 'mine', images: [IMG_A], day: '2020-06-10', hour: 14, minute: 14 * 60 + 30, dirty: 1 })
    expect(got.updatedAt).toBeGreaterThan(shown.updatedAt)
  })

  it('"save mine" stops again when yet another version arrived after the one shown', async () => {
    await otherDevice({ text: 'theirs' })
    const shown = (await m.saveEdit(opened, { text: 'mine', images: [IMG_A] })) as Entry
    const third = await otherDevice({ text: 'theirs again' })
    expect(await m.saveEdit(shown, { text: 'mine', images: [IMG_A] })).toEqual(third)
    expect((await get()).text).toBe('theirs again')
  })

  it('an untouched box never undoes the newer version, and does not ask', async () => {
    const newer = await otherDevice({ text: 'theirs' })
    expect(await m.saveEdit(opened, { text: 'first', images: [IMG_A], time: new Date(2020, 5, 10, 14, 30).getTime() })).toBeNull()
    expect(await get()).toEqual(newer)
  })

  it('does not ask when both versions say the same, or when only the stamp is newer', async () => {
    const same = await otherDevice({ text: 'mine' })
    expect(await m.saveEdit(opened, { text: ' mine ', images: [IMG_A] })).toBeNull()
    expect(await get()).toEqual(same)
    await m.db.entries.put(opened)
    await otherDevice({})
    expect(await m.saveEdit(opened, { text: 'mine', images: [IMG_A] })).toBeNull()
    expect(await get()).toMatchObject({ text: 'mine', dirty: 1 })
  })

  it('writes nothing to an entry deleted meanwhile, or for an empty text or a time that is not allowed', async () => {
    expect(await m.saveEdit(opened, { text: '  ', images: [] })).toBeNull()
    expect(await m.saveEdit(opened, { text: 'mine', images: [], time: Number.NaN })).toBeNull()
    expect(await m.saveEdit(opened, { text: 'mine', images: [], time: Date.now() + 3_600_000 })).toBeNull()
    expect(await get()).toEqual(opened)
    const deleted = await otherDevice({ deleted: 1 })
    expect(await m.saveEdit(opened, { text: 'mine', images: [IMG_A] })).toBe(m.GONE)
    expect(await m.saveEdit(opened, { text: 'first', images: [IMG_A] })).toBeNull() // nothing was changed: nothing to keep
    expect(await get()).toEqual(deleted)
  })

  it.each([
    ['the old entry’s time', null, CREATED],
    ['the picked time', EARLIER, EARLIER],
    ['the old entry’s time when the picked one is in the future', Date.now() + 3_600_000, CREATED],
  ])('an edit whose entry is gone can be saved as a new entry, at %s', async (_, time, createdAt) => {
    const added = (await m.saveEditAsNew({ base: opened, text: ' rescued #work ', photos: [IMG_B], time }))!
    expect(added.id).not.toBe('e')
    expect(await m.db.entries.get(added.id)).toMatchObject({ text: 'rescued #work', tags: ['work'], images: [IMG_B], createdAt, deleted: 0, dirty: 1 })
  })
})

describe('saveNote', () => {
  beforeEach(async () => {
    await m.db.entries.clear()
    await m.db.entries.add({ ...makeEntry('=@sam likes tea', CREATED, 'e'), dirty: 0 })
  })

  it('saves the fact behind its marker; under the new name when the person was renamed meanwhile', async () => {
    expect(await m.saveNote('e', 'likes tea', 'likes coffee ')).toBeNull()
    expect(await get()).toMatchObject({ text: '=@sam likes coffee', dirty: 1 })
    await otherDevice({ text: '=@samuel likes coffee' })
    expect(await m.saveNote('e', 'likes coffee', 'likes water')).toBeNull()
    expect((await get()).text).toBe('=@samuel likes water')
  })

  it('a newer fact stops the save and is returned; saving over the one shown works', async () => {
    const newer = await otherDevice({ text: '=@sam likes juice' })
    expect(await m.saveNote('e', 'likes tea', 'likes coffee')).toBe('likes juice')
    expect(await m.saveNote('e', 'likes tea', 'likes tea')).toBeNull() // untouched
    expect(await get()).toEqual(newer)
    expect(await m.saveNote('e', 'likes juice', 'likes coffee')).toBeNull()
    expect((await get()).text).toBe('=@sam likes coffee')
  })
})

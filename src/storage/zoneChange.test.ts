import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as m from '../lib/db'
import { type Entry, type ImageRef, dayKey, makeEntry } from '../lib/entry'
import { memoryLocal, memoryStore } from './memory'
import { emptySyncState, syncOnce } from './sync'
import type { SyncState } from './types'

/*
 * This device itself changes time zone (a trip, a new Windows setting) between writing an entry and editing it. Uses the
 * real edit functions (lib/db.ts), a real change of TZ and the real sync. Tests start in UTC, see package.json.
 */

const HOME_ZONE = process.env.TZ
const IMG: ImageRef = { hash: '3f9a2c1b7d04e8aa', ext: 'jpg', w: 640, h: 480 }
const DAY8 = '2026/2026-11-08.md'
const DAY9 = '2026/2026-11-09.md'
const LATE = Date.UTC(2026, 10, 8, 23, 30) // Nov 8, 11:30 PM at home; Nov 9, 1:30 AM two hours east
const TEXT = 'late #work !"Trip" +"Book"'

/** Two hours east of home (the sign in these names is reversed). */
function travelEast() {
  process.env.TZ = 'Etc/GMT-2'
  expect(dayKey(LATE)).toBe('2026-11-09') // the zone change really took effect
}

function journal() {
  const store = memoryStore()
  let state: SyncState = emptySyncState()
  return {
    store,
    async sync() {
      const local = memoryLocal(await m.db.entries.toArray())
      const r = await syncOnce(local, store, state)
      state = r.state
      await m.db.entries.bulkPut([...local.entries.values()])
      return r.report
    },
    holding: (id: string) => [...store.files].filter(([, f]) => f.content.includes(`id:${id}`)).map(([p]) => p),
  }
}

const get = async (id: string) => (await m.db.entries.get(id))!

describe('an edit after this device changed time zone', () => {
  beforeEach(async () => { await m.db.entries.clear() })
  afterEach(() => { process.env.TZ = HOME_ZONE })

  const edits: [string, () => Promise<unknown>, (e: Entry) => unknown, unknown][] = [
    ['text', () => m.updateEntryText('z1', 'changed'), (e) => e.text, 'changed'],
    ['text and photos', () => m.updateEntry('z1', 'changed', [IMG]), (e) => [e.text, e.images], ['changed', [IMG]]],
    ['photos', () => m.setEntryImages('z1', [IMG]), (e) => e.images, [IMG]],
    ['tag rename', () => m.renameTag('work', 'job'), (e) => e.tags, ['job']],
    ['event rename', () => m.renameEvent(['z1'], 'trip', 'Journey'), (e) => e.text.includes('!"Journey"'), true],
    ['tracking', () => m.setTracking('z1', 'done'), (e) => e.text !== TEXT, true],
  ]
  it.each(edits)('%s: the entry stays in the one day file it was written to', async (_, edit, read, expected) => {
    const j = journal()
    await m.db.entries.bulkAdd([makeEntry(TEXT, LATE, 'z1'), makeEntry('next', Date.UTC(2026, 10, 9, 9), 'n1')])
    await j.sync()
    travelEast()
    await edit()
    expect(read(await get('z1'))).toEqual(expected)
    await j.sync()
    expect(j.holding('z1')).toEqual([DAY8])
    expect(j.store.files.get(DAY8)!.content).toContain((await get('z1')).text)
    expect(await get('z1')).toMatchObject({ day: '2026-11-09', fileDay: '2026-11-08', dirty: 0 })
    expect(await j.sync()).toEqual({ read: expect.any(Number), written: 0, removed: 0, updatedLocally: 0 })

    // Back home, the next edit has nothing special to remember.
    process.env.TZ = HOME_ZONE
    await m.updateEntryText('z1', 'home again')
    expect(await get('z1')).toMatchObject({ day: '2026-11-08' })
    expect('fileDay' in (await get('z1'))).toBe(false)
    await j.sync()
    expect(j.holding('z1')).toEqual([DAY8])
  })

  it('an entry that never synced is written to one file', async () => {
    const j = journal()
    await m.db.entries.add(makeEntry('late', LATE, 'z1'))
    travelEast()
    await m.updateEntryText('z1', 'changed')
    await j.sync()
    expect(j.holding('z1')).toHaveLength(1)
  })

  it.each([
    ['the same day here', Date.UTC(2026, 10, 9, 8), DAY9],
    ['the day of its file', Date.UTC(2026, 10, 8, 12), DAY8],
    ['another day', Date.UTC(2026, 10, 6, 12), '2026/2026-11-06.md'],
  ])('a new time on %s, after a text edit or not, leaves it in one file', async (_, time, file) => {
    for (const id of ['z1', 'z2']) {
      const j = journal()
      await m.db.entries.clear()
      await m.db.entries.add(makeEntry('late', LATE, id))
      await j.sync()
      travelEast()
      if (id === 'z2') await m.updateEntryText(id, 'changed')
      expect(await m.updateEntry(id, 'moved', [], time)).toBe(true)
      await j.sync()
      const holding = j.holding(id)
      expect(holding).toHaveLength(1)
      // Already filed as Nov 8 and shown on Nov 9 (z2): a new time on Nov 9 is not a move, so it stays in its file.
      expect(holding).toEqual([id === 'z2' && file === DAY9 ? DAY8 : file])
      process.env.TZ = HOME_ZONE
    }
  })

  it('a time edit that has not synced yet, then a text edit in the new zone: written to its new day, gone from the old', async () => {
    const j = journal()
    await m.db.entries.bulkAdd([
      makeEntry('moved', Date.UTC(2026, 10, 5, 12), 'z1'),
      makeEntry('fifth', Date.UTC(2026, 10, 5, 13), 'f1'),
      makeEntry('next', Date.UTC(2026, 10, 9, 9), 'n1'), // so the Nov 9 file is already there
    ])
    await j.sync()
    await m.updateEntry('z1', 'moved', [], LATE)
    travelEast()
    await m.updateEntryText('z1', 'moved, edited')
    await j.sync()
    expect(j.holding('z1')).toEqual([DAY9])
    expect(j.store.files.get(DAY9)!.content).toContain('moved, edited')
    expect(j.holding('f1')).toEqual(['2026/2026-11-05.md'])
  })
})

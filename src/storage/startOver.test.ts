import { describe, expect, it } from 'vitest'
import { memoryStore } from './memory'
import { NOTE_PATH, NO_MARKER, RESET_PATH, eraseStorage, newResetId, readMarker, readNote, resetAction, seenAfter } from './startOver'
import { purgedJson } from '../lib/purge'
import { PURGED_PATH } from './sync'
import type { FileStore } from './types'

const M = { id: 'm2', at: 5 }

describe('resetAction', () => {
  it('a device that just connected (never synced here) only remembers: connecting keeps its entries', () => {
    expect(resetAction(undefined, null, false)).toBe('remember')
    expect(resetAction(undefined, M, false)).toBe('remember')
  })

  it('a device that synced here with an older version clears when there is a marker (the phone of 2026-11-12)', () => {
    expect(resetAction(undefined, M, true)).toBe('clear')
    expect(resetAction(undefined, null, true)).toBe('remember')
  })

  it('a new marker clears a device that had seen none or an older one', () => {
    expect(resetAction([NO_MARKER], M, true)).toBe('clear')
    expect(resetAction(['m1'], M, true)).toBe('clear')
    expect(resetAction([NO_MARKER], M, false)).toBe('clear')
  })

  it('the same marker, or no marker, changes nothing', () => {
    expect(resetAction(['m2'], M, true)).toBe('none')
    expect(resetAction([NO_MARKER], null, true)).toBe('none')
    expect(resetAction(['m1'], null, true)).toBe('none') // marker removed by hand: never a reason to erase
  })

  it('remembers every marker it acted on, and the earlier ones a marker names; an old one that comes back changes nothing', () => {
    expect(seenAfter(undefined, null)).toEqual([NO_MARKER])
    expect(seenAfter(['m1'], M)).toEqual(['m1', 'm2'])
    expect(seenAfter(['none', 'm1'], { ...M, before: ['m0', 'm1'] })).toEqual(['none', 'm1', 'm2', 'm0'])
    expect(resetAction(['m1', 'm2'], { id: 'm1', at: 1 }, true)).toBe('none')
    expect(resetAction(['m1', 'm2'], { id: 'm3', at: 1 }, true)).toBe('clear')
  })

  it('makes a different id each time', () => {
    expect(newResetId()).not.toBe(newResetId())
  })
})

describe('readMarker', () => {
  it('reads a valid marker and ignores missing or damaged ones', async () => {
    expect(await readMarker(memoryStore())).toBeNull()
    expect(await readMarker(memoryStore({ [RESET_PATH]: JSON.stringify(M) }))).toEqual(M)
    expect(await readMarker(memoryStore({ [RESET_PATH]: 'not json' }))).toBeNull()
    expect(await readMarker(memoryStore({ [RESET_PATH]: '{"id":""}' }))).toBeNull()
    expect(await readMarker(memoryStore({ [RESET_PATH]: '{"id":"m2","at":5,"before":["m1",7,""]}' }))).toEqual({ ...M, before: ['m1'] })
    expect(await readMarker(memoryStore({ [RESET_PATH]: '{"id":"m2","at":5,"before":"m1"}' }))).toEqual(M)
  })
})

describe('eraseStorage', () => {
  it('removes the journal and photos, keeps other files, and leaves a marker', async () => {
    const store = memoryStore({
      '2026/2026-11-08.md': 'day', '2025/2025-01-01.md': 'old', '.meta/tombstones.json': '{}', 'notes.md': 'not ours',
    })
    store.blobs.set('2026/images/0123456789abcdef.jpg', new Blob(['x']))
    store.blobs.set('.thumbs/0123456789abcdef.webp', new Blob(['t']))
    const marker = await eraseStorage(store, 'abc', 42)
    expect(marker).toEqual({ id: 'abc', at: 42 })
    expect([...store.files.keys()].sort()).toEqual([RESET_PATH, 'notes.md'])
    expect(store.blobs.size).toBe(0)
    expect(await readMarker(store)).toEqual(marker)
  })

  it('keeps the list of what was erased for good, ids only, also when it breaks off before the marker (N6)', async () => {
    const files = { '2026/2026-11-08.md': 'day', '.meta/tombstones.json': '{"b":1}', [PURGED_PATH]: '["b"]' }
    const store = memoryStore(files)
    await eraseStorage(store, 'abc', 42, undefined, ['c', 'a', 'b'])
    expect([...store.files.keys()].sort()).toEqual([PURGED_PATH, RESET_PATH])
    expect(store.files.get(PURGED_PATH)!.content).toBe(purgedJson(['a', 'b', 'c']))

    const full = memoryStore(files)
    const write = async (p: string, t: string) => { if (p === RESET_PATH) throw new Error('offline'); return full.write(p, t) }
    await expect(eraseStorage({ ...full, write }, 'abc', 42)).rejects.toThrow('offline')
    expect(full.files.get(PURGED_PATH)!.content).toBe(purgedJson(['b']))
  })

  it('changes nothing when the list of what was erased for good can\'t be read', async () => {
    const full = memoryStore({ '2026/2026-11-08.md': 'day', [PURGED_PATH]: '["b"]' })
    const read = async (p: string) => { if (p === PURGED_PATH) throw new Error('offline'); return full.read(p) }
    await expect(eraseStorage({ ...full, read }, 'abc', 42)).rejects.toThrow('offline')
    expect([...full.files.keys()].sort()).toEqual([PURGED_PATH, '2026/2026-11-08.md'].sort())
  })

  it('names the earlier start-overs in the new marker: the one in storage, those it named, and those this device knows', async () => {
    const store = memoryStore({ [RESET_PATH]: JSON.stringify({ ...M, before: ['m1'] }) })
    expect(await eraseStorage(store, 'm3', 42, [NO_MARKER, 'm0', 'm2'])).toEqual({ id: 'm3', at: 42, before: ['m2', 'm1', 'm0'] })
    expect((await readMarker(store))?.before).toEqual(['m2', 'm1', 'm0'])
  })

  it('leaves a note before anything is emptied, and takes it away only after the marker is there', async () => {
    const full = memoryStore({ '2026/2026-11-08.md': 'day' })
    const steps: string[] = []
    const store: FileStore = {
      ...full,
      write: async (p, t) => { steps.push(`write ${p}`); return full.write(p, t) },
      remove: async (p) => { steps.push(`remove ${p}`); return full.remove(p) },
      removeAll: async () => { steps.push(`empty, note ${await readNote(full)}`); return full.removeAll() },
    }
    await eraseStorage(store, 'm3')
    expect(steps).toEqual([`write ${NOTE_PATH}`, 'empty, note m3', `write ${RESET_PATH}`, `remove ${NOTE_PATH}`])
  })

  it('a note that cannot be taken away afterwards is no failure; a damaged one is no note', async () => {
    const store = { ...memoryStore(), remove: async () => { throw new Error('offline') } }
    expect(await eraseStorage(store, 'm3', 42)).toEqual({ id: 'm3', at: 42 })
    for (const text of ['', '{', 'null', '{"id":7}']) expect(await readNote(memoryStore({ [NOTE_PATH]: text }))).toBeNull()
  })

  it('refuses, changing nothing, when the storage can\'t be emptied', async () => {
    const full = memoryStore({ '2026/2026-11-08.md': 'day' })
    const store: FileStore = { list: full.list, read: full.read, write: full.write, remove: full.remove }
    await expect(eraseStorage(store, 'x')).rejects.toThrow(/can’t be emptied/)
    expect([...full.files.keys()]).toEqual(['2026/2026-11-08.md'])
  })
})

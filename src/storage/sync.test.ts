import { describe, expect, it } from 'vitest'
import { type Entry, type ImageRef, makeEntry, withDerived } from '../lib/entry'
import { serializeDay } from '../lib/markdown'
import { scrubEntry } from '../lib/purge'
import { retimeEntry } from '../lib/retime'
import { memoryLocal, memoryStore } from './memory'
import { dayFromPath, emptySyncState, PURGED_PATH, sameVersion, syncOnce, TOMBSTONES_PATH } from './sync'
import type { FileStore, SyncState } from './types'

const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).getTime()
/** An edit stamp later than every entry's creation, so it wins a merge the way a real edit does. */
const S = (n: number) => at(20, 0) + n

/** A simulated device: its own local database and its own sync state. */
function device(initial: Entry[] = []) {
  const local = memoryLocal(initial)
  let state: SyncState = emptySyncState()
  return {
    local,
    async sync(store: FileStore) {
      const r = await syncOnce(local, store, state)
      state = r.state
      return r.report
    },
    live: () => [...local.entries.values()].filter((e) => !e.deleted).map((e) => e.text).sort(),
    add(text: string, ts: number, id: string) { local.entries.set(id, makeEntry(text, ts, id)) },
    edit(id: string, text: string, ts: number) {
      const e = local.entries.get(id)!
      local.entries.set(id, { ...makeEntry(text, e.createdAt, id), updatedAt: ts })
    },
    /** Give an entry another time, the way the editor does (retimeEntry). */
    move(id: string, createdAt: number, stamp: number) {
      local.entries.set(id, retimeEntry(local.entries.get(id)!, createdAt, stamp))
    },
    remove(id: string, ts: number) {
      const e = local.entries.get(id)!
      local.entries.set(id, { ...e, deleted: 1, dirty: 1, updatedAt: ts })
    },
  }
}

describe('dayFromPath', () => {
  it('accepts only well-formed day files', () => {
    expect(dayFromPath('2026/2026-11-08.md')).toBe('2026-11-08')
    expect(dayFromPath('2025/2026-11-08.md')).toBeNull()
    expect(dayFromPath('notes.md')).toBeNull()
  })
})

describe('syncOnce', () => {
  it('first sync writes one file per day; a second sync does nothing', async () => {
    const store = memoryStore()
    const a = device([makeEntry('one', at(7, 9), 'a1'), makeEntry('two', at(8, 9), 'a2'), makeEntry('three', at(8, 10), 'a3')])
    const r1 = await a.sync(store)
    expect([...store.files.keys()].sort()).toEqual(['2026/2026-11-07.md', '2026/2026-11-08.md'])
    expect(r1.written).toBe(2)
    expect([...a.local.entries.values()].every((e) => e.dirty === 0)).toBe(true)
    const r2 = await a.sync(store)
    expect(r2).toEqual({ read: 0, written: 0, removed: 0, updatedLocally: 0 })
  })

  it('a new, empty storage gets everything even when nothing is dirty', async () => {
    const a = device([{ ...makeEntry('old', at(1, 9), 'x'), dirty: 0 }])
    const store = memoryStore()
    await a.sync(store)
    expect(store.files.has('2026/2026-11-01.md')).toBe(true)
  })

  it('two devices sharing storage see each other’s entries, including offline edits', async () => {
    const store = memoryStore()
    const a = device()
    const b = device()
    a.add('from windows', at(8, 9), 'w1')
    await a.sync(store)
    await b.sync(store)
    expect(b.live()).toEqual(['from windows'])

    a.add('windows offline', at(8, 10), 'w2')
    b.add('android offline', at(8, 10, 5), 'p1')
    await a.sync(store)
    await b.sync(store)
    await a.sync(store)
    expect(a.live()).toEqual(['android offline', 'from windows', 'windows offline'])
    expect(b.live()).toEqual(a.live())
  })

  it('catch-up: an entry written now for a past day goes into that day’s file, in time order, and to the other device', async () => {
    const store = memoryStore()
    const a = device()
    const b = device()
    a.add('morning', at(7, 9), 'm1')
    a.add('evening', at(7, 20), 'm2')
    await a.sync(store)
    await b.sync(store)
    // the way addEntry(text, images, at) makes it: created on the 7th, updated (written) days later
    a.local.entries.set('c1', { ...makeEntry('forgot lunch', at(7, 14, 37), 'c1'), updatedAt: S(1) })
    await a.sync(store)
    expect([...store.files.keys()]).toEqual(['2026/2026-11-07.md'])
    const content = store.files.get('2026/2026-11-07.md')!.content
    expect(content.indexOf('morning')).toBeLessThan(content.indexOf('forgot lunch'))
    expect(content.indexOf('forgot lunch')).toBeLessThan(content.indexOf('evening'))
    await b.sync(store)
    expect(b.live()).toEqual(['evening', 'forgot lunch', 'morning'])
    expect(b.local.entries.get('c1')!.day).toBe('2026-11-07')
  })

  // A wrong clock (docs/LIMITS-AND-IDEAS.md): the newest stamp wins, whatever the true order was. These pin what holds then.
  it('a clock that is ahead: its older edit wins on both devices, and the next edit made on top of it wins again', async () => {
    const store = memoryStore()
    const a = device([makeEntry('first', at(8, 9), 'x')])
    const b = device()
    await a.sync(store)
    await b.sync(store)
    b.edit('x', 'older edit, fast clock', S(1_000_000))
    a.edit('x', 'newer edit, right clock', S(10))
    await a.sync(store)
    await b.sync(store)
    await a.sync(store)
    expect([a.live(), b.live()]).toEqual([['older edit, fast clock'], ['older edit, fast clock']])
    a.edit('x', 'edited after seeing it', a.local.entries.get('x')!.updatedAt + 1) // nextStamp in lib/db.ts, clock far behind the stamp
    await a.sync(store)
    await b.sync(store)
    expect(b.live()).toEqual(['edited after seeing it'])
  })

  it('two different edits with the same stamp: both devices end up with the one that synced first', async () => {
    const store = memoryStore()
    const a = device([makeEntry('first', at(8, 9), 'x')])
    const b = device()
    await a.sync(store)
    await b.sync(store)
    const far = Date.now() + 1000 * 86_400_000
    a.edit('x', 'edit on a', far)
    b.edit('x', 'edit on b', far)
    await a.sync(store)
    await b.sync(store)
    await a.sync(store)
    expect([a.live(), b.live()]).toEqual([['edit on a'], ['edit on a']])
    expect((await b.sync(store)).written).toBe(0) // settled: no going back and forth
    expect((await a.sync(store)).written).toBe(0)
  })

  it('edits and deletions propagate; an emptied day file is removed', async () => {
    const store = memoryStore()
    const a = device()
    const b = device()
    a.add('draft', at(8, 9), 'e1')
    a.add('other day', at(9, 9), 'e2')
    await a.sync(store)
    await b.sync(store)

    b.edit('e1', 'final', at(8, 12))
    await b.sync(store)
    await a.sync(store)
    expect(a.live()).toEqual(['final', 'other day'])

    a.remove('e2', at(9, 12))
    await a.sync(store)
    expect(store.files.has('2026/2026-11-09.md')).toBe(false)
    expect(JSON.parse(store.files.get(TOMBSTONES_PATH)!.content)).toEqual({ e2: at(9, 12) })
    await b.sync(store)
    expect(b.live()).toEqual(['final'])
  })

  it('a tombstones.json that is valid JSON but not an object of times counts as empty, and sync goes on', async () => {
    for (const bad of ['null', '[5]', '"e1"', '42', 'true']) {
      const store = memoryStore({ [TOMBSTONES_PATH]: bad })
      const a = device()
      a.add('kept', at(8, 9), 'e1')
      await a.sync(store)
      expect(a.live()).toEqual(['kept'])
      expect(store.files.get('2026/2026-11-08.md')?.content).toContain('kept')
      expect(store.files.get(TOMBSTONES_PATH)!.content).toBe(bad) // nothing to record: left as it was
    }
    // Only entries with a number are kept; the file is rewritten without the others when it is next written.
    const store = memoryStore({ [TOMBSTONES_PATH]: JSON.stringify({ e1: 'soon', e2: at(9, 12), e3: null }) })
    const a = device()
    a.add('kept', at(8, 9), 'e1')
    a.add('gone', at(9, 9), 'e2')
    await a.sync(store)
    expect(a.live()).toEqual(['kept'])
    expect(JSON.parse(store.files.get(TOMBSTONES_PATH)!.content)).toEqual({ e2: at(9, 12) })
  })

  it('picks up entries typed into the files by hand and gives them ids', async () => {
    const store = memoryStore({ '2026/2026-11-08.md': '# Sunday\n\n## 14:30\nWritten in a text editor #manual\n' })
    const a = device()
    const r = await a.sync(store)
    expect(r.updatedLocally).toBe(1)
    expect(a.live()).toEqual(['Written in a text editor #manual'])
    expect(store.files.get('2026/2026-11-08.md')!.content).toMatch(/## 14:30 <!-- id:\S+ created:\d+ updated:\d+ -->/)
    // and syncing again doesn't duplicate it
    await a.sync(store)
    await a.sync(store)
    expect(a.live()).toHaveLength(1)
  })

  it('accepts edits made to existing entries directly in the file', async () => {
    const store = memoryStore()
    const a = device([makeEntry('original text #old', at(8, 9), 'x')])
    await a.sync(store)
    const path = '2026/2026-11-08.md'
    await store.write(path, store.files.get(path)!.content.replace('original text #old', 'edited in Notepad\nsecond line #new'))
    const r = await a.sync(store)
    const x = a.local.entries.get('x')!
    expect(x.text).toBe('edited in Notepad\nsecond line #new')
    expect(x.tags).toEqual(['new'])
    expect(x.updatedAt).toBeGreaterThan(at(8, 9))
    expect(r.updatedLocally).toBe(1)
    // the file keeps the edit and records the new stamp, so other devices take it too
    expect(store.files.get(path)!.content).toContain('edited in Notepad')
    expect(store.files.get(path)!.content).toContain(`updated:${x.updatedAt}`)
    const b = device()
    await b.sync(store)
    expect(b.live()).toEqual(['edited in Notepad\nsecond line #new'])
  })

  it('an edit made in the app after the file was last written still wins over the old file', async () => {
    const store = memoryStore()
    const a = device([makeEntry('v1', at(8, 9), 'x')])
    const b = device()
    await a.sync(store)
    await b.sync(store)
    a.edit('x', 'v2 from app', at(8, 10))
    await a.sync(store)
    await b.sync(store) // b's local is v1 with the old stamp; the file has v2 with a newer stamp
    expect(b.live()).toEqual(['v2 from app'])
  })

  describe('a damaged day file', () => {
    const path = '2026/2026-11-08.md'
    const HEAD = /## 10:00 <!--.*-->/

    /** Two entries on two devices, then the file is changed by `damage`. */
    async function damaged(damage: (s: string) => string) {
      const store = memoryStore()
      const a = device([makeEntry('first', at(8, 9), 'x'), makeEntry('second\nline two', at(8, 10), 'y')])
      const b = device()
      await a.sync(store)
      await b.sync(store)
      const good = store.files.get(path)!.content
      const bad = damage(good)
      expect(bad).not.toBe(good)
      await store.write(path, bad)
      return { store, a, b, good }
    }

    it.each<[string, (s: string) => string]>([
      ['a heading whose text is gone', (s) => s.replace('second\nline two', '')],
      ['only zero bytes for a text', (s) => s.replace('second\nline two', '\0'.repeat(9))],
      ['cut off after a heading', (s) => s.slice(0, s.indexOf('second'))],
      ['cut off inside a heading', (s) => s.slice(0, s.indexOf('## 10:00') + 20)],
      ['a heading without its end', (s) => s.replace(HEAD, (h) => h.replace(' -->', ''))],
      ['a heading without ##', (s) => s.replace(HEAD, (h) => h.slice(3))],
      ['a heading with a damaged stamp', (s) => s.replace(HEAD, (h) => h.replace('updated:', 'updted:'))],
    ])('%s: the entries stay as they were and the file is repaired', async (_what, damage) => {
      const { store, a, b, good } = await damaged(damage)
      expect(await a.sync(store)).toMatchObject({ updatedLocally: 0, written: 1 })
      expect(a.live()).toEqual(['first', 'second\nline two'])
      expect(store.files.get(path)!.content).toBe(good)
      await b.sync(store)
      expect(b.live()).toEqual(a.live())
      expect(await a.sync(store)).toMatchObject({ written: 0 })
    })

    it('an edit below a damaged heading still counts', async () => {
      const { store, a } = await damaged((s) => s.replace(HEAD, (h) => h.replace(' -->', '')).replace('second', 'second, edited'))
      await a.sync(store)
      expect(a.live()).toEqual(['first', 'second, edited\nline two'])
    })

    it('a damaged stamp does not beat a later edit made here', async () => {
      const { store, a } = await damaged((s) => s.replace(HEAD, (h) => h.replace('updated:', 'updted:')))
      a.edit('y', 'edited here', S(1))
      await a.sync(store)
      expect(a.live()).toEqual(['edited here', 'first'])
    })

    it('a text blanked in a version newer than this device has: the device that wrote it brings it back', async () => {
      const { store, a, b } = await damaged((s) => `${s}\n`)
      a.edit('y', 'newest', S(1))
      await a.sync(store)
      await store.write(path, store.files.get(path)!.content.replace('newest', ''))
      for (const d of [b, a, b, a]) await d.sync(store)
      expect([a.live(), b.live()]).toEqual([['first', 'newest'], ['first', 'newest']])
      expect([(await a.sync(store)).written, (await b.sync(store)).written]).toEqual([0, 0])
    })

    it('an entry that builds up to 27 blanked on another device: the two do not take turns writing the file', async () => {
      const { store, a, b } = await damaged((s) => `${s}\n`)
      a.edit('y', '', S(1))
      for (const d of [a, b, a, b]) await d.sync(store)
      expect([(await a.sync(store)).written, (await b.sync(store)).written]).toEqual([0, 0])
      expect(b.live()).toEqual(a.live())
    })

    it('a device that does not have the entry does not fight over a blank one', async () => {
      const { store, a } = await damaged((s) => s.replace('second\nline two', ''))
      const c = device()
      expect(await c.sync(store)).toMatchObject({ written: 0 })
      await a.sync(store)
      await c.sync(store)
      expect(c.live()).toEqual(['first', 'second\nline two'])
      expect([(await a.sync(store)).written, (await c.sync(store)).written]).toEqual([0, 0])
    })

    it('a text removed above photos is still an edit', async () => {
      const store = memoryStore()
      const a = device([makeEntry('caption', at(8, 9), 'x', [{ hash: '3f9a2c1b7d04e8aa', ext: 'jpg', w: 1, h: 1 }])])
      await a.sync(store)
      await store.write(path, store.files.get(path)!.content.replace('caption\n', ''))
      await a.sync(store)
      expect(a.local.entries.get('x')).toMatchObject({ text: '', images: [{ hash: '3f9a2c1b7d04e8aa' }] })
    })
  })

  it('removing an entry by hand is not treated as a deletion', async () => {
    const store = memoryStore()
    const a = device([makeEntry('keep me', at(8, 9), 'x'), makeEntry('other', at(8, 10), 'y')])
    await a.sync(store)
    const path = '2026/2026-11-08.md'
    const content = store.files.get(path)!.content
    await store.write(path, content.slice(0, content.indexOf('## 09:00')))
    await a.sync(store)
    expect(a.live()).toEqual(['keep me', 'other'])
    expect(store.files.get(path)!.content).toContain('keep me')
  })

  describe('a day file with text but no entry the app can read', () => {
    const path = '2026/2026-11-08.md'
    const notes = '# My Sunday\n\nA few lines typed by hand, with no time heading.\n\n## 9.30\nnot a time the app knows\n'

    it('is left alone, not removed', async () => {
      const store = memoryStore({ [path]: notes })
      const a = device([makeEntry('another day', at(9, 9), 'a1')])
      expect(await a.sync(store)).toMatchObject({ removed: 0 })
      expect(store.files.get(path)?.content).toBe(notes)
      expect(await a.sync(store)).toEqual({ read: 0, written: 0, removed: 0, updatedLocally: 0 }) // and not read again
      expect(a.live()).toEqual(['another day'])
    })

    it('is still there after an entry for that day was written and deleted here before any sync of it', async () => {
      const store = memoryStore({ [path]: notes })
      const a = device()
      await a.sync(store) // the file is now "unchanged since the last sync"
      a.add('written and deleted', at(8, 9), 'x')
      a.remove('x', S(1))
      expect(await a.sync(store)).toMatchObject({ removed: 0 })
      expect(store.files.get(path)?.content).toBe(notes)
    })

    it('an empty file, and one whose entries were all deleted, are removed as before', async () => {
      const store = memoryStore({ [path]: '\n\n' })
      const a = device([makeEntry('only', at(9, 9), 'x')])
      expect(await a.sync(store)).toMatchObject({ removed: 1 })
      a.remove('x', S(1))
      expect(await a.sync(store)).toMatchObject({ removed: 1 })
      expect([...store.files.keys()].filter((p) => p.endsWith('.md'))).toEqual([])
    })
  })

  it('ignores unrelated files in the folder', async () => {
    const store = memoryStore({ 'README.md': 'hello', '2026/notes.txt': 'x' })
    const a = device([makeEntry('one', at(8, 9), 'a1')])
    await a.sync(store)
    expect(store.files.get('README.md')!.content).toBe('hello')
    expect(a.live()).toEqual(['one'])
  })

  it('never overwrites an edit made while a sync was running', async () => {
    const store = memoryStore()
    const a = device([makeEntry('v1', at(8, 9), 'x')])
    const realWrite = store.write.bind(store)
    store.write = async (path, content) => {
      a.edit('x', 'v2 typed during sync', at(8, 9, 30)) // user edits while files are being written
      return realWrite(path, content)
    }
    await a.sync(store)
    const x = a.local.entries.get('x')!
    expect(x.text).toBe('v2 typed during sync')
    expect(x.dirty).toBe(1) // still pending, goes out next sync
    store.write = realWrite
    await a.sync(store)
    expect(store.files.get('2026/2026-11-08.md')!.content).toContain('v2 typed during sync')
  })

  describe('images edited by hand', () => {
    const A: ImageRef = { hash: '3f9a2c1b7d04e8aa', ext: 'jpg', w: 640, h: 480 }
    const B: ImageRef = { hash: '9c01aa22f3b6d710', ext: 'png', w: 800, h: 600 }
    const path = '2026/2026-11-08.md'

    it('an image line removed by hand wins and is not written back', async () => {
      const store = memoryStore()
      const a = device([makeEntry('two photos', at(8, 9), 'x', [A, B])])
      await a.sync(store)
      const content = store.files.get(path)!.content
      await store.write(path, content.replace('![800x600](images/9c01aa22f3b6d710.png)\n', ''))
      const r = await a.sync(store)
      const x = a.local.entries.get('x')!
      expect(x.images).toEqual([A])
      expect(x.updatedAt).toBeGreaterThan(at(8, 9))
      expect(r.updatedLocally).toBe(1)
      expect(store.files.get(path)!.content).not.toContain('9c01aa22f3b6d710')
      // another device takes the edit too
      const b = device()
      await b.sync(store)
      expect(b.local.entries.get('x')!.images).toEqual([A])
    })

    it('an image line added by hand (text unchanged) counts as a change', async () => {
      const store = memoryStore()
      const a = device([makeEntry('no photos yet', at(8, 9), 'x')])
      await a.sync(store)
      const content = store.files.get(path)!.content
      await store.write(path, content.replace('no photos yet\n', 'no photos yet\n\n![640x480](images/3f9a2c1b7d04e8aa.jpg)\n'))
      const r = await a.sync(store)
      expect(r.updatedLocally).toBe(1)
      expect(a.local.entries.get('x')!.images).toEqual([A])
      expect(a.local.entries.get('x')!.text).toBe('no photos yet')
    })

    it('images sync between devices, and an unchanged entry stays quiet', async () => {
      const store = memoryStore()
      const a = device([makeEntry('photo', at(8, 9), 'x', [A])])
      const b = device()
      await a.sync(store)
      await b.sync(store)
      expect(b.local.entries.get('x')!.images).toEqual([A])
      expect(await a.sync(store)).toEqual({ read: 0, written: 0, removed: 0, updatedLocally: 0 })
    })

    it('sameVersion compares images', () => {
      const e = makeEntry('same', at(8, 9), 'x', [A])
      expect(sameVersion(e, { ...e })).toBe(true)
      expect(sameVersion(e, { ...e, images: [B] })).toBe(false)
      expect(sameVersion(e, { ...e, images: undefined })).toBe(false)
      expect(sameVersion({ ...e, images: undefined }, { ...e, images: [] })).toBe(true)
    })
  })

  describe('an entry given another time', () => {
    const NEW_DAY = '2026/2026-11-09.md'
    const OLD_DAY = '2026/2026-11-08.md'

    it('moves to the new day’s file and leaves the old day’s file without it', async () => {
      const store = memoryStore()
      const a = device()
      a.add('stays', at(8, 9), 'e2')
      a.add('moves', at(8, 10), 'e1')
      await a.sync(store)

      a.move('e1', at(9, 7), S(1))
      const r = await a.sync(store)
      expect(store.files.get(NEW_DAY)!.content).toContain('id:e1')
      expect(store.files.get(OLD_DAY)!.content).not.toContain('id:e1')
      expect(store.files.get(OLD_DAY)!.content).toContain('id:e2')
      expect(r.written).toBe(2)
      expect('prevDay' in a.local.entries.get('e1')!).toBe(false) // done: cleared once synced
      expect(await a.sync(store)).toEqual({ read: 0, written: 0, removed: 0, updatedLocally: 0 })
    })

    it('removes the old day’s file when it was the only entry there', async () => {
      const store = memoryStore()
      const a = device()
      a.add('only one', at(8, 10), 'e1')
      await a.sync(store)
      a.move('e1', at(9, 7), S(1))
      const r = await a.sync(store)
      expect([...store.files.keys()].sort()).toEqual([NEW_DAY])
      expect(r.removed).toBe(1)
    })

    it('another device that had the old copy follows it to the new day', async () => {
      const store = memoryStore()
      const a = device()
      const b = device()
      a.add('moves', at(8, 10), 'e1')
      await a.sync(store)
      await b.sync(store)

      a.move('e1', at(9, 7), S(1))
      await a.sync(store)
      const filesAfterA = new Map([...store.files].map(([p, f]) => [p, f.content]))
      await b.sync(store)
      expect(b.local.entries.get('e1')!.day).toBe('2026-11-09')
      expect(b.local.entries.get('e1')!.createdAt).toBe(at(9, 7))
      expect(b.live()).toEqual(['moves'])
      // B's sync changed nothing in the files, and A learns nothing new either.
      expect(new Map([...store.files].map(([p, f]) => [p, f.content]))).toEqual(filesAfterA)
      await a.sync(store)
      expect(a.live()).toEqual(['moves'])
    })

    it('moved twice before a sync still clears the day that last reached a file, and moved back is fine', async () => {
      const store = memoryStore()
      const a = device()
      a.add('moves', at(8, 10), 'e1')
      a.add('stays', at(8, 11), 'e2')
      await a.sync(store)

      a.move('e1', at(9, 7), S(1))
      a.move('e1', at(10, 7), S(2))
      await a.sync(store)
      expect(store.files.get(OLD_DAY)!.content).not.toContain('id:e1')
      expect(store.files.has(NEW_DAY)).toBe(false) // never reached a file: no stray day
      expect(store.files.get('2026/2026-11-10.md')!.content).toContain('id:e1')

      a.move('e1', at(8, 8), S(3)) // back to its first day, earlier in the day
      await a.sync(store)
      expect([...store.files.keys()].sort()).toEqual([OLD_DAY])
      expect(store.files.get(OLD_DAY)!.content.indexOf('id:e1')).toBeLessThan(store.files.get(OLD_DAY)!.content.indexOf('id:e2'))
    })

    it('a new time on the same day just reorders that day’s file', async () => {
      const store = memoryStore()
      const a = device()
      a.add('first', at(8, 9), 'e1')
      a.add('second', at(8, 10), 'e2')
      await a.sync(store)
      a.move('e1', at(8, 11), S(1))
      await a.sync(store)
      const text = store.files.get(OLD_DAY)!.content
      expect(text.indexOf('id:e2')).toBeLessThan(text.indexOf('id:e1'))
      expect(store.files.size).toBe(1)
    })

    it('moving an entry before its first sync leaves no file for the day it never reached', async () => {
      const store = memoryStore()
      const a = device()
      a.add('draft', at(8, 10), 'e1')
      a.move('e1', at(9, 7), S(1))
      await a.sync(store)
      expect([...store.files.keys()]).toEqual([NEW_DAY])
    })

    it('an entry deleted after it was moved is gone from both days', async () => {
      const store = memoryStore()
      const a = device()
      a.add('moves', at(8, 10), 'e1')
      a.add('stays', at(8, 11), 'e2')
      await a.sync(store)
      a.move('e1', at(9, 7), S(1))
      a.remove('e1', S(2))
      await a.sync(store)
      expect(store.files.get(OLD_DAY)!.content).not.toContain('id:e1')
      expect(store.files.has(NEW_DAY)).toBe(false)
    })
  })

  describe('an old copy in another day’s file', () => {
    const OLD = '2026/2026-11-08.md'
    const NEW = '2026/2026-11-05.md'
    const files = (store: ReturnType<typeof memoryStore>, word: string) =>
      [...store.files].filter(([, f]) => f.content.includes(word)).map(([p]) => p)
    /** Two devices know the entry in its first day's file, next to another entry; one moves it, and its sync breaks off half-way. */
    const halfMoved = async () => {
      const store = memoryStore()
      const a = device([makeEntry('secret', at(8, 9), 'e'), makeEntry('stays', at(8, 10), 'k')])
      const b = device()
      await a.sync(store)
      await b.sync(store)
      a.move('e', at(5, 9), S(1))
      const write = store.write
      store.write = async (p, c) => { if (p === OLD) throw new Error('offline'); return write(p, c) }
      await expect(a.sync(store)).rejects.toThrow('offline')
      store.write = write
      expect(files(store, 'secret').sort()).toEqual([NEW, OLD])
      return { store, a, b }
    }

    it('is removed by the first device that hears of the move, although that file did not change', async () => {
      const { store, a, b } = await halfMoved()
      await b.sync(store)
      expect(files(store, 'secret')).toEqual([NEW])
      expect(files(store, 'stays')).toEqual([OLD])
      await a.sync(store)
      expect(await b.sync(store)).toMatchObject({ written: 0, removed: 0 })
      expect(await a.sync(store)).toMatchObject({ written: 0, removed: 0 })
      expect([a.live(), b.live()]).toEqual([['secret', 'stays'], ['secret', 'stays']])
    })

    it('is removed when the deletion is all a device hears of', async () => {
      const store = memoryStore()
      const a = device([makeEntry('secret', at(8, 9), 'e'), makeEntry('stays', at(8, 10), 'k')])
      await a.sync(store)
      await store.write(TOMBSTONES_PATH, JSON.stringify({ e: S(1) }))
      await a.sync(store)
      expect(files(store, 'secret')).toEqual([])
      expect(files(store, 'stays')).toEqual([OLD])
    })

    it.each<[string, (d: ReturnType<typeof device>) => void]>([
      ['edited', (d) => d.edit('e', 'secret, edited', S(5))],
      ['deleted', (d) => d.remove('e', S(5))],
      ['moved again', (d) => d.move('e', at(3, 9), S(5))],
    ])('is not left when the entry is %s here while the sync that brings the move is running', async (_what, act) => {
      const { store, a, b } = await halfMoved()
      await a.sync(store)
      const read = store.read
      store.read = async (p) => { if (p === NEW) act(b); return read(p) }
      await b.sync(store)
      store.read = read
      await b.sync(store)
      const left = b.local.entries.get('e')!.deleted ? 0 : 1
      expect(files(store, 'secret')).toHaveLength(left)
      await a.sync(store)
      b.remove('e', S(9))
      await b.sync(store)
      expect(files(store, 'secret')).toEqual([])
      expect(b.live()).toEqual(['stays'])
    })
  })

  it('a day file that is to be read again still counts as lost when it is gone from storage', async () => {
    const store = memoryStore()
    const local = memoryLocal([makeEntry('one', at(8, 9), 'e'), makeEntry('two', at(8, 10), 'k')])
    const { apply } = local
    local.apply = (u, b) => { // edited here while the sync was running
      local.entries.set('e', { ...makeEntry('one, edited', at(8, 9), 'e'), updatedAt: S(1) })
      return apply(u, b)
    }
    const { state } = await syncOnce(local, store, emptySyncState())
    local.apply = apply
    store.files.delete('2026/2026-11-08.md')
    let lost = 0
    await syncOnce(local, store, state, async () => { lost++ })
    expect(lost).toBe(1) // or the photos that went with it would not be looked for
  })

  describe('delete permanently (purge)', () => {
    /** What purgeLocal does on the device that erases the entry. */
    const purge = (d: ReturnType<typeof device>, id: string) =>
      d.local.entries.set(id, { ...scrubEntry(d.local.entries.get(id)!), dirty: 1 })
    const dayPath = '2026/2026-11-08.md'

    /** a wrote 'secret' and deleted it; b and c (stale) synced before; b also saw the deletion. */
    async function setup() {
      const store = memoryStore()
      const a = device()
      const b = device()
      const c = device()
      a.add('secret', at(8, 9), 'e1')
      a.add('keep', at(8, 10), 'e2')
      await a.sync(store)
      await b.sync(store)
      await c.sync(store)
      const oldDayFile = store.files.get(dayPath)!.content
      a.remove('e1', S(1))
      await a.sync(store)
      await b.sync(store)
      return { store, a, b, c, oldDayFile }
    }

    it('lists the id in purged.json, keeps the tombstone, and the other device erases its copy', async () => {
      const { store, a, b } = await setup()
      expect(b.local.entries.get('e1')!.text).toBe('secret') // a plain delete leaves the text on other devices
      purge(a, 'e1')
      await a.sync(store)
      expect(JSON.parse(store.files.get(PURGED_PATH)!.content)).toEqual(['e1'])
      expect(JSON.parse(store.files.get(TOMBSTONES_PATH)!.content)).toEqual({ e1: S(1) })
      await b.sync(store)
      const got = b.local.entries.get('e1')!
      expect(got.text).toBe('')
      expect(got.deleted).toBe(1)
      expect(got.purged).toBe(1)
      expect(b.live()).toEqual(['keep'])
      expect(JSON.stringify([...store.files.values()])).not.toContain('secret')
    })

    it('a stale device that still has it live, even edited after the deletion, ends up erased too', async () => {
      const { store, a, c } = await setup()
      c.edit('e1', 'secret, edited later', S(50)) // newer than the tombstone: a plain delete would lose to this edit
      purge(a, 'e1')
      await a.sync(store)
      await c.sync(store)
      expect(c.local.entries.get('e1')).toMatchObject({ text: '', deleted: 1, purged: 1 })
      await a.sync(store)
      expect(a.live()).toEqual(['keep'])
      expect(JSON.stringify([...store.files.values()])).not.toContain('edited later')
    })

    it('an old copy of the day file coming back does not bring the entry back', async () => {
      const { store, a, oldDayFile } = await setup()
      purge(a, 'e1')
      await a.sync(store)
      store.files.set(dayPath, { content: oldDayFile, rev: 'restored-by-a-sync-app' })
      await a.sync(store)
      expect(a.live()).toEqual(['keep'])
      expect(store.files.get(dayPath)!.content).not.toContain('secret')
    })

    it('purged.json is a growing list and nothing is written when nothing changed', async () => {
      const { store, a, b } = await setup()
      purge(a, 'e1')
      await a.sync(store)
      b.add('second', at(9, 9), 'e3')
      await b.sync(store)
      b.remove('e3', S(60))
      await b.sync(store)
      purge(b, 'e3')
      await b.sync(store)
      expect(JSON.parse(store.files.get(PURGED_PATH)!.content)).toEqual(['e1', 'e3'])
      await a.sync(store)
      // (it still reads tombstones.json and purged.json each time, like any sync; it writes and changes nothing)
      expect(await a.sync(store)).toMatchObject({ written: 0, removed: 0, updatedLocally: 0 })
      expect(a.local.entries.has('e3')).toBe(false) // a never had it, and a purged id creates no row
      expect(a.live()).toEqual(['keep'])
    })

    it('a plain delete does not write purged.json', async () => {
      const { store } = await setup()
      expect(store.files.has(PURGED_PATH)).toBe(false)
    })
  })

  // Tests run in UTC. A device in a time zone behind UTC wrote "late" at 11:30 PM on Nov 8 its time, so it is in the Nov 8
  // file; on this device the same moment is 1:30 AM on Nov 9. The entry must stay in the file it was written to.
  describe('an entry written in another time zone', () => {
    const DAY8 = '2026/2026-11-08.md'
    const DAY9 = '2026/2026-11-09.md'
    const late = () => makeEntry('late', at(9, 1, 30), 'z1')
    const elsewhere = (day: string, ...entries: Entry[]) => serializeDay(day, entries.map((e) => ({ ...e, day })))
    const setup = () => {
      const files = {
        [DAY8]: elsewhere('2026-11-08', makeEntry('evening', at(8, 20), 'y1'), late()),
        [DAY9]: serializeDay('2026-11-09', [makeEntry('next morning', at(9, 9), 'n1')]),
      }
      return { store: memoryStore(files), files, b: device() }
    }

    it('stays in the day file it was read from: nothing is rewritten, and a second device agrees', async () => {
      const { store, files, b } = setup()
      expect(await b.sync(store)).toMatchObject({ written: 0, removed: 0 })
      expect(store.files.get(DAY8)!.content).toBe(files[DAY8])
      expect(store.files.get(DAY9)!.content).toBe(files[DAY9])
      expect(b.local.entries.get('z1')).toMatchObject({ day: '2026-11-09', fileDay: '2026-11-08', dirty: 0 })
      expect(b.local.entries.get('y1')!.fileDay).toBeUndefined()
      expect(await b.sync(store)).toEqual({ read: 0, written: 0, removed: 0, updatedLocally: 0 })
      const c = device()
      expect(await c.sync(store)).toMatchObject({ written: 0, removed: 0 })
      expect(b.live()).toEqual(['evening', 'late', 'next morning'])
    })

    it('is not removed from storage when it is the only entry of its file', async () => {
      const store = memoryStore({ [DAY8]: elsewhere('2026-11-08', late()), [DAY9]: serializeDay('2026-11-09', [makeEntry('next morning', at(9, 9), 'n1')]) })
      const before = store.files.get(DAY8)!.content
      const b = device()
      expect(await b.sync(store)).toMatchObject({ written: 0, removed: 0 })
      expect(store.files.get(DAY8)?.content).toBe(before)
    })

    it('an edit of its text is written to the same file, not to this device’s day', async () => {
      const { store, b } = setup()
      await b.sync(store)
      const e = b.local.entries.get('z1')!
      b.local.entries.set('z1', withDerived({ ...e, text: 'late, edited', updatedAt: S(1), dirty: 1 }))
      await b.sync(store)
      expect(store.files.get(DAY8)!.content).toContain('late, edited')
      expect(store.files.get(DAY9)!.content).not.toContain('late')
      expect(b.local.entries.get('z1')).toMatchObject({ fileDay: '2026-11-08', dirty: 0 })
    })

    it('a new time on another day moves it out of that file like any entry', async () => {
      const { store, b } = setup()
      await b.sync(store)
      b.move('z1', at(10, 8), S(2))
      expect(b.local.entries.get('z1')).toMatchObject({ prevDay: '2026-11-08' })
      await b.sync(store)
      expect(store.files.get(DAY8)!.content).not.toContain('late')
      expect(store.files.get('2026/2026-11-10.md')!.content).toContain('late')
      const moved = b.local.entries.get('z1')!
      expect([moved.fileDay, moved.prevDay]).toEqual([undefined, undefined])
    })

    it('found in two files (left by an older version), it is kept in the earlier one only, and nothing is lost', async () => {
      const { store, b } = setup()
      store.files.set(DAY9, { content: serializeDay('2026-11-09', [makeEntry('next morning', at(9, 9), 'n1'), late()]), rev: 'dup' })
      await b.sync(store)
      expect(store.files.get(DAY8)!.content).toContain('late')
      expect(store.files.get(DAY9)!.content).not.toContain('late')
      expect(store.files.get(DAY9)!.content).toContain('next morning')
      expect(b.live()).toEqual(['evening', 'late', 'next morning'])
      expect(await b.sync(store)).toMatchObject({ written: 0, removed: 0 })
    })
  })

  // Each device writes the headings in its own local time.
  it('two devices in different time zones stop rewriting the same day file', async () => {
    const home = process.env.TZ
    try {
      const store = memoryStore()
      const a = device([makeEntry('one', Date.UTC(2026, 10, 8, 9), 'a1')])
      const b = device()
      let written = 0
      for (let i = 0; i < 4; i++) {
        process.env.TZ = 'UTC'
        written = (await a.sync(store)).written
        process.env.TZ = 'Asia/Tokyo'
        written += (await b.sync(store)).written
      }
      expect(written).toBe(0)
      const file = () => [...store.files.values()][0].content
      expect(file()).toContain('## 09:00 <!-- id:a1') // still as the first device wrote it

      // A real change is written, once, and the other device takes it over and leaves the file alone.
      const e = b.local.entries.get('a1')!
      b.local.entries.set('a1', { ...e, text: 'one, changed', updatedAt: e.updatedAt + 1, dirty: 1 })
      expect((await b.sync(store)).written).toBe(1)
      expect(file()).toContain('## 18:00 <!-- id:a1')
      process.env.TZ = 'UTC'
      expect((await a.sync(store)).written).toBe(0)
      expect(a.local.entries.get('a1')!.text).toBe('one, changed')
    } finally {
      process.env.TZ = home
    }
  })

  it('a failed write leaves changes pending for the next attempt', async () => {
    const store = memoryStore()
    const a = device([makeEntry('one', at(8, 9), 'a1')])
    const realWrite = store.write.bind(store)
    store.write = async () => { throw new Error('disk full') }
    await expect(a.sync(store)).rejects.toThrow('disk full')
    expect(a.local.entries.get('a1')!.dirty).toBe(1)
    store.write = realWrite
    await a.sync(store)
    expect(store.files.size).toBe(1)
  })
})

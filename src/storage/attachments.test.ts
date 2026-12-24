import { describe, expect, it } from 'vitest'
import { type Entry, type ImageRef, makeEntry } from '../lib/entry'
import type { ImageLocal } from './attachments'
import { imagesWaiting, pushImages } from './attachments'
import { RequestTimeoutError } from './backends/timeout'
import { hashBytes } from '../lib/images'
import { retimeEntry } from '../lib/retime'
import { memoryLocal, memoryStore } from './memory'
import { fetchOriginal, otherYears } from './originals'
import { emptySyncState } from './sync'
import { syncAll } from './syncAll'
import type { FileStore, SyncState } from './types'

const at = (y: number, d: number, h: number) => new Date(y, 10, d, h).getTime()
const A: ImageRef = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 3 }
const B: ImageRef = { hash: 'bbbbbbbbbbbbbbbb', ext: 'heic', w: 0, h: 0 } // stored, no thumbnail
const bytes = (n: number) => new Blob([new Uint8Array(n).fill(7)])

/** A device with entries plus the image bytes it holds locally. */
function device(entries: Entry[], originals: Record<string, Blob> = {}, thumbs: Record<string, Blob> = {}) {
  const local = memoryLocal(entries)
  const onRemote = new Set<string>()
  const sizes: Record<string, [number, number]> = {} // hash -> original w/h saved with the thumbnail
  let thumbnailCalls = 0
  const images: ImageLocal = {
    snapshot: () => local.snapshot(),
    original: async (h) => originals[h] ?? null,
    thumb: async (h) => thumbs[h] ?? null,
    markOnRemote: async (h) => { onRemote.add(h) },
    forgetStored: async () => { onRemote.clear(); confirmed = new Set() },
    unsaved: async () => Object.keys(originals).filter((h) => !onRemote.has(h)),
    saveThumb: async (h, b, w, hh) => { thumbs[h] = b; sizes[h] = [w, hh] },
    thumbnail: async (b) => { thumbnailCalls++; return { w: 40, h: 30, thumb: bytes(Math.max(1, b.size >> 1)), tw: 4, th: 3 } },
    erase: { pending: async () => [], savePending: async () => {}, draft: () => new Set(), removeLocal: async () => [] },
  }
  let state: SyncState = emptySyncState()
  let confirmed = new Set<string>()
  return {
    local, images, onRemote, thumbs, sizes,
    get thumbnailCalls() { return thumbnailCalls },
    async sync(store: FileStore) {
      const r = await syncAll(local, images, store, state, confirmed, undefined, async (s) => { state = s })
      state = r.state
      confirmed = r.confirmed
      return r
    },
  }
}

/** Records every write, text and binary, in order. */
function loggingStore() {
  const store = memoryStore()
  const log: string[] = []
  const write = store.write.bind(store)
  const writeBlob = store.writeBlob.bind(store)
  store.write = async (p, c) => { log.push(p); return write(p, c) }
  store.writeBlob = async (p, b) => { log.push(p); return writeBlob(p, b) }
  return { store, log }
}

describe('pushing images to storage', () => {
  it('writes the day file first, then originals and thumbnails', async () => {
    const { store, log } = loggingStore()
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) }, { [A.hash]: bytes(3) })
    const r = await d.sync(store)
    expect(log).toEqual(['2026/2026-11-08.md', '2026/images/aaaaaaaaaaaaaaaa.jpg', '.thumbs/aaaaaaaaaaaaaaaa.webp'])
    expect(r.images).toEqual({ written: 2, pending: 0, errors: [] })
    expect(d.onRemote.has(A.hash)).toBe(true)
    expect(await store.readBlob('2026/images/aaaaaaaaaaaaaaaa.jpg')).toBe((await d.images.original(A.hash)))
    expect(await store.list()).toHaveLength(1) // images never show up in list()
  })

  // Only a device with the full photo can put it in the new year's folder, so the viewer looks in the other years too.
  it('a photo of an entry moved to another year can be opened when no device has the full photo any more', async () => {
    const store = memoryStore()
    const taken = bytes(10)
    const ref: ImageRef = { ...A, hash: await hashBytes(await taken.arrayBuffer()) }
    const originals: Record<string, Blob> = { [ref.hash]: taken }
    const e = makeEntry('photo', new Date(2027, 0, 1, 9).getTime(), 'x', [ref])
    const d = device([e], originals, { [ref.hash]: bytes(3) })
    await d.sync(store)
    delete originals[ref.hash] // dropped to save space: the storage has it
    const moved = retimeEntry(e, new Date(2026, 11, 31, 9).getTime(), e.updatedAt + 1)
    d.local.entries.set('x', moved)
    await d.sync(store)
    expect(await fetchOriginal(store, ref, ['2026'])).toBeNull()
    const years = otherYears(await d.local.snapshot(), ref.hash, moved.day, 2026) // where loadOriginal in manager.ts looks next
    expect(await fetchOriginal(store, ref, years)).toBe(taken)
  })

  it('an entry written in another time zone keeps its photo in the year folder of its own day file', async () => {
    // 1 AM on January 1, 2027 here, but it lives in 2026-12-31.md (`fileDay`): the photo belongs in 2026/images.
    const { store, log } = loggingStore()
    const late = { ...makeEntry('new year’s eve', new Date(2027, 0, 1, 1).getTime(), 'ny', [A]), fileDay: '2026-12-31' }
    const d = device([late], { [A.hash]: bytes(10) }, { [A.hash]: bytes(3) })
    await d.sync(store)
    expect(log).toEqual(['2026/2026-12-31.md', '2026/images/aaaaaaaaaaaaaaaa.jpg', '.thumbs/aaaaaaaaaaaaaaaa.webp'])
    expect(d.onRemote.has(A.hash)).toBe(true)
  })

  it('a failed image write does not block or fail the text sync, and is retried next time', async () => {
    const { store } = loggingStore()
    const realWriteBlob = store.writeBlob.bind(store)
    store.writeBlob = async () => { throw new Error('disk full') }
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) }, { [A.hash]: bytes(3) })

    const r1 = await d.sync(store)
    expect(store.files.has('2026/2026-11-08.md')).toBe(true) // text got through
    expect(r1.images).toMatchObject({ written: 0, pending: 2 })
    expect(r1.images!.errors[0]).toBe('disk full')
    expect(d.onRemote.size).toBe(0) // not stored anywhere yet

    store.writeBlob = realWriteBlob
    const r2 = await d.sync(store)
    expect(r2.images).toEqual({ written: 2, pending: 0, errors: [] })
    expect(store.blobs.has('2026/images/aaaaaaaaaaaaaaaa.jpg')).toBe(true)
    expect(d.onRemote.has(A.hash)).toBe(true)
  })

  it('reports what it is doing: saving entries, checking photos, then which file it is sending', async () => {
    const seen: string[] = []
    const store = memoryStore()
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) }, { [A.hash]: bytes(3) })
    await syncAll(d.local, d.images, store, emptySyncState(), new Set(), (t) => seen.push(t))
    expect(seen).toEqual([
      'Saving entries',
      'Checking photos',
      'Sending photo file 1 of 2 (10 B)',
      'Sending photo file 2 of 2 (3 B)',
      'Checking thumbnails',
    ])
  })

  it('a storage that stops answering ends the photo pass at once, still saves the text, and flags it for a quick retry', async () => {
    const store = memoryStore()
    let writes = 0
    store.writeBlob = async () => { writes++; throw new RequestTimeoutError('Dropbox', 120_000) }
    const d = device(
      [makeEntry('photos', at(2026, 8, 9), 'x', [A, { ...A, hash: 'cccccccccccccccc' }])],
      { [A.hash]: bytes(10), cccccccccccccccc: bytes(10) }, { [A.hash]: bytes(3), cccccccccccccccc: bytes(3) },
    )
    const r = await d.sync(store)
    expect(writes).toBe(1) // not one attempt per file, each waiting for its own timeout
    expect(r.images).toMatchObject({ written: 0, pending: 4, stalled: true })
    expect(r.images!.errors).toEqual(['Dropbox did not answer within 120 seconds. It will try again.'])
    expect(store.files.has('2026/2026-11-08.md')).toBe(true) // the text went through
    expect(d.onRemote.size).toBe(0)
  })

  // O3 in docs/DROPBOX-SYNC-FINDINGS.md: photos used to go first, so none of this text got through.
  it('a photo that never finishes before the app is closed holds back no text, in either direction', async () => {
    const store = memoryStore()
    const PHOTO_DAY = '2026/2026-11-08.md'
    const other = device([makeEntry('from the other device', at(2026, 7, 9), 'theirs')])
    await other.sync(store)
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) }, { [A.hash]: bytes(3) })
    /** The app is opened, syncs, and is closed after a moment: a sync that is still busy then is dropped. */
    const open = () => Promise.race([
      d.sync(store).then(() => 'finished'),
      new Promise<string>((r) => setTimeout(() => r('closed'), 20)),
    ])

    const writeBlob = store.writeBlob.bind(store)
    store.writeBlob = () => new Promise(() => {}) // too slow for any of these openings
    expect(await open()).toBe('closed')
    expect(store.files.has(PHOTO_DAY)).toBe(true)
    expect(d.local.entries.get('x')?.dirty).toBe(0)
    expect(d.local.entries.has('theirs')).toBe(true)
    expect(await d.images.unsaved()).toEqual([A.hash]) // the photo itself still counts as waiting
    expect((await other.sync(store)).pulled?.missing).toEqual([A.hash]) // there: the entry, with "Not synced yet"
    expect(other.local.entries.get('x')?.images).toEqual([A])

    d.local.entries.set('y', makeEntry('only text', at(2026, 9, 9), 'y')) // written at the next opening, with the photo still stuck
    expect(await open()).toBe('closed')
    expect(store.files.has('2026/2026-11-09.md')).toBe(true)

    store.writeBlob = writeBlob // a better connection: the photo follows, and the other device picks it up
    expect(await open()).toBe('finished')
    expect(await d.images.unsaved()).toEqual([])
    expect((await other.sync(store)).pulled).toMatchObject({ fetched: 1, missing: [] })
  })

  // N11 in docs/SYNC-FINDINGS-2026-12-24.md: all thumbnails used to go last, so every photo looked missing elsewhere.
  it('when sending breaks off, another device misses only the photos that did not get through', async () => {
    const { store, log } = loggingStore()
    const C: ImageRef = { ...A, hash: 'cccccccccccccccc' }
    const writeBlob = store.writeBlob
    store.writeBlob = async (p, b) => {
      if (p.includes(`images/${C.hash}`)) throw new RequestTimeoutError('Dropbox', 120_000)
      return writeBlob(p, b)
    }
    const d = device(
      [makeEntry('photos', at(2026, 8, 9), 'x', [A, C]), makeEntry('last year', at(2025, 8, 9), 'y', [A])],
      { [A.hash]: bytes(10), [C.hash]: bytes(10) }, { [A.hash]: bytes(3), [C.hash]: bytes(3) },
    )
    const other = device([])
    expect((await d.sync(store)).images).toMatchObject({ written: 3, pending: 2, stalled: true })
    expect((await other.sync(store)).pulled).toMatchObject({ fetched: 1, missing: [C.hash] })
    expect(d.onRemote).toEqual(new Set([A.hash]))

    store.writeBlob = writeBlob
    await d.sync(store)
    expect((await other.sync(store)).pulled).toMatchObject({ fetched: 1, missing: [] })
    expect(log.filter((f) => !f.endsWith('.md'))).toEqual([ // a photo goes before its own thumbnail: a preview must not hide that it never came
      `2025/images/${A.hash}.jpg`, `2026/images/${A.hash}.jpg`, `.thumbs/${A.hash}.webp`, `2026/images/${C.hash}.jpg`, `.thumbs/${C.hash}.webp`,
    ])
  })

  it('an ordinary photo failure is not flagged as stalled and the other files are still tried', async () => {
    const store = memoryStore()
    let writes = 0
    store.writeBlob = async () => { writes++; throw new Error('disk full') }
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) }, { [A.hash]: bytes(3) })
    const r = await d.sync(store)
    expect(writes).toBe(2)
    expect(r.images?.stalled).toBeUndefined()
  })

  it('even an unexpected crash in the image pass leaves the text sync running', async () => {
    const store = memoryStore()
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])])
    d.images.original = async () => { throw new Error('database closed') }
    const r = await d.sync(store)
    expect(store.files.has('2026/2026-11-08.md')).toBe(true)
    expect(r.images?.errors).toEqual(['database closed'])
  })

  it('a text sync failure still fails the run', async () => {
    const store = memoryStore()
    store.write = async () => { throw new Error('read-only') }
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) })
    await expect(d.sync(store)).rejects.toThrow('read-only')
    expect(store.blobs.size).toBe(1) // the photo is sent all the same: a day file that keeps failing must not strand it
  })

  it('a storage that stops answering during the text sync is not asked to take photos as well', async () => {
    const store = memoryStore()
    store.list = async () => { throw new RequestTimeoutError('Dropbox', 45_000) }
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) })
    await expect(d.sync(store)).rejects.toThrow('did not answer')
    expect(store.blobs.size).toBe(0)
  })

  it('stores a photo once per year that uses it; the thumbnail once', async () => {
    const store = memoryStore()
    const d = device(
      [makeEntry('2025', at(2025, 1, 9), 'x', [A]), makeEntry('2026', at(2026, 1, 9), 'y', [A]), makeEntry('again', at(2026, 2, 9), 'z', [A])],
      { [A.hash]: bytes(10) }, { [A.hash]: bytes(3) },
    )
    await d.sync(store)
    expect([...store.blobs.keys()].sort()).toEqual(['.thumbs/aaaaaaaaaaaaaaaa.webp', '2025/images/aaaaaaaaaaaaaaaa.jpg', '2026/images/aaaaaaaaaaaaaaaa.jpg'])
  })

  it('a second sync with nothing new does not touch image files', async () => {
    const store = memoryStore()
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) }, { [A.hash]: bytes(3) })
    await d.sync(store)
    let calls = 0
    const has = store.hasBlob.bind(store)
    store.hasBlob = async (p) => { calls++; return has(p) }
    const r = await d.sync(store)
    expect(calls).toBe(0)
    expect(r.images).toEqual({ written: 0, pending: 0, errors: [] })
  })

  it('a file already in storage with the same size is accepted without writing', async () => {
    const store = memoryStore()
    store.blobs.set('2026/images/aaaaaaaaaaaaaaaa.jpg', bytes(10)) // e.g. written by another device
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) })
    const r = await d.sync(store)
    expect(r.images?.written).toBe(0)
    expect(d.onRemote.has(A.hash)).toBe(true)
  })

  it('a different file with the same name is an error, never an overwrite', async () => {
    const store = memoryStore()
    const theirs = bytes(99)
    store.blobs.set('2026/images/aaaaaaaaaaaaaaaa.jpg', theirs)
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) })
    const r = await d.sync(store)
    expect(store.blobs.get('2026/images/aaaaaaaaaaaaaaaa.jpg')).toBe(theirs)
    expect(r.images?.pending).toBe(1)
    expect(r.images?.errors[0]).toMatch(/different content/)
    expect(d.onRemote.has(A.hash)).toBe(false)
    expect(store.files.has('2026/2026-11-08.md')).toBe(true)
  })

  // Browsers don't all make the same thumbnail of a photo, and each device makes its own when the photo is added on both.
  describe('a thumbnail of another size, made by another device', () => {
    const THUMB = '.thumbs/aaaaaaaaaaaaaaaa.webp'
    const withPhoto = (thumbs: Record<string, Blob> = { [A.hash]: bytes(4) }) =>
      device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) }, thumbs)

    it('is fine: it stays, there is no error, and it is not looked at again', async () => {
      const store = memoryStore()
      const theirs = bytes(3)
      await withPhoto({ [A.hash]: theirs }).sync(store)
      const d = withPhoto()
      expect((await d.sync(store)).images).toEqual({ written: 0, pending: 0, errors: [] })
      expect(store.blobs.get(THUMB)).toBe(theirs)
      expect(d.onRemote.has(A.hash)).toBe(true)
      store.hasBlob = async () => { throw new Error('asked again') }
      expect((await d.sync(store)).images?.errors).toEqual([])
    })

    it.each([['sent', undefined], ['made again', {}]])('is fine too when it arrives just before this one is %s', async (_what, thumbs) => {
      const store = memoryStore()
      const theirs = bytes(3)
      const writeBlob = store.writeBlob.bind(store)
      store.writeBlob = async (p, b) => { if (p === THUMB) store.blobs.set(THUMB, theirs); return writeBlob(p, b) }
      const r = await withPhoto(thumbs).sync(store)
      expect(r.images).toMatchObject({ pending: 0, errors: [] })
      expect(r.pulled).toMatchObject({ failed: 0, errors: [] })
      expect(r.confirmed.has(THUMB)).toBe(true)
      expect(store.blobs.get(THUMB)).toBe(theirs)
    })

    it('an empty file is not a thumbnail: still an error', async () => {
      const store = memoryStore()
      store.blobs.set(THUMB, bytes(0))
      const r = await withPhoto().sync(store)
      expect(r.images?.errors[0]).toMatch(/different content/)
      expect(r.confirmed.has(THUMB)).toBe(false)
    })
  })

  it('writeBlob itself refuses to overwrite a different file', async () => {
    const store = memoryStore()
    await store.writeBlob('x.jpg', bytes(5))
    await store.writeBlob('x.jpg', bytes(5)) // same size: fine, nothing happens
    await expect(store.writeBlob('x.jpg', bytes(6))).rejects.toThrow(/different content/)
    expect(store.blobs.get('x.jpg')!.size).toBe(5)
  })

  it('deleting an entry never removes its image files', async () => {
    const store = memoryStore()
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) }, { [A.hash]: bytes(3) })
    await d.sync(store)
    const e = d.local.entries.get('x')!
    d.local.entries.set('x', { ...e, deleted: 1, dirty: 1, updatedAt: e.updatedAt + 1 })
    await d.sync(store)
    expect(store.files.has('2026/2026-11-08.md')).toBe(false) // the emptied day file goes
    expect(store.blobs.size).toBe(2) // the photo and its thumbnail stay
  })

  it('skips images this device does not have, and formats without a thumbnail', async () => {
    const store = memoryStore()
    const d = device([makeEntry('two', at(2026, 8, 9), 'x', [A, B])], { [B.hash]: bytes(10) })
    const r = await d.sync(store)
    expect([...store.blobs.keys()]).toEqual(['2026/images/bbbbbbbbbbbbbbbb.heic'])
    expect(r.images).toEqual({ written: 1, pending: 0, errors: [] })
  })

  it('a storage module without binary support still syncs text', async () => {
    const { readBlob: _r, writeBlob: _w, hasBlob: _h, ...textOnly } = memoryStore()
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) })
    const r = await d.sync(textOnly)
    expect(r.images).toBeNull()
    expect(r.report.written).toBe(1)
  })

  it('pushImages keeps the confirmed paths it was given', async () => {
    const store = memoryStore()
    const d = device([], {})
    const r = await pushImages(d.images, store, new Set(['2020/images/old.jpg']))
    expect([...r.confirmed]).toEqual(['2020/images/old.jpg'])
  })
})

describe('photos whose files vanished from storage', () => {
  const ORIGINAL = '2026/images/aaaaaaaaaaaaaaaa.jpg'
  const THUMB = '.thumbs/aaaaaaaaaaaaaaaa.webp'
  const DAY = '2026/2026-11-08.md'
  const withPhoto = () =>
    device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) }, { [A.hash]: bytes(3) })
  const wipe = (store: ReturnType<typeof memoryStore>) => { store.files.clear(); store.blobs.clear() } // the app folder was deleted

  it('are sent again in the sync that writes the vanished day file back', async () => {
    const store = memoryStore()
    const d = withPhoto()
    await d.sync(store)
    wipe(store)
    const r = await d.sync(store)
    expect(store.files.has(DAY)).toBe(true)
    expect([...store.blobs.keys()].sort()).toEqual([THUMB, ORIGINAL])
    expect(r.images).toEqual({ written: 2, pending: 0, errors: [] })
    expect(d.onRemote.has(A.hash)).toBe(true)
  })

  it('are forgotten before the day file is written back, so closing the app half-way does not lose track of them', async () => {
    const store = memoryStore()
    const d = withPhoto()
    await d.sync(store)
    wipe(store)
    const write = store.write.bind(store)
    let markedAtWrite: boolean | null = null
    store.write = async (p, c) => { markedAtWrite ??= d.onRemote.has(A.hash); return write(p, c) }
    await d.sync(store)
    expect(markedAtWrite).toBe(false)
  })

  it('stay counted as waiting while sending them again fails, and go through later', async () => {
    const store = memoryStore()
    const d = withPhoto()
    await d.sync(store)
    wipe(store)
    const writeBlob = store.writeBlob.bind(store)
    store.writeBlob = async () => { throw new Error('disk full') }
    const r = await d.sync(store)
    expect(r.images).toMatchObject({ written: 0, pending: 2 })
    expect(store.files.has(DAY)).toBe(true)
    expect(d.onRemote.size).toBe(0)
    store.writeBlob = writeBlob
    await d.sync(store) // the day file is there again now: nothing but the list says that the photo is not
    expect(store.blobs.size).toBe(2)
    expect(d.onRemote.has(A.hash)).toBe(true)
  })

  it('a device that only has the thumbnail sends that again', async () => {
    const store = memoryStore()
    await withPhoto().sync(store)
    const two = device([])
    await two.sync(store)
    wipe(store)
    await two.sync(store)
    expect([...store.blobs.keys()]).toEqual([THUMB])
  })

  it('a day file another device removed because its entry was deleted is no reason to check photos', async () => {
    const store = memoryStore()
    const d = withPhoto()
    d.local.entries.set('y', makeEntry('other day', at(2026, 9, 9), 'y'))
    await d.sync(store)
    const two = device([])
    await two.sync(store)
    const e = two.local.entries.get('y')!
    two.local.entries.set('y', { ...e, deleted: 1, dirty: 1, updatedAt: e.updatedAt + 1 })
    await two.sync(store)
    let calls = 0
    const has = store.hasBlob.bind(store)
    store.hasBlob = async (p) => { calls++; return has(p) }
    await d.sync(store)
    expect(d.local.entries.get('y')?.deleted).toBe(1)
    expect(calls).toBe(0)
  })

  it('an original marked as not stored is looked for again even though its path was confirmed', async () => {
    const store = memoryStore()
    const d = withPhoto()
    await d.sync(store)
    store.blobs.clear() // only the photos are gone; the check before a drop found out and took the mark away
    d.onRemote.delete(A.hash)
    await d.sync(store)
    expect([...store.blobs.keys()].sort()).toEqual([THUMB, ORIGINAL])
    expect(d.onRemote.has(A.hash)).toBe(true)
  })
})

describe('photos waiting to be saved', () => {
  it('a photo attached again after its files were confirmed is marked as stored on the next sync', async () => {
    const { store, log } = loggingStore()
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) }, { [A.hash]: bytes(3) })
    await d.sync(store)
    d.onRemote.delete(A.hash) // the cache dropped it, then the same photo was attached again (a new local row)
    log.length = 0
    await d.sync(store)
    expect(log).toEqual([]) // nothing to write: the files were confirmed before
    expect(d.onRemote.has(A.hash)).toBe(true)
    expect(imagesWaiting(await d.local.snapshot(), new Set(await d.images.unsaved()))).toBe(0)
  })

  it('stays unmarked while one of its year copies fails', async () => {
    const { store } = loggingStore()
    const d = device([makeEntry('a', at(2025, 8, 9), 'x', [A]), makeEntry('b', at(2026, 8, 9), 'y', [A])],
      { [A.hash]: bytes(10) }, { [A.hash]: bytes(3) })
    const writeBlob = store.writeBlob.bind(store)
    store.writeBlob = async (p, b) => { if (p.startsWith('2026/')) throw new Error('disk full'); return writeBlob(p, b) }
    await d.sync(store)
    expect(d.onRemote.has(A.hash)).toBe(false)
    await d.sync(store) // the 2025 copy is confirmed now, the 2026 one still fails
    expect(d.onRemote.has(A.hash)).toBe(false)
    store.writeBlob = writeBlob
    await d.sync(store)
    expect(d.onRemote.has(A.hash)).toBe(true)
  })

  it('counts each waiting photo once, and only for live entries', () => {
    const live = makeEntry('a', at(2026, 8, 9), 'x', [A, B])
    const again = makeEntry('b', at(2026, 8, 10), 'y', [A])
    const C = { ...A, hash: 'cccccccccccccccc' }
    const gone = { ...makeEntry('c', at(2026, 8, 11), 'z', [C]), deleted: 1 as const }
    expect(imagesWaiting([live, again, gone], new Set([A.hash, B.hash, C.hash, 'dddddddddddddddd']))).toBe(2)
    expect(imagesWaiting([live, again], new Set([B.hash]))).toBe(1)
    expect(imagesWaiting([live], new Set())).toBe(0)
  })
})

describe('phase 2 "done when": a photo on two devices', () => {
  it('reaches the other device as a thumbnail in one sync, opens full size, and failures recover next sync', async () => {
    const raw = new Uint8Array(64).fill(42)
    const P: ImageRef = { hash: await hashBytes(raw), ext: 'jpg', w: 1200, h: 900 }
    const original = new Blob([raw])
    const thumb = bytes(5)
    const store = memoryStore()
    const realWrite = store.writeBlob.bind(store)
    const realRead = store.readBlob.bind(store)

    // Device one adds the photo; its first upload fails, the text still syncs.
    const one = device([makeEntry('a photo', at(2026, 8, 9), 'p1', [P])], { [P.hash]: original }, { [P.hash]: thumb })
    store.writeBlob = async () => { throw new Error('offline') }
    expect((await one.sync(store)).images?.pending).toBe(2)
    expect(imagesWaiting(await one.local.snapshot(), new Set(await one.images.unsaved()))).toBe(1)

    // Device two sees the entry before the photo: "Not synced yet".
    const two = device([])
    expect((await two.sync(store)).pulled?.missing).toEqual([P.hash])

    // Device one recovers on its next sync.
    store.writeBlob = realWrite
    expect((await one.sync(store)).images).toEqual({ written: 2, pending: 0, errors: [] })
    expect(imagesWaiting(await one.local.snapshot(), new Set(await one.images.unsaved()))).toBe(0)

    // Device two: a failed read is retried, then the thumbnail arrives within one sync.
    store.readBlob = async () => { throw new Error('flaky') }
    expect((await two.sync(store)).pulled).toMatchObject({ failed: 1, missing: [] })
    store.readBlob = realRead
    expect((await two.sync(store)).pulled).toMatchObject({ fetched: 1, failed: 0, missing: [] })
    expect(two.thumbs[P.hash]).toBe(thumb)
    expect(two.sizes[P.hash]).toEqual([1200, 900])

    // Opening it downloads the original, checked against its name.
    expect(await two.images.original(P.hash)).toBeNull()
    expect(await fetchOriginal(store, P, ['2026'])).toBe(original)
  })
})

describe('pulling thumbnails from storage', () => {
  /** Device 1 adds a photo and syncs; returns the shared store. */
  async function shared(entries = [makeEntry('photo', at(2026, 8, 9), 'x', [A])]) {
    const store = memoryStore()
    const thumb = bytes(3)
    const one = device(entries, { [A.hash]: bytes(10) }, { [A.hash]: thumb })
    await one.sync(store)
    return { store, thumb }
  }

  it('a second device gets the thumbnail in the same sync that brings the entry', async () => {
    const { store, thumb } = await shared()
    const two = device([])
    const r = await two.sync(store)
    expect(two.local.entries.get('x')?.images).toEqual([A]) // the entry arrived...
    expect(two.thumbs[A.hash]).toBe(thumb) // ...and so did its thumbnail
    expect(two.sizes[A.hash]).toEqual([A.w, A.h]) // with the original's size from the image line
    expect(r.pulled).toEqual({ fetched: 1, rebuilt: 0, missing: [], failed: 0, errors: [] })
    expect(await two.images.original(A.hash)).toBeNull() // originals are not downloaded by sync
  })

  it('a later sync with every thumbnail present reads nothing', async () => {
    const { store } = await shared()
    const two = device([])
    await two.sync(store)
    let reads = 0
    const read = store.readBlob.bind(store)
    store.readBlob = async (p) => { reads++; return read(p) }
    const r = await two.sync(store)
    expect(reads).toBe(0)
    expect(r.pulled?.fetched).toBe(0)
  })

  it('a missing thumbnail is made again from the local original and written back', async () => {
    const store = memoryStore()
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) }) // no thumbnail yet
    const r = await d.sync(store)
    expect(r.pulled).toMatchObject({ fetched: 0, rebuilt: 1, missing: [], failed: 0 })
    expect(d.thumbs[A.hash]).toBeDefined()
    expect(d.sizes[A.hash]).toEqual([40, 30]) // size measured from the original
    expect(store.blobs.get('.thumbs/aaaaaaaaaaaaaaaa.webp')).toBe(d.thumbs[A.hash])
    const again = await d.sync(store)
    expect(again.pulled?.rebuilt).toBe(0)
    expect(d.thumbnailCalls).toBe(1)
  })

  it('prefers the thumbnail in storage over making one', async () => {
    const { store, thumb } = await shared()
    const two = device([], { [A.hash]: bytes(10) }) // has the original too, but no thumbnail
    await two.sync(store)
    expect(two.thumbs[A.hash]).toBe(thumb)
    expect(two.thumbnailCalls).toBe(0)
  })

  it('an image that is nowhere yet is reported missing, then picked up on a later sync', async () => {
    const store = memoryStore()
    // only the references (twice), e.g. images still uploading
    const one = device([makeEntry('photo', at(2026, 8, 9), 'x', [A]), makeEntry('again', at(2026, 8, 10), 'y', [A])])
    await one.sync(store)
    const two = device([])
    const r1 = await two.sync(store)
    expect(r1.pulled).toMatchObject({ fetched: 0, missing: [A.hash], failed: 0 })
    expect(two.thumbs[A.hash]).toBeUndefined()

    store.blobs.set('.thumbs/aaaaaaaaaaaaaaaa.webp', bytes(3)) // the first device's images arrive
    const r2 = await two.sync(store)
    expect(r2.pulled).toMatchObject({ fetched: 1, missing: [] })
    expect(two.thumbs[A.hash]).toBeDefined()
  })

  it('formats without thumbnails (HEIC) are not looked for', async () => {
    const store = memoryStore()
    let reads = 0
    const read = store.readBlob.bind(store)
    store.readBlob = async (p) => { reads++; return read(p) }
    const d = device([makeEntry('heic', at(2026, 8, 9), 'x', [B])])
    const r = await d.sync(store)
    expect(reads).toBe(0)
    expect(r.pulled?.missing).toEqual([])
  })

  it('images used only by deleted entries are not pulled', async () => {
    const { store } = await shared()
    const two = device([])
    await two.sync(store)
    delete two.thumbs[A.hash]
    const e = two.local.entries.get('x')!
    two.local.entries.set('x', { ...e, deleted: 1 })
    const r = await two.sync(store)
    expect(two.thumbs[A.hash]).toBeUndefined()
    expect(r.pulled?.fetched).toBe(0)
  })

  it('a failed read does not fail the text sync and is retried next time', async () => {
    const { store } = await shared()
    const read = store.readBlob.bind(store)
    store.readBlob = async () => { throw new Error('network down') }
    const two = device([])
    const r1 = await two.sync(store)
    expect(two.local.entries.has('x')).toBe(true) // text got through
    expect(r1.pulled).toMatchObject({ fetched: 0, failed: 1, errors: ['network down'] })
    expect(r1.pulled?.missing).toEqual([]) // unknown is not "not synced yet"

    store.readBlob = read
    const r2 = await two.sync(store)
    expect(r2.pulled).toMatchObject({ fetched: 1, failed: 0 })
  })

  it('a rebuilt thumbnail that cannot be written is kept and pushed on a later sync', async () => {
    const store = memoryStore()
    const realWrite = store.writeBlob.bind(store)
    const d = device([makeEntry('photo', at(2026, 8, 9), 'x', [A])], { [A.hash]: bytes(10) })
    store.writeBlob = async (p, b) => { if (p.startsWith('.thumbs/')) throw new Error('quota'); return realWrite(p, b) }
    const r1 = await d.sync(store)
    expect(r1.pulled).toMatchObject({ rebuilt: 1, failed: 1 })
    expect(d.thumbs[A.hash]).toBeDefined()

    store.writeBlob = realWrite
    const r2 = await d.sync(store)
    expect(r2.images?.written).toBe(1) // the push pass writes the kept thumbnail
    expect(store.blobs.has('.thumbs/aaaaaaaaaaaaaaaa.webp')).toBe(true)
  })

  it('an unexpected crash in the pull pass is reported, not thrown', async () => {
    const { store } = await shared()
    const two = device([])
    two.images.saveThumb = async () => { throw new Error('database closed') }
    const r = await two.sync(store)
    expect(r.pulled?.errors).toEqual(['database closed'])
    expect(two.local.entries.has('x')).toBe(true)
  })
})

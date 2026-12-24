import Dexie from 'dexie'
import { IDBFactory, IDBKeyRange, IDBObjectStore } from 'fake-indexeddb'
import { expect, vi } from 'vitest'
import { type Entry, type ImageRef, entryImages, homeDay } from '../lib/entry'
import { imagePath, thumbPath } from '../lib/images'
import { parseDay } from '../lib/markdown'
import { dropboxStore } from './backends/dropbox-store'
import { fakeDropbox } from './backends/fake-dropbox'
import { memoryStore } from './memory'
import { NOTE_WAIT, readMarker, resetKey } from './startOver'
import { dayFromPath } from './sync'
import { locksOfOneDevice } from './testLocks'
import type { RemovableBlobStore, StorageBackend } from './types'

/*
 * For tests only. Several devices with wrong clocks and different time zones use one journal at random, on a connection
 * that fails, while other devices (or the person) go on in the middle of a sync. Each device is the real app without its
 * screens: its own copy of manager.ts and lib/db.ts, on its own database. The idea comes from LogNotes.
 *
 * The checks keep their own account of what was typed, seen and stamped, so they do not trust the merge rules. Every typed
 * text holds a word that is used once ("t12"), so the word stands for the edit that made it.
 *
 * One seed is always the same run. To repeat a failure: SIM_SEED=123 npx vitest run simulation
 * Many more runs, after a change to sync: npm run simulate (scripts/simulate.mjs)
 */

const STEPS = 100
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const MAX_DEVICES = 4
const NO_SPACE = 1
const ZONES = ['UTC', 'UTC', 'America/New_York', 'Asia/Tokyo', 'Pacific/Auckland']

/** Seeds 41 on: those few runs get into every rare situation that simulation.test.ts asks for. */
export function seeds(count: number): number[] {
  const { SIM_SEED, SIM_FROM, SIM_COUNT } = process.env
  if (SIM_SEED) return [Number(SIM_SEED)]
  return Array.from({ length: Number(SIM_COUNT ?? count) }, (_, i) => Number(SIM_FROM ?? 41) + i)
}

/** Random numbers that are the same on every run with one seed. */
function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Rows = Record<string, unknown[]>

/** One copy of the app: its modules and its database. Loading them is slow, so the runs take turns with the same ones. */
interface App {
  data: typeof import('../lib/db')
  /** What is typed in an edit box that is still open. The app looks here too, so it keeps the photos in it. */
  edits: typeof import('../lib/openEdits')
  manager: typeof import('./manager')
  dialog: typeof import('../lib/dialog')
}

interface Device extends App {
  locks: LockManager
  name: string
  now: () => number
  zone: string
  /** An older copy of its app data, to put back later. */
  older: Rows
}

/** Which device is acting; the fake storage module hands out that device's connection. */
let connection: (() => RemovableBlobStore) | null = null
const backend: StorageBackend = {
  id: 'sim',
  name: 'Simulated',
  description: '',
  unsupportedReason: () => null,
  setup: async () => ({ config: {}, store: connection!(), label: 'Simulated' }),
  open: async () => ({ ok: true, store: connection!(), label: 'Simulated' }),
}

const photoHash = (n: number) => n.toString(16).padStart(16, '0')

const apps: App[] = []
async function appNumber(i: number): Promise<App> {
  while (apps.length <= i) {
    vi.resetModules()
    vi.doMock('./backends', () => ({ BACKENDS: [backend], PLANNED_BACKENDS: [], backendById: (id: string) => (id === backend.id ? backend : undefined) }))
    // The photos here are named by their number, not by what is in them. Any other content still counts as another photo.
    vi.doMock('../lib/images', async (original) => ({
      ...(await original<typeof import('../lib/images')>()),
      hashBytes: async (bytes: ArrayBuffer) => photoHash(Number(/^photo (\d+)$/.exec(new TextDecoder().decode(bytes))?.[1] ?? 0)),
    }))
    Dexie.dependencies = { indexedDB: new IDBFactory(), IDBKeyRange } // a database of its own
    // Settings offers 256 MB at least, and any other limit is ignored: one so small that every photo is over it.
    ;(await import('./originals')).ORIGINALS_LIMIT_CHOICES.push({ bytes: NO_SPACE, label: 'test' })
    const data = await import('../lib/db')
    await data.db.open()
    apps.push({ data, edits: await import('../lib/openEdits'), manager: await import('./manager'), dialog: await import('../lib/dialog') })
  }
  return apps[i]
}

const readRows = async ({ data: { db } }: App): Promise<Rows> =>
  Object.fromEntries(await Promise.all(db.tables.map(async (t) => [t.name, await t.toArray()])))

const writeRows = ({ data: { db } }: App, rows: Rows) =>
  db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) {
      await t.clear()
      await t.bulkPut(rows[t.name] ?? [])
    }
  })

/** The words in a text that stand for one edit each. */
const wordsIn = (text: string): string[] => text.match(/\bt\d+\b/g) ?? []
const wordOf = (e: Pick<Entry, 'text'>): string => wordsIn(e.text)[0]

/** What was done to an entry on a device, as it must win or lose against the others. */
interface Version { stamp: number; deleted: boolean; word: string }

/** How often something rare happened, to see that the runs really try it. */
export interface Seen { [what: string]: number }

/** The caller restores the mocks and the clock afterward. */
export async function simulate(seed: number): Promise<{ seen: Seen; trace: string }> {
  const random = seeded(seed)
  const chance = (p: number) => random() < p
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]
  const seen: Seen = {}
  const saw = (what: string) => { seen[what] = (seen[what] ?? 0) + 1 }
  /** What happened, step by step. With SIM_SEED it is written out as it goes. */
  const trace: string[] = []
  const note = (line: string) => {
    trace.push(line)
    if (process.env.SIM_SEED) process.stdout.write(`${line}\n`)
  }

  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }) // the app's own timers never fire: the steps decide when it syncs
  vi.spyOn(console, 'warn').mockImplementation(() => {}) // the app says so when the disk is full
  const ids = seeded(seed + 1_000_000_000)
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
    const bytes = array as unknown as Uint8Array
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(ids() * 256)
    return array
  })

  // Around midnight, and in some runs around New Year: then photos are in two year folders.
  let time = pick([Date.UTC(2026, 10, 8, 21), Date.UTC(2026, 11, 31, 9)])
  const makeClock = () => {
    const off = chance(0.25) ? pick([-DAY, -HOUR, HOUR, 3 * DAY]) : Math.floor((random() - 0.5) * 2 * MINUTE)
    return () => time + off
  }

  // --- The storage and the connections to it ---

  const dropbox = chance(0.3) ? fakeDropbox({ now: () => time }) : null
  const storage: RemovableBlobStore = dropbox
    ? dropboxStore({ token: async () => dropbox.token, fetch: dropbox.fetch, sleep: async () => {}, now: () => time })
    : memoryStore()
  let failing = true
  /** Something that happens while a request of this device is on its way. */
  let meanwhile: ((device: Device) => Promise<void>) | null = null

  /** What another device does right after the storage was emptied for "Start over", before the marker is there. */
  let justEmptied: (() => Promise<void>) | null = null

  const connect = (device: Device): RemovableBlobStore => {
    const request = <A extends unknown[], R>(fn: (...a: A) => Promise<R>, chanceToFail: number) => async (...a: A): Promise<R> => {
      const fail = (p: number) => {
        if (failing && chance(p)) throw new Error('offline')
      }
      fail(chanceToFail)
      if (failing && meanwhile && chance(0.06)) {
        const act = meanwhile
        meanwhile = null
        await act(device)
        meanwhile = act
      }
      const result = await fn(...a)
      fail(chanceToFail) // it was done, but this device does not hear about it
      return result
    }
    const s = storage
    return {
      list: request(() => s.list(), 0.03),
      read: request((path: string) => s.read(path), 0.02),
      write: request((path: string, text: string) => s.write(path, text), 0.05),
      remove: request((path: string) => s.remove(path), 0.05),
      readBlob: request((path: string) => s.readBlob(path), 0.02),
      hasBlob: request((path: string) => s.hasBlob(path), 0.02),
      writeBlob: request((path: string, blob: Blob) => s.writeBlob(path, blob), 0.05),
      removeBlob: request((path: string) => s.removeBlob(path), 0.05),
      removeAll: request(async () => {
        await s.removeAll!()
        await justEmptied?.()
      }, 0.1),
    }
  }

  // --- Devices ---

  const devices: Device[] = []
  /** Do something on a device: with its clock, in its time zone. */
  let acting: Device | null = null
  const on = async <T>(device: Device, job: () => Promise<T>): Promise<T> => {
    const before = acting
    const enter = (d: Device | null) => {
      acting = d
      vi.setSystemTime(d ? d.now() : time)
      const zone = d?.zone ?? 'UTC'
      if (process.env.TZ !== zone) process.env.TZ = zone
      connection = d && (() => connect(d))
      vi.stubGlobal('navigator', { locks: d?.locks }) // devices don't wait for each other
    }
    enter(device)
    try {
      return await job()
    } finally {
      enter(before)
    }
  }
  const rowsOf = (d: Device): Promise<Entry[]> => d.data.db.entries.toArray()

  /** One sync. Whether it worked; only the errors this simulation makes may stop it. */
  const syncOn = (d: Device) =>
    on(d, async () => {
      const full = failing && chance(0.04)
      const photos = await d.data.db.blobs.count()
      const stop = full ? failWrites(Math.floor(random() * 4)) : null
      try {
        await d.manager.syncNow({ force: true })
      } catch (e) {
        expect(String(e)).toContain('disk full') // the manager reports what happens during a sync; not its own bookkeeping
      } finally {
        stop?.()
      }
      const { status, message, imageError } = d.manager.storageState()
      if (full) saw('disk full')
      if ((await d.data.db.blobs.count()) < photos) saw('full photo dropped')
      if (status === 'waiting') saw('waited for a start-over')
      else if (message) expect(message).toMatch(/offline|disk full/)
      if (imageError) expect(imageError).toMatch(/offline|disk full/)
      note(`${d.name} sync ${status}${message ? ` (${message})` : ''}`)
      return status === 'ok'
    })

  /** After Stop. When the journal was started over meanwhile, the app asks what to do with the old entries. */
  const connectAgain = (d: Device) =>
    on(d, async () => {
      await d.manager.connect(backend.id)
      const was = failing
      failing = false // it could not ask the storage about a start-over: the person tries again on a good connection
      const stopped = async () => !(await d.data.db.meta.get('storage'))
      if ((await stopped()) && !d.dialog.currentDialog()) await d.manager.connect(backend.id)
      const question = d.dialog.currentDialog()
      if (question) {
        const answer = pick(['main', 'other'])
        d.dialog.settleDialog(question, answer)
        // The answer opens the storage and then syncs. Wait for both, or that sync goes on with the locks of the next device.
        for (let i = 0; i < 1000 && !d.manager.storageState().backendId; i++) await new Promise((r) => setImmediate(r))
        for (let i = 0; i < 2; i++) await d.manager.syncNow({ force: true })
        saw(answer === 'main' ? 'cleared after a question' : 'kept after a question')
      }
      failing = was
      expect(await stopped(), `${d.name} is not connected again`).toBe(false)
      note(`${d.name} connected again${question ? ', asked about a start-over' : ''}`)
    })

  /** Everybody syncs on a good connection until nobody has anything left to do. */
  const settle = async (all = devices) => {
    const was = failing
    failing = false
    // Twice quiet: what one device sent last in a round (a photo, say) reaches the others in the next.
    for (let round = 0, quietRounds = 0; quietRounds < 2; round++) {
      let quiet = true
      for (const d of all) {
        let ok = await syncOn(d)
        if (!ok && d.manager.storageState().status === 'waiting') { // a start-over broke off and its note stayed
          time += NOTE_WAIT + MINUTE
          ok = await syncOn(d)
        }
        expect(ok, `${d.name} could not sync: ${d.manager.storageState().message}`).toBe(true)
        // Files written count too: two devices could undo each other's in every round.
        const { updatedLocally, written, removed } = d.manager.storageState().lastReport!
        if (updatedLocally || written || removed) quiet = false
      }
      quietRounds = quiet ? quietRounds + 1 : 0
      expect(round, 'devices keep changing the files').toBeLessThan(8)
    }
    failing = was
  }

  const newDevice = async (): Promise<Device> => {
    const app = await appNumber(devices.length)
    note(`d${devices.length + 1} is new`)
    await app.manager.disconnect()
    await writeRows(app, {})
    app.edits.clearEdits()
    const d: Device = { ...app, name: `d${devices.length + 1}`, now: makeClock(), zone: pick(ZONES), older: {}, locks: locksOfOneDevice() }
    await on(d, async () => {
      await d.data.setOriginalsLimit(0)
      await d.manager.connect(backend.id)
    })
    d.older = await readRows(d)
    return d
  }

  // --- The account ---

  let count = 0
  const typed = new Map<string, string>() // word -> the entry it was typed in
  /** Words that somebody replaced while looking at them, or gave up. They may be gone. */
  const settled = new Set<string>()
  const history = new Map<string, Version[]>() // entry -> what was done to it, on any device
  const erased = new Set<string>() // entries that were deleted for good
  /** Entries that a device still knew as deleted for good when the journal was started over: it can pass that on. */
  const maybeErased = new Set<string>()
  /** Entries that a device had sent, or knew as deleted, before the journal was started over: it can still pass those on. */
  const unsure = new Set<string>()
  /** Photos that may be gone from storage: an entry with them was (or was going to be) deleted for good, or the journal started over. */
  const loosePhotos = new Set<string>()

  /** Photos that an entry deleted for good had, then or before, as far as the device that deleted it knew: their files must be gone from storage. */
  const erasedPhotos = new Set<string>()

  /** Photos whose file somebody deleted from storage by hand while a device still had them: they must stay somewhere. */
  const removedByHand = new Set<string>()

  const newText = () => `t${++count}${pick(['', ' #work', ' #home', ' @sarah', ' +"Book"', '\n## 09:14\nnot a heading'])}`

  /** Do something to the entries of a device, and write down which of them it changed. */
  const change = async (d: Device, what: string, job: () => Promise<unknown>) => {
    const before = new Map((await rowsOf(d)).map((e) => [e.id, e]))
    // The journal was started over and this device does not know yet. It will forget what it deleted meanwhile; or not, when it
    // has only just connected again.
    const marker = await readMarker(storage)
    const behind = !!marker && (await d.data.getMeta<string | null>(resetKey(backend.id), null)) !== marker.id
    await job()
    const changed: string[] = []
    for (const e of await rowsOf(d)) {
      const old = before.get(e.id)
      if (old && old.updatedAt === e.updatedAt && old.deleted === e.deleted) continue
      expect(e.dirty, `${what} left ${e.id} unmarked`).toBe(1)
      // Deleted for good on another device, which this one has not heard yet: its new photos go too.
      if (erased.has(e.id) || maybeErased.has(e.id)) for (const i of entryImages(e)) loosePhotos.add(i.hash)
      if (old) expect(e.updatedAt).toBeGreaterThan(old.updatedAt)
      if (behind && e.deleted) {
        for (const x of [e, ...(await d.data.db.versions.where('entryId').equals(e.id).toArray())]) settled.add(wordOf(x))
        history.delete(e.id)
        unsure.add(e.id)
      } else history.set(e.id, [...(history.get(e.id) ?? []), { stamp: e.updatedAt, deleted: !!e.deleted, word: wordOf(e) }])
      changed.push(`${e.id.slice(-4)}=${wordOf(e)}@${e.updatedAt}${e.deleted ? ' deleted' : ''}${entryImages(e).map((i) => ` photo ${parseInt(i.hash, 16)}`).join('')}`)
    }
    note(`${d.name} ${what} ${changed.join(', ')}`)
  }

  const attach = async (d: Device): Promise<ImageRef> => {
    const n = ++count
    const image: ImageRef = { hash: photoHash(n), ext: 'jpg', w: 4, h: 3 }
    const blob = new Blob([`photo ${n}`])
    await d.data.db.blobs.put({ hash: image.hash, blob, mime: 'image/jpeg', size: blob.size, onRemote: 0, addedAt: Date.now() })
    await d.data.db.thumbs.put({ hash: image.hash, blob: new Blob([`thumb ${n}`]), w: 4, h: 3 })
    return image
  }

  /** Something the person does in the app. */
  const act = (d: Device) =>
    on(d, async () => {
      const { data, edits } = d
      // Unsent writing of an entry that was deleted for good on another device: the app asks what to do with it.
      for (const kept of edits.allEdits().filter(edits.isErased)) {
        saw('unsent writing of an erased entry')
        if (chance(0.7)) {
          await change(d, 'save erased as new', async () => {
            const e = await data.saveEditAsNew(kept)
            typed.set(wordOf(kept), e!.id)
          })
        }
        edits.dropEdit(kept.base.id)
      }
      const rows = await rowsOf(d)
      const live = rows.filter((e) => !e.deleted)
      const inTrash = rows.filter((e) => e.deleted && !e.purged)
      const dice = random()
      if (!live.length || dice < 0.25) {
        const text = newText()
        const images = chance(0.3) ? [await attach(d)] : []
        const at = chance(0.3) ? Date.now() - Math.floor(random() * 2 * DAY) : undefined
        await change(d, 'add', async () => {
          const e = await data.addEntry(text, images, at)
          typed.set(wordOf({ text }), e!.id)
        })
      } else if (dice < 0.33) {
        // Something is typed in an edit box now, and saved some time later. One box at a time.
        const base = pick(live)
        edits.clearEdits()
        edits.keepEdit({ base, text: `${base.text} and`, photos: entryImages(base), time: null })
      } else if (dice < 0.55) {
        // The edit box, perhaps one that was opened a while ago.
        let base = edits.allEdits()[0]?.base ?? pick(live)
        const { id } = base
        const text = newText()
        const word = wordOf({ text })
        const images = chance(0.2) ? [...entryImages(base), await attach(d)] : chance(0.1) ? [] : entryImages(base)
        const earlier = chance(0.2) ? Math.min(Date.now(), base.createdAt) - Math.floor(random() * DAY) : undefined
        await change(d, 'edit', async () => {
          for (;;) {
            const now = await data.db.entries.get(base.id)
            const result = await data.saveEdit(base, { text, images, time: earlier })
            if (result === null) {
              expect(now!.text, 'an edit was saved over a newer version that was not shown').toBe(base.text)
              typed.set(word, base.id)
              settled.add(wordOf(now!))
              return
            }
            if (result === data.GONE) {
              saw('edited entry was gone')
              const e = await data.saveEditAsNew({ base, text, photos: images, time: earlier ?? null })
              typed.set(word, e!.id)
              return
            }
            saw('newer version was shown')
            expect(await data.db.entries.get(base.id)).toEqual(now) // nothing was written over it
            if (chance(0.5)) return // "Keep the newer one"
            base = result
          }
        })
        edits.dropEdit(id)
      } else if (dice < 0.62) {
        await change(d, 'delete', () => data.deleteEntry(pick(live).id))
      } else if (dice < 0.67) {
        if (inTrash.length) await change(d, 'restore', () => data.restoreEntry(pick(inTrash).id))
      } else if (dice < 0.73) {
        const [from, to] = pick([['work', 'job'], ['job', 'work'], ['home', 'work'], ['@sarah', '@sara']])
        await change(d, 'rename tag', () => data.renameTag(from, to))
      } else if (dice < 0.77) {
        await change(d, 'track', () => data.setTracking(pick(live).id, pick(['done', 'open', 'starred'] as never[])))
      } else if (dice < 0.83) {
        const e = pick(live)
        const images = entryImages(e).length && chance(0.4) ? [] : [...entryImages(e), await attach(d)]
        await change(d, 'photos', () => data.setEntryImages(e.id, images))
      } else if (dice < 0.89) {
        const versions = await data.db.versions.toArray()
        if (!versions.length) return
        const v = pick(versions)
        const now = await data.db.entries.get(v.entryId)
        await change(d, 'bring back', async () => {
          if (!(await data.bringBack(v.key))) return
          saw('older version brought back')
          settled.delete(wordOf(v))
          if (now && wordOf(now) !== wordOf(v)) expect((await data.db.versions.toArray()).map(wordOf)).toContain(wordOf(now))
        })
      } else {
        // Drop full copies of photos, as when the space for them is used up.
        await data.setOriginalsLimit(pick([NO_SPACE, 0]))
      }
    })

  /** "Delete permanently". It syncs first, and does nothing when that fails. */
  const eraseOn = (d: Device) =>
    on(d, async () => {
      const targets = (await rowsOf(d)).filter((e) => e.deleted && !e.purged && chance(0.5))
      if (!targets.length) return
      // As any device knows them: another entry can have the same photo, and a device that sent it does not notice that it is
      // gone (docs/LIMITS-AND-IDEAS.md).
      for (const other of devices) {
        for (const e of await other.data.withEveryPhoto((await rowsOf(other)).filter((r) => targets.some((t) => t.id === r.id)))) for (const i of entryImages(e)) loosePhotos.add(i.hash)
      }
      const photos = await d.data.withEveryPhoto(targets) // also those that were taken out before
      try {
        await d.manager.purgeDeleted(targets.map((e) => e.id))
      } catch (e) {
        expect(String(e)).toMatch(/offline|disk full|erasing the journal/) // the last: another device is starting over
      }
      await d.manager.syncNow({ force: true }) // it started one itself: wait for it
      for (const e of await rowsOf(d)) {
        if (!e.purged || erased.has(e.id)) continue
        erased.add(e.id)
        saw('deleted for good')
        const t = targets.find((x) => x.id === e.id && x.updatedAt === e.updatedAt) // else another version arrived first
        if (t) for (const p of photos) if (p.id === t.id) for (const i of entryImages(p)) erasedPhotos.add(i.hash)
      }
      note(`${d.name} erase`)
    })

  /** "Start over": only what other devices never sent is left. */
  const startOverOn = (d: Device) =>
    on(d, async () => {
      const before = (await readMarker(storage))?.id
      const during = meanwhile
      const calm = chance(0.5) // nobody else does anything until all have heard of it, so what is left then can only be old
      if (calm) meanwhile = null
      // Somebody who syncs just then must not bring the old journal back.
      const others = devices.filter((o) => o !== d)
      justEmptied = async () => {
        const was = meanwhile
        meanwhile = null // or this device could be asked to sync, and wait for its own start-over for ever
        await syncOn(pick(others))
        meanwhile = was
      }
      let heard = true // else it was done, but this device thinks it failed: then it keeps what it did not send, like the others
      await d.manager.startOver().catch((e) => {
        expect(String(e)).toMatch(/offline/)
        heard = false
      })
      justEmptied = null
      const now = (await readMarker(storage))?.id
      const done = now !== undefined && now !== before // none at all: it broke off right after the emptying
      note(`${d.name} start over ${done}`)
      // Also when it broke off: then storage can be empty, and only the first device to notice sends its photos again
      // (docs/LIMITS-AND-IDEAS.md).
      for (const other of devices) {
        const open = other.edits.allEdits().map((e) => e.base) // perhaps only the storage had the full copy of a photo in it
        for (const e of [...(await other.data.entriesWithOldPhotos()), ...open]) for (const i of entryImages(e)) loosePhotos.add(i.hash)
      }
      if (!done) {
        // The storage can be empty then, with its list of what was deleted for good. Older app data can show that again.
        for (const id of erased) maybeErased.add(id)
        erased.clear()
        erasedPhotos.clear()
        await d.manager.syncNow({ force: true })
        meanwhile = during
        return
      }
      saw('started over')
      const kept = new Map<string, Version[]>()
      const words = new Set<string>()
      let allFollow = heard && calm
      for (const other of devices) {
        const finished = (await other.data.getMeta<number | null>(`lastSync:${backend.id}`, null)) !== null
        if (!finished || !other.manager.storageState().backendId || (await other.data.getMeta<string | null>(resetKey(backend.id), null)) === null) allFollow = false
        for (const e of other === d && heard ? [] : await rowsOf(other)) {
          if (!e.dirty || e.deleted) unsure.add(e.id) // it can also still pass on a deletion
          if (e.purged) maybeErased.add(e.id)
          if (!e.dirty || e.deleted) continue
          words.add(wordOf(e))
          kept.set(e.id, [...(kept.get(e.id) ?? []), { stamp: e.updatedAt, deleted: false, word: wordOf(e) }])
        }
      }
      for (const word of typed.keys()) if (!words.has(word)) settled.add(word)
      history.clear()
      for (const [id, versions] of kept) history.set(id, versions)
      await d.manager.syncNow({ force: true }) // it started one itself: wait for it
      if (allFollow) await settle()
      meanwhile = during
      if (!allFollow) return
      for (const other of devices) {
        const left = (await rowsOf(other)).filter((e) => !e.deleted && !kept.has(e.id)).map((e) => e.id)
        expect(left, `${other.name} still has the journal from before the start-over`).toEqual([])
      }
      saw('start over followed by everybody')
    })

  /** Every word somebody can still read on a device: in entries, deleted ones and older versions. */
  const readable = async (d: Device): Promise<Set<string>> =>
    new Set([...(await rowsOf(d)), ...(await d.data.db.versions.toArray())].flatMap((e) => wordsIn(e.text)))

  /** An older copy of the app data is put back. Only when everything was sent; what was only there is given up. */
  const putBackOlder = async (d: Device) => {
    await settle()
    const before = await readable(d)
    const unsent = await d.data.db.blobs.where('onRemote').equals(0).primaryKeys() // photos that only deleted entries or older versions use
    for (const hash of await d.data.db.thumbs.toCollection().primaryKeys()) if (!(await storage.hasBlob(thumbPath(hash)))) unsent.push(hash)
    const sent = new Set((await rowsOf(d)).filter((e) => !e.deleted).map(wordOf))
    // The app starts again then and reads the saved storage; here it keeps running, so it keeps the one it has open.
    const storageRow = (await d.data.db.meta.get('storage'))!
    await writeRows(d, d.older)
    await d.data.db.meta.put(storageRow)
    // Entries, and deletions, from before a start-over can come along.
    if (await readMarker(storage)) {
      for (const e of await rowsOf(d)) unsure.add(e.id)
      // The start-over erased the full copies in the storage, and perhaps nobody else knew these photos any more.
      for (const e of await d.data.entriesWithOldPhotos()) for (const i of entryImages(e)) loosePhotos.add(i.hash)
    }
    d.edits.clearEdits()
    for (const hash of [...removedByHand, ...unsent]) loosePhotos.add(hash) // perhaps only this device had it
    for (const word of before) if (!sent.has(word)) settled.add(word)
    saw('older app data put back')
    note(`${d.name} older data`)
  }

  /** Somebody changes a text in a day file, by hand. Only when nobody has something to send (else the app wins). */
  const editByHand = async (d: Device) => {
    await settle()
    const files = (await storage.list()).filter((f) => dayFromPath(f.path))
    if (!files.length) return
    const { path } = pick(files)
    const text = (await storage.read(path))!
    // Not in a copy that was left behind in another day's file: that one does not count.
    const current = new Set((await rowsOf(d)).filter((e) => !e.deleted).map((e) => `${e.id} ${e.updatedAt}`))
    const words = parseDay(text, dayFromPath(path)!).filter((e) => current.has(`${e.id} ${e.updatedAt}`)).map(wordOf)
    if (!words.length) return
    const old = pick(words)
    const word = `t${++count}`
    await storage.write(path, text.replace(new RegExp(`\\b${old}\\b`), word))
    const id = parseDay(text, dayFromPath(path)!).find((e) => wordOf(e) === old)!.id
    typed.set(word, id)
    settled.add(old)
    failing = false
    await syncOn(d)
    failing = true
    const e = (await rowsOf(d)).find((r) => r.id === id)!
    expect(wordOf(e), 'an edit by hand was not taken over').toBe(word)
    history.set(id, [...(history.get(id) ?? []), { stamp: e.updatedAt, deleted: false, word }])
    saw('edited by hand')
  }

  /** Somebody deletes a photo's file in the storage, by hand. A device that has the full photo must not drop it then. */
  const removePhotoByHand = async (d: Device) => {
    const held = new Set(await d.data.db.blobs.toCollection().primaryKeys())
    const entries = (await rowsOf(d)).filter((e) => !e.deleted && entryImages(e).some((i) => held.has(i.hash)))
    if (!entries.length) return
    const e = pick(entries)
    const image = entryImages(e).find((i) => held.has(i.hash))!
    for (const y of ['2026', '2027']) await storage.removeBlob(imagePath(`${y}-01-01`, image))
    removedByHand.add(image.hash)
    saw('photo file removed by hand')
    note(`photo ${parseInt(image.hash, 16)} removed from storage by hand`)
  }

  /** The day files and photos are gone from the storage. The device that notices sends back all it has. */
  const loseFiles = async (d: Device) => {
    await settle()
    const held = new Set(await d.data.db.blobs.toCollection().primaryKeys())
    const back: string[] = []
    for (const e of await rowsOf(d)) {
      if (e.deleted) continue
      for (const i of entryImages(e)) {
        for (const y of ['2026', '2027']) await storage.removeBlob(imagePath(`${y}-01-01`, i))
        if (held.has(i.hash)) back.push(imagePath(homeDay(e), i))
        loosePhotos.add(i.hash) // when only another device has it, nobody notices (docs/LIMITS-AND-IDEAS.md)
      }
    }
    const files = (await storage.list()).filter((f) => dayFromPath(f.path))
    for (const { path } of files) await storage.remove(path)
    failing = false
    await syncOn(d)
    failing = true
    if (!files.length) return
    for (const path of back) expect(await storage.hasBlob(path), `${path} was not sent again`).not.toBeNull()
    if (back.length) saw('photos sent again')
    note(`${d.name} sent the lost files again`)
  }

  /** An entry gets a time on an earlier day, while nobody else does anything. It must leave the old day's file. */
  const moveDay = async (d: Device) => {
    await settle()
    const entries = (await rowsOf(d)).filter((e) => !e.deleted)
    if (!entries.length) return
    const e = pick(entries)
    const filesWithIt = async () => {
      const paths = (await storage.list()).map((f) => f.path).filter((p) => dayFromPath(p))
      const texts = await Promise.all(paths.map((p) => storage.read(p)))
      return paths.filter((p, i) => parseDay(texts[i]!, dayFromPath(p)!).some((x) => x.id === e.id))
    }
    const before = await filesWithIt()
    expect(before, `${e.id} is in one file`).toHaveLength(1)
    failing = false
    const fileDate = Date.parse(dayFromPath(before[0])!) // can be earlier than the entry's own day
    await on(d, () => change(d, 'move', () => d.data.updateEntry(e.id, e.text, entryImages(e), Math.min(Date.now(), e.createdAt, fileDate) - 2 * DAY)))
    await syncOn(d)
    failing = true
    const after = await filesWithIt()
    expect(after, `${e.id} was moved to another day`).toHaveLength(1)
    expect(after, `${e.id} is still in the old day's file`).not.toEqual(before)
    saw('moved to another day')
  }

  // --- The run ---

  for (let i = 0; i < 2; i++) devices.push(await newDevice())
  meanwhile = async (device) => {
    const other = pick(devices)
    const typing = other === device || chance(0.5) // on this device too: typing goes on during a sync
    if (typing) await act(other)
    if (!typing) await syncOn(other)
    saw('something during a sync')
  }

  for (let step = 0; step < STEPS; step++) {
    time += Math.floor(random() * (chance(0.1) ? 8 * HOUR : 10 * MINUTE))
    const d = pick(devices)
    const dice = random()
    if (dice < 0.62) await act(d)
    else if (dice < 0.91) await syncOn(d)
    else if (dice < 0.93) await eraseOn(d)
    else if (dice < 0.94) d.zone = pick(ZONES) // a trip
    else if (dice < 0.95) d.now = makeClock() // somebody set the clock, right or wrong
    else if (dice < 0.96) d.older = await readRows(d)
    else if (dice < 0.965) await putBackOlder(d)
    else if (dice < 0.975) await editByHand(d)
    else if (dice < 0.98) {
      await on(d, () => d.manager.disconnect())
      if (chance(0.5)) {
        await eraseOn(d)
        saw('erased while stopped')
      }
      if (chance(0.5)) await startOverOn(pick(devices.filter((o) => o !== d)))
      await connectAgain(d)
    } else if (dice < 0.986) await startOverOn(d)
    else if (dice < 0.989) await removePhotoByHand(d)
    else if (dice < 0.992) await loseFiles(d)
    else if (dice < 0.995) await moveDay(d)
    else if (dice < 0.998 && devices.length < MAX_DEVICES) devices.push(await newDevice())
  }

  // --- The checks ---

  meanwhile = null
  failing = false
  await settle()
  // Questions nobody answered hold on to photos: the answer is "Erase".
  for (const d of devices) for (const kept of d.edits.allEdits().filter(d.edits.isErased)) d.edits.dropEdit(kept.base.id)
  await settle()
  // Before the new device comes: it would tidy up what the others left behind.
  const inFiles: Entry[] = []
  for (const { path } of await storage.list()) {
    const day = dayFromPath(path)
    if (day) inFiles.push(...parseDay((await storage.read(path))!, day))
  }
  const fresh = await newDevice() // it has only what is in the storage
  await settle([fresh])

  const all = new Map<Device, Entry[]>()
  for (const d of [...devices, fresh]) all.set(d, await rowsOf(d))
  const live = (d: Device) =>
    all.get(d)!.filter((e) => !e.deleted).map(({ id, text, createdAt, updatedAt, images }) => ({ id, text, createdAt, updatedAt, images: images ?? [] }))

  // 1. Everybody has the same journal, and it is what the files say, with each entry in one file.
  for (const d of [...devices.slice(1), fresh]) expect(live(d), `${d.name} has another journal than ${devices[0].name}`).toEqual(live(devices[0]))
  // Also not an old copy in another day's file, of an entry that was moved or deleted.
  expect(inFiles.map((e) => `${e.id} ${e.updatedAt} ${e.text}`).sort()).toEqual(live(fresh).map((e) => `${e.id} ${e.updatedAt} ${e.text}`).sort())
  for (const d of [...devices, fresh]) expect(all.get(d)!.filter((e) => e.dirty)).toEqual([])

  // 2. Nothing that was typed is lost: somebody can still read it, unless it was replaced by somebody who saw it.
  const words = new Set<string>()
  for (const d of devices) for (const w of await readable(d)) words.add(w)
  for (const [word, id] of typed) {
    if (!settled.has(word) && !erased.has(id) && !maybeErased.has(id)) expect(words.has(word), `"${word}" (${id}) is lost`).toBe(true)
  }

  // 3. The newest edit wins, by its stamp. Only not when two edits had the same one.
  for (const [id, versions] of history) {
    const newest = Math.max(...versions.map((v) => v.stamp))
    const winners = versions.filter((v) => v.stamp === newest)
    if (erased.has(id) || maybeErased.has(id) || unsure.has(id)) continue
    const entry = live(fresh).find((e) => e.id === id)
    // Two texts with one stamp count as an edit by hand, which gets a newer stamp than anybody made: that can also beat a deletion.
    const texts = versions.filter((v) => !v.deleted)
    if (texts.some((v, i) => texts.some((o, k) => k > i && o.stamp === v.stamp))) {
      saw('two edits with one stamp')
      if (entry) expect(entry.updatedAt).toBeGreaterThanOrEqual(newest)
      continue
    }
    if (winners.some((v) => v.deleted)) expect(entry, `${id} was deleted last, but it is there`).toBeUndefined()
    else {
      expect(entry, `${id} is gone, but nobody deleted it last`).toBeDefined()
      expect([entry!.updatedAt, wordOf(entry!)], `${id} is not the newest version`).toEqual([newest, winners[0].word])
    }
  }

  // 4. Nothing is left of what was deleted for good, on any device or in the files.
  const gone = new Set([...typed].filter(([, id]) => erased.has(id)).map(([word]) => word))
  for (const w of [...words, ...inFiles.map(wordOf)]) expect(gone.has(w), `"${w}" was deleted for good, but can still be read`).toBe(false)

  // 5. Nor are its photos left in storage, in any year, unless something else still uses them.
  const inUse = new Set<string>()
  for (const d of [...devices, fresh]) for (const e of await d.data.entriesWithOldPhotos()) if (!e.purged) for (const i of entryImages(e)) inUse.add(i.hash)
  for (const hash of erasedPhotos) {
    if (inUse.has(hash)) continue
    const paths = [thumbPath(hash), ...['2025', '2026', '2027'].map((y) => imagePath(`${y}-01-01`, { hash, ext: 'jpg' }))]
    for (const path of paths) expect(await storage.hasBlob(path), `${path} was deleted for good, but is still in storage`).toBeNull()
    saw('erased photo checked')
  }

  // 6. The new device can open every photo of the journal in full, and every device can show it small.
  for (const e of all.get(fresh)!.filter((r) => !r.deleted)) {
    for (const i of entryImages(e)) {
      if (loosePhotos.has(i.hash)) continue
      await fresh.data.db.blobs.delete(i.hash) // opened for another entry before: this one must find it by itself
      const opened = await on(fresh, () => fresh.manager.loadOriginal(i, homeDay(e)))
      let blob = opened.kind === 'ok' ? opened.blob : null
      if (blob && !(await storage.hasBlob(imagePath(homeDay(e), i)))) saw('photo left in another year')
      for (const d of devices) if (!blob && removedByHand.has(i.hash)) blob = (await d.data.db.blobs.get(i.hash))?.blob ?? null
      expect(await blob?.text(), `photo ${i.hash} of ${e.id} cannot be opened (${opened.kind})`).toBe(`photo ${parseInt(i.hash, 16)}`)
      for (const d of [...devices, fresh]) expect(await d.data.db.thumbs.get(i.hash), `${d.name} has no thumbnail of ${i.hash}`).toBeDefined()
      saw('photo checked')
    }
  }
  return { seen, trace: [...trace, JSON.stringify(live(fresh))].join('\n') }
}

/** Make the database write after the first `allowed` ones fail. */
function failWrites(allowed: number): () => void {
  let writes = 0
  const { put } = IDBObjectStore.prototype
  const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
    if (++writes > allowed) throw new Error('disk full')
    return put.apply(this, args)
  })
  return () => spy.mockRestore()
}

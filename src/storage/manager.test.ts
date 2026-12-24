import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeEntry } from '../lib/entry'
import type { memoryStore } from './memory'
import { locksOfOneDevice } from './testLocks'
import type { StorageBackend } from './types'

/*
 * manager.ts is a singleton that starts timers and reads the page (location, history, document), so each test loads
 * a fresh copy with a fake page and two fake storage modules: "cloud" signs in on another site (has resumeSetup),
 * "local" is folder-like (asks for permission again). Both keep their files in memory.
 */

type MemStore = ReturnType<typeof memoryStore>

const h = vi.hoisted(() => ({
  stores: {} as Record<string, MemStore>,
  calls: [] as string[],
  resumeError: null as Error | null,
  openRefuses: false,
  localName: 'L', // the folder the "local" module picks next
}))

vi.mock('./backends', async () => {
  const { memoryStore } = await import('./memory')
  const storeOf = (key: string) => (h.stores[key] ??= memoryStore())
  const cloud: StorageBackend<{ account: string }> = {
    id: 'cloud',
    name: 'Cloud',
    description: '',
    unsupportedReason: () => null,
    async setup() {
      h.calls.push('cloud.setup')
      return new Promise<never>(() => {}) // leaves the page, like Dropbox
    },
    async resumeSetup(href) {
      h.calls.push(`cloud.resume ${new URL(href).search}`)
      if (h.resumeError) throw h.resumeError
      const account = new URL(href).searchParams.get('code') ?? ''
      return { config: { account }, store: storeOf(`cloud:${account}`), label: `Cloud ${account}` }
    },
    accountOf: (config) => (config.account === 'unknown' ? null : config.account),
    async open(config, interactive) {
      h.calls.push(`cloud.open ${config.account} ${interactive}`)
      if (h.openRefuses) return { ok: false, reason: 'needs-permission' }
      return { ok: true, store: storeOf(`cloud:${config.account}`), label: `Cloud ${config.account}` }
    },
  }
  const local: StorageBackend<{ name: string }> = {
    id: 'local',
    name: 'Local',
    description: '',
    unsupportedReason: () => null,
    async setup() {
      h.calls.push('local.setup')
      return { config: { name: h.localName }, store: storeOf(`local:${h.localName}`), label: `Local ${h.localName}` }
    },
    async open(config, interactive) {
      h.calls.push(`local.open ${config.name} ${interactive}`)
      if (h.openRefuses && !interactive) return { ok: false, reason: 'needs-permission' }
      return { ok: true, store: storeOf(`local:${config.name}`), label: `Local ${config.name}` }
    },
  }
  const BACKENDS = [cloud, local] as StorageBackend<never>[]
  return { BACKENDS, PLANNED_BACKENDS: [], backendById: (id: string) => BACKENDS.find((b) => b.id === id) }
})

const APP = 'https://app.example.test/diary/'
const DAY = new Date(2026, 10, 8, 9).getTime()

let page: { doc: EventTarget & { visibilityState: string }; replaced: string[] }
let m: typeof import('./manager')
let dbm: typeof import('../lib/db')

/** A fresh app start at `href`, with a fake page around it. */
async function load(href = APP) {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const replaced: string[] = []
  vi.stubGlobal('document', doc)
  vi.stubGlobal('location', new URL(href))
  vi.stubGlobal('history', { state: null, replaceState: (_s: unknown, _t: string, u: string) => { replaced.push(String(u)) } })
  vi.stubGlobal('navigator', { locks: locksOfOneDevice() }) // a closed tab has let go of its locks
  page = { doc, replaced }
  dbm?.db.close() // the previous "app start" lets go of the database, like a closed tab
  vi.resetModules()
  dbm = await import('../lib/db')
  m = await import('./manager')
}

/** Wait until `check` holds (for work started by an event handler). */
async function until(check: () => boolean | Promise<boolean>, what: string) {
  for (let i = 0; i < 200; i++) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 5))
  }
  throw new Error(`timed out waiting for: ${what}`)
}

/** The app opened when the 30 days of the old versions are over, and again a day later: only the second look deletes. */
const oldVersionsExpire = async () => {
  for (const days of [31, 32]) await dbm.expireVersions(Date.now() + days * 86_400_000)
}

const saved = () => dbm.getMeta<{ backendId: string; config: unknown; connectedAt?: number } | null>('storage', null)
const startedSignIn = (backendId = 'cloud') =>
  dbm.setMeta('oauth:pending', { backendId, state: 's', verifier: 'v', redirectUri: APP, startedAt: Date.now() })

beforeEach(() => {
  h.stores = {}
  h.calls = []
  h.resumeError = null
  h.openRefuses = false
  h.localName = 'L'
  vi.spyOn(globalThis, 'setInterval').mockImplementation((() => 0) as unknown as typeof setInterval) // no 5-minute timer
})

afterEach(async () => {
  await dbm?.db.delete() // the next test opens a new, empty database under the same name
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('manager: finishing a sign-in when the page loads again', () => {
  it('adopts the new storage, cleans the URL, saves it with connectedAt and syncs into it', async () => {
    await load()
    await dbm.db.entries.put(makeEntry('written before connecting', DAY, 'e1'))
    await dbm.db.blobs.put({ hash: 'aaaaaaaaaaaaaaaa', blob: new Blob([new Uint8Array(4)]), mime: 'image/jpeg', size: 4, onRemote: 1, addedAt: 1 })
    await dbm.setMeta('sync:cloud', { revs: { 'old/path.md': 'r9' } }) // from an earlier Dropbox: must not carry over
    await startedSignIn()
    await load(`${APP}?code=A1&state=s&keep=1`)
    await m.initStorage()

    expect(h.calls).toEqual(['cloud.resume ?code=A1&state=s&keep=1']) // no second open of the same storage
    expect(page.replaced).toEqual([`${APP}?keep=1`])
    const s = m.storageState()
    expect(s).toMatchObject({ backendId: 'cloud', label: 'Cloud A1', status: 'ok', signInError: null, restored: true })
    const stored = await saved()
    expect(stored).toMatchObject({ backendId: 'cloud', config: { account: 'A1' } })
    expect(stored?.connectedAt).toBeGreaterThan(0)
    expect(h.stores['cloud:A1'].files.has('2026/2026-11-08.md')).toBe(true) // the first sync ran
    expect((await dbm.db.blobs.get('aaaaaaaaaaaaaaaa'))?.onRemote).toBe(0) // the new storage doesn't have the photo yet
  })

  it('a failed return shows a message and opens the storage that was already chosen', async () => {
    await load()
    await dbm.setMeta('storage', { backendId: 'local', config: { name: 'L' } })
    await startedSignIn()
    h.resumeError = new Error('Sign-in was canceled.')
    await load(`${APP}?error=access_denied&state=s`)
    await m.initStorage()

    expect(page.replaced).toEqual([APP])
    expect(m.storageState()).toMatchObject({ backendId: 'local', status: 'ok', signInError: 'Sign-in was canceled.' })
    expect((await saved())?.backendId).toBe('local')
    m.dismissSignInError()
    expect(m.storageState().signInError).toBeNull()
  })

  it('a return nobody started is reported and changes nothing', async () => {
    await load(`${APP}?code=X&state=s`)
    await m.initStorage()
    expect(h.calls).toEqual([])
    expect(m.storageState()).toMatchObject({ backendId: null, status: 'off', restored: true })
    expect(m.storageState().signInError).toMatch(/not started here/)
    expect(page.replaced).toEqual([APP])
  })

  it('an ordinary start leaves the URL alone and opens the saved storage', async () => {
    await load()
    await dbm.setMeta('storage', { backendId: 'cloud', config: { account: 'A1' }, connectedAt: 5 })
    await load(`${APP}?q=x`)
    await m.initStorage()
    expect(page.replaced).toEqual([])
    expect(h.calls).toEqual(['cloud.open A1 false'])
    expect(m.storageState()).toMatchObject({ backendId: 'cloud', status: 'ok', signInError: null })
  })
})

describe('manager: signing in with another account', () => {
  const FILE = '2026/2026-11-08.md'
  let dialog: typeof import('../lib/dialog')

  /** This device used account A1 and has an entry; `before` may change the storage before the sign-in starts. */
  async function usedA1(before: () => Promise<unknown> = async () => {}) {
    await load()
    await dbm.setMeta('storage', { backendId: 'cloud', config: { account: 'A1' }, connectedAt: 1 })
    await dbm.db.entries.put(makeEntry('mine', DAY, 'e1'))
    await load()
    await m.initStorage()
    await before()
  }

  /** The page loads again on the return from signing in as `account`. */
  async function returnAs(account: string) {
    await startedSignIn()
    await load(`${APP}?code=${account}&state=s`)
    dialog = await import('../lib/dialog')
    await m.initStorage()
  }

  /** The question on screen, which must be there. */
  function question() {
    const q = dialog.currentDialog()
    expect(q?.message).toMatch(/different Cloud account/)
    return q!
  }

  it('asks before anything reaches the other account, and goes on with the old one meanwhile', async () => {
    await usedA1()
    await returnAs('B2')
    question()
    await m.syncNow({ force: true })
    expect(h.stores['cloud:B2'].files.size).toBe(0)
    expect(await saved()).toMatchObject({ config: { account: 'A1' }, connectedAt: 1 })
    expect(m.storageState()).toMatchObject({ backendId: 'cloud', label: 'Cloud A1', status: 'ok', restored: true })
    expect(page.replaced).toEqual([APP]) // a reload does not try this sign-in again
  })

  it('Cancel leaves the old storage as it was', async () => {
    await usedA1()
    await returnAs('B2')
    dialog.settleDialog(question(), false)
    await m.syncNow({ force: true })
    expect(h.stores['cloud:B2'].files.size).toBe(0)
    expect(await saved()).toMatchObject({ config: { account: 'A1' }, connectedAt: 1 })
    expect(m.storageState()).toMatchObject({ label: 'Cloud A1', signInError: null })
    await returnAs('B2')
    question() // canceling is not remembered as a yes
  })

  it('"Use this account" goes on, and that account is the known one from then on', async () => {
    await usedA1()
    await returnAs('B2')
    dialog.settleDialog(question(), true)
    await until(() => h.stores['cloud:B2'].files.has(FILE), 'synced to the new account')
    expect(await saved()).toMatchObject({ config: { account: 'B2' } })
    await returnAs('B2')
    expect(dialog.currentDialog()).toBeNull()
    await returnAs('A1')
    question()
  })

  it.each<[string, () => Promise<unknown>]>([
    ['Stop', () => m.disconnect()],
    ['changing to a folder', () => m.connect('local')],
    ['changing to a folder and Stop', async () => { await m.connect('local'); await m.disconnect() }],
    ['Stop and Start over', async () => { await m.disconnect(); await m.startOver() }],
  ])('also notices after %s', async (_what, before) => {
    await usedA1(before)
    const kept = await saved()
    await returnAs('B2')
    dialog.settleDialog(question(), false)
    await m.syncNow({ force: true })
    expect(h.stores['cloud:B2'].files.size).toBe(0)
    expect(await saved()).toEqual(kept)
  })

  it('the same account is not asked about, also after Stop', async () => {
    await usedA1()
    await returnAs('A1')
    expect(dialog.currentDialog()).toBeNull()
    expect((await saved())?.connectedAt).toBeGreaterThan(1)
    await m.disconnect()
    await returnAs('A1')
    expect(dialog.currentDialog()).toBeNull()
    expect(m.storageState()).toMatchObject({ label: 'Cloud A1', status: 'ok' })
  })

  it('an account that cannot be told does not block a sign-in, and does not wipe the one known before', async () => {
    await usedA1()
    await returnAs('unknown')
    expect(dialog.currentDialog()).toBeNull()
    expect(await saved()).toMatchObject({ config: { account: 'unknown' } })
    await returnAs('B2')
    question()
  })

  it('nothing known here (a first sign-in, or an old sign-in without an id) does not block either', async () => {
    await load()
    await dbm.setMeta('storage', { backendId: 'cloud', config: { account: 'unknown' }, connectedAt: 1 })
    await returnAs('B2')
    expect(dialog.currentDialog()).toBeNull()
    expect(await saved()).toMatchObject({ config: { account: 'B2' } })
  })
})

describe('manager: a storage chosen in another tab', () => {
  async function openWith(storage: object) {
    await load()
    await dbm.setMeta('storage', storage)
    await load()
    await m.initStorage()
    h.calls = []
  }
  const show = () => page.doc.dispatchEvent(new Event('visibilitychange'))

  it('is opened here when this window becomes visible', async () => {
    await openWith({ backendId: 'local', config: { name: 'L' }, connectedAt: 1 })
    await dbm.db.entries.put(makeEntry('here', DAY, 'e1'))
    // Another tab (e.g. the browser tab a Dropbox sign-in returned to on Android) chose the cloud storage.
    await dbm.setMeta('storage', { backendId: 'cloud', config: { account: 'B2' }, connectedAt: 2 })
    show()
    await until(() => m.storageState().backendId === 'cloud' && m.storageState().status === 'ok', 'cloud opened')
    expect(h.calls).toContain('cloud.open B2 false')
    expect(m.storageState().label).toBe('Cloud B2')
    await until(() => h.stores['cloud:B2'].files.has('2026/2026-11-08.md'), 'synced into the new storage')
  })

  it('is not reopened when nothing changed, nor for a storage saved by an older version (no connectedAt)', async () => {
    await openWith({ backendId: 'local', config: { name: 'L' }, connectedAt: 1 })
    show()
    await new Promise((r) => setTimeout(r, 30))
    expect(h.calls.filter((c) => c.includes('.open'))).toEqual([])

    await openWith({ backendId: 'local', config: { name: 'L' } })
    show()
    await new Promise((r) => setTimeout(r, 30))
    expect(h.calls.filter((c) => c.includes('.open'))).toEqual([])
  })

  it('this window choosing a storage itself does not count as another tab', async () => {
    await openWith({ backendId: 'cloud', config: { account: 'A1' }, connectedAt: 1 })
    await m.connect('local')
    h.calls = []
    show()
    await new Promise((r) => setTimeout(r, 30))
    expect(h.calls.filter((c) => c.includes('.open'))).toEqual([])
    expect(m.storageState().backendId).toBe('local')
  })
})

describe('manager: start over', () => {
  const MARKER = '.meta/reset.json'
  const entries = () => dbm.db.entries.toArray()

  /** A device already connected to "cloud A1" that has synced before: it remembers `seen` (undefined = old version). */
  async function connectedDevice(seen: string | undefined, texts: string[]) {
    await load()
    await dbm.setMeta('storage', { backendId: 'cloud', config: { account: 'A1' }, connectedAt: 1 })
    if (seen !== undefined) {
      await dbm.setMeta('reset:cloud', seen)
      await dbm.setMeta('sync:cloud', { revs: { '2026/2026-11-08.md': 'r-old' } })
    }
    for (const [i, t] of texts.entries()) await dbm.db.entries.put({ ...makeEntry(t, DAY + i, `e${i}`), dirty: 0 })
    await load()
  }

  it('erases this device and the storage, leaves a marker, and does not clear itself again', async () => {
    await connectedDevice('none', ['one', 'two'])
    await m.initStorage()
    const store = h.stores['cloud:A1']
    expect(store.files.has('2026/2026-11-08.md')).toBe(true)
    store.files.set('notes.md', { content: 'not ours', rev: 'x' })

    await m.startOver()
    expect(await entries()).toEqual([])
    expect([...store.files.keys()].sort()).toEqual([MARKER, 'notes.md'])
    const marker = JSON.parse(store.files.get(MARKER)!.content) as { id: string }
    expect(await dbm.getMeta('reset:cloud', null)).toBe(marker.id)

    await dbm.db.entries.put(makeEntry('a fresh start', DAY + 9, 'n1'))
    await m.syncNow()
    expect(await entries()).toHaveLength(1) // its own new entry is not cleared by its own marker
    expect(store.files.has('2026/2026-11-08.md')).toBe(true)
    expect(m.storageState().startedOverAt).toBeNull()
  })

  it('another device that synced before clears its copy instead of uploading it again, and says so', async () => {
    await connectedDevice('none', ['old phone entry'])
    const store = (h.stores['cloud:A1'] ??= (await import('./memory')).memoryStore())
    store.files.set(MARKER, { content: JSON.stringify({ id: 'm1', at: 1234 }), rev: 'r' })
    store.files.set('2026/2026-11-09.md', { content: '# Monday, 9 November 2026\n\n## 10:00 <!-- id:new1 created:1794218400000 updated:1794218400000 -->\nwritten after the start over\n', rev: 'r2' })

    await m.initStorage()
    expect((await entries()).map((e) => e.text)).toEqual(['written after the start over'])
    expect(store.files.has('2026/2026-11-08.md')).toBe(false) // the old copy was not uploaded
    expect(m.storageState().startedOverAt).toBe(1234)
    expect(await dbm.getMeta('reset:cloud', null)).toBe('m1')
    m.dismissStartedOver()
    expect(m.storageState().startedOverAt).toBeNull()
  })

  it('forgets the unsaved entry of the device that starts over; another device keeps its own, photo included', async () => {
    const photo = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 4 }
    const seed = async () => {
      for (const hash of [photo.hash, 'bbbbbbbbbbbbbbbb']) {
        await dbm.db.blobs.put({ hash, blob: new Blob(['x']), mime: 'image/jpeg', size: 1, onRemote: 1, addedAt: 1 })
        await dbm.db.thumbs.put({ hash, blob: new Blob(['t']), w: 4, h: 4 })
      }
      const draft = await import('../lib/draft') // the copy that this app start uses
      draft.writeDraft({ text: 'half written', photos: [photo] })
      return draft
    }
    await connectedDevice('none', ['old phone entry'])
    let draft = await seed()
    h.stores['cloud:A1'] = (await import('./memory')).memoryStore({ [MARKER]: JSON.stringify({ id: 'm1', at: 1234 }) })
    await m.initStorage() // another device started over
    expect(await entries()).toEqual([])
    expect(draft.readDraft()).toMatchObject({ text: 'half written', photos: [photo] })
    expect((await dbm.db.blobs.toArray()).map((b) => [b.hash, b.onRemote])).toEqual([[photo.hash, 0]]) // to be sent again once saved
    expect(await dbm.db.thumbs.toCollection().primaryKeys()).toEqual([photo.hash])

    draft = await seed()
    await m.startOver()
    expect(draft.readDraft()).toEqual(draft.EMPTY_DRAFT)
    expect(await dbm.db.blobs.count()).toBe(0)
    expect(await dbm.db.thumbs.count()).toBe(0)
  })

  it('keeps the photo of an unfinished edit when another device started over, also when its entry was deleted; saved as new, it is sent', async () => {
    const photo = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 4 }
    await connectedDevice('none', ['old phone entry'])
    await dbm.db.entries.put(makeEntry('with a photo', DAY, 'e9', [photo]))
    await dbm.db.blobs.put({ hash: photo.hash, blob: new Blob(['x']), mime: 'image/jpeg', size: 1, onRemote: 0, addedAt: 1 })
    const edits = await import('../lib/openEdits') // the copy that this app start uses
    edits.keepEdit({ base: (await dbm.db.entries.get('e9'))!, text: 'with a photo, changed', photos: [photo], time: null })
    await dbm.deleteEntry('e9')
    const store = (h.stores['cloud:A1'] = (await import('./memory')).memoryStore({ [MARKER]: JSON.stringify({ id: 'm1', at: 1234 }) }))
    await m.initStorage()
    expect(await dbm.db.entries.count()).toBe(0)

    await dbm.saveEditAsNew(edits.readEdit('e9')!)
    await m.syncNow({ force: true })
    expect(await store.blobs.get('2026/images/aaaaaaaaaaaaaaaa.jpg')?.text()).toBe('x')
  })

  it('a device connecting to a storage that was started over keeps its entries (and uploads them)', async () => {
    await load()
    await dbm.db.entries.put(makeEntry('mine', DAY, 'e1'))
    await m.initStorage()
    h.stores['cloud:A1'] = (await import('./memory')).memoryStore({ [MARKER]: JSON.stringify({ id: 'm1', at: 1 }) })
    await startedSignIn()
    await load(`${APP}?code=A1&state=s`)
    await m.initStorage()
    expect((await entries()).map((e) => e.text)).toEqual(['mine'])
    expect(h.stores['cloud:A1'].files.has('2026/2026-11-08.md')).toBe(true)
    expect(await dbm.getMeta('reset:cloud', null)).toBe('m1')
  })

  it('a device that synced here with an older version, then updated after the start-over, clears (regression)', async () => {
    // The user's phone, 2026-11-12: it had synced with Dropbox before, got the new version only after the PC started
    // over, so it remembered no marker. It must clear instead of uploading its old copy.
    await connectedDevice(undefined, ['old phone entry'])
    await dbm.setMeta('sync:cloud', { revs: { '2026/2026-11-08.md': 'r-old' } }) // it had synced with this storage
    await load()
    h.stores['cloud:A1'] = (await import('./memory')).memoryStore({ [MARKER]: JSON.stringify({ id: 'm1', at: 77 }) })
    await m.initStorage()
    expect(await entries()).toEqual([])
    expect(h.stores['cloud:A1'].files.has('2026/2026-11-08.md')).toBe(false) // nothing uploaded again
    expect(m.storageState().startedOverAt).toBe(77)
    expect(await dbm.getMeta('reset:cloud', null)).toBe('m1')
  })

  it('a device that never synced with this storage (nothing remembered) keeps its entries and notes the marker', async () => {
    await connectedDevice(undefined, ['kept'])
    h.stores['cloud:A1'] = (await import('./memory')).memoryStore({ [MARKER]: JSON.stringify({ id: 'm1', at: 1 }) })
    await m.initStorage()
    expect((await entries()).map((e) => e.text)).toEqual(['kept'])
    expect(await dbm.getMeta('reset:cloud', null)).toBe('m1')
  })

  it('without storage it erases this device only; with storage it needs access first', async () => {
    await load()
    await dbm.db.entries.put(makeEntry('local only', DAY, 'e1'))
    await m.initStorage()
    await m.startOver()
    expect(await entries()).toEqual([])

    await dbm.db.delete()
    await connectedDevice('none', ['kept'])
    h.openRefuses = true
    await m.initStorage()
    await expect(m.startOver()).rejects.toThrow(/Allow access/)
    expect((await entries()).map((e) => e.text)).toEqual(['kept'])
  })

  it('a storage that can\'t be emptied leaves everything as it was', async () => {
    await connectedDevice('none', ['kept'])
    await m.initStorage()
    const store = h.stores['cloud:A1']
    const removeAll = store.removeAll
    ;(store as { removeAll?: unknown }).removeAll = undefined
    await expect(m.startOver()).rejects.toThrow(/can’t be emptied/)
    store.removeAll = removeAll
    expect((await entries()).map((e) => e.text)).toEqual(['kept'])
    expect(store.files.has('2026/2026-11-08.md')).toBe(true)
  })

  describe('what was erased for good before stays erased (N6)', () => {
    const FILE = '2026/2026-11-08.md'
    const LIST = '.meta/purged.json'
    const live = async () => (await entries()).filter((e) => !e.deleted).map((e) => e.text).sort()
    const listed = (store: MemStore) => JSON.parse(store.files.get(LIST)?.content ?? '[]') as string[]

    /** Synced, then "private" (e1) was erased for good. `old`: the day file from before that. */
    async function erasedOne() {
      await connectedDevice('none', ['ordinary', 'private'])
      await m.initStorage()
      await m.syncNow({ force: true })
      const store = h.stores['cloud:A1']
      const old = store.files.get(FILE)!.content
      await dbm.deleteEntry('e1')
      expect(await m.purgeDeleted(['e1'])).toMatchObject({ erased: 1 })
      await m.syncNow({ force: true })
      return { store, old }
    }

    it.each([true, false])('an old day file is put back (start over before that: %s)', async (startOver) => {
      const { store, old } = await erasedOne()
      if (startOver) {
        await m.startOver()
        await m.syncNow({ force: true })
        expect(await live()).toEqual([])
        expect(JSON.stringify([...store.files.values()])).not.toMatch(/private|ordinary/)
      }
      store.files.set(FILE, { content: old, rev: 'restored' })
      await m.syncNow({ force: true })
      expect(await live()).toEqual(['ordinary'])
      expect(store.files.get(FILE)!.content).not.toContain('private')
    })

    it('an id only the storage knew, and one only this device knew, are both on the list afterwards', async () => {
      const { store } = await erasedOne()
      store.files.set(LIST, { content: '["elsewhere"]', rev: 'x' })
      const removeAll = store.removeAll
      let after: string[] | null = null
      const write = store.write
      store.removeAll = async () => { await removeAll(); expect(store.files.has(LIST)).toBe(false) }
      store.write = async (p, c) => { if (p === MARKER) after = listed(store); return write(p, c) }
      await m.startOver()
      expect(after).toEqual(['e1', 'elsewhere']) // there before the marker is
    })

    it('a device that follows passes on what it erased itself and could not send yet', async () => {
      const { store, old } = await erasedOne()
      store.files.clear() // the other device started over with a build that did not keep the list
      store.files.set(MARKER, { content: JSON.stringify({ id: 'm1', at: 1234 }), rev: 'r' })
      await m.syncNow({ force: true })
      expect(m.storageState().startedOverAt).toBe(1234)
      expect(listed(store)).toEqual(['e1'])
      store.files.set(FILE, { content: old, rev: 'restored' })
      await m.syncNow({ force: true })
      expect(await live()).toEqual(['ordinary'])
    })

    it('a device that was stopped meanwhile and keeps everything does not bring it back', async () => {
      const store = (h.stores['cloud:A1'] = (await import('./memory')).memoryStore({
        [LIST]: '["e1"]', '2026/2026-11-08.md': 'x',
      }))
      await (await import('./startOver')).eraseStorage(store, 'm1', 1234)
      await connectedDevice(undefined, ['ordinary', 'private']) // counts as newly connected, as after "Keep everything"
      await m.initStorage()
      await m.syncNow({ force: true })
      expect(await live()).toEqual(['ordinary'])
      expect(store.files.get(FILE)!.content).not.toContain('private')
    })
  })
})

describe('manager: files brought back from Dropbox after a start-over (O4)', () => {
  const MARKER = '/.meta/reset.json'
  const PHOTO = { hash: 'a18b869b2e81c0c5', ext: 'jpg', w: 4, h: 4 } // the real hash of 'full'
  const NEXT_DAY = DAY + 24 * 3_600_000
  type Files = Map<string, Uint8Array>
  const live = async () => (await dbm.db.entries.toArray()).filter((e) => !e.deleted).map((e) => e.text).sort()

  /** The real Dropbox module on the fake Dropbox: a file with the same contents as before has the same rev as before. */
  async function dropbox() {
    const { fakeDropbox } = await import('./backends/fake-dropbox')
    const { dropboxStore } = await import('./backends/dropbox-store')
    const fake = fakeDropbox()
    h.stores['cloud:A1'] = dropboxStore({ fetch: fake.fetch, token: async () => fake.token }) as unknown as MemStore
    return fake
  }
  const contents = (fake: Awaited<ReturnType<typeof dropbox>>): Files => new Map([...fake.files.values()].map((f) => [f.display, f.bytes]))

  /** A device that synced: an entry with a photo, one on the next day, and a deleted one. Returns what Dropbox had then. */
  async function syncedDevice(startedOverBefore = false) {
    await load()
    const fake = await dropbox()
    if (startedOverBefore) await fake.put(MARKER, JSON.stringify({ id: 'm0', at: 1 }))
    await dbm.setMeta('storage', { backendId: 'cloud', config: { account: 'A1' }, connectedAt: 1 })
    await dbm.db.blobs.put({ hash: PHOTO.hash, blob: new Blob(['full']), mime: 'image/jpeg', size: 4, onRemote: 0, addedAt: 1 })
    await dbm.db.thumbs.put({ hash: PHOTO.hash, blob: new Blob(['t']), w: 4, h: 4 })
    await dbm.db.entries.bulkPut([
      makeEntry('old with photo', DAY, 'e1', [PHOTO]), makeEntry('old next day', NEXT_DAY, 'e2'),
      { ...makeEntry('deleted long ago', DAY + 1, 'e3'), deleted: 1 as const },
    ])
    await load()
    await m.initStorage()
    expect(m.storageState()).toMatchObject({ status: 'ok', imageError: null })
    return { fake, before: contents(fake) }
  }

  async function expectAllBack(texts: string[], thumb = true) {
    expect(m.storageState()).toMatchObject({ status: 'ok', imageError: null })
    expect(await live()).toEqual(texts)
    expect(!!(await dbm.db.thumbs.get(PHOTO.hash))).toBe(thumb)
    expect(m.missingImages.has(PHOTO.hash)).toBe(!thumb)
    expect((await m.loadOriginal(PHOTO, '2026-11-08')).kind).toBe('ok') // the full photo opens either way
    await new Promise((r) => setTimeout(r, 10)) // it makes room in the background
  }

  /** Start over, write an entry on a day that also has an old file, then put old files back in Dropbox and sync. */
  async function startOverAndBringBack(wanted: (path: string) => boolean) {
    const { fake, before } = await syncedDevice()
    await m.startOver()
    await m.syncNow()
    expect(await live()).toEqual([])
    expect([...contents(fake).keys()]).toEqual([MARKER])
    await dbm.addEntry('written since', [], DAY + 60_000)
    await m.syncNow({ force: true })
    expect(fake.text('/2026/2026-11-08.md')).toContain('written since')
    await until(() => m.storageState().pending === 0, 'nothing waiting')

    for (const [path, bytes] of before) if (wanted(path)) await fake.put(path, bytes) // that day: an older version of the file
    await m.syncNow() // not forced: the cheap check must notice it
    return fake
  }

  it.each([
    ['everything', () => true, true],
    ['only the year folder (the hidden .thumbs forgotten)', (path: string) => path.startsWith('/2026/'), false],
  ])('are read in again on the device that started over: %s', async (_what, wanted, thumb) => {
    const fake = await startOverAndBringBack(wanted)
    await expectAllBack(['old next day', 'old with photo', 'written since'], thumb)
    for (const text of ['old with photo', 'written since']) expect(fake.text('/2026/2026-11-08.md')).toContain(text)
    await m.syncNow({ force: true }) // and it stays that way
    expect(await live()).toEqual(['old next day', 'old with photo', 'written since'])
  })

  it.each([
    ['the device that started over both times', false],
    ['a device that joined after the second one, and learned of the first from its marker', true],
  ])('the marker of an earlier start-over, brought back too, clears nothing: %s', async (_who, joinedLater) => {
    const { fake, before } = await syncedDevice(true)
    await m.startOver()
    if (joinedLater) {
      await dbm.db.meta.bulkDelete(['reset:cloud', 'sync:cloud'])
      await m.syncNow({ force: true })
    }
    await dbm.addEntry('written since', [], DAY + 60_000)
    await m.syncNow({ force: true })
    for (const [path, bytes] of before) await fake.put(path, bytes) // the whole folder as it was before the second start-over
    await m.syncNow({ force: true })
    expect(m.storageState().startedOverAt).toBeNull()
    await expectAllBack(['old next day', 'old with photo', 'written since'])
    expect(fake.text('/2026/2026-11-08.md')).toContain('written since')

    await fake.put(MARKER, JSON.stringify({ id: 'm9', at: 9 })) // a third start-over is still followed
    await m.syncNow({ force: true })
    expect(m.storageState().startedOverAt).toBe(9)
  })

  it('are read in again on another device, also when it had not heard of the start-over yet', async () => {
    const { fake, before } = await syncedDevice()
    await fake.put(MARKER, JSON.stringify({ id: 'm1', at: 1234 })) // elsewhere: started over, and the files brought back since
    for (const [path, bytes] of before) await fake.put(path, bytes)
    await m.syncNow()
    expect(m.storageState().startedOverAt).toBe(1234) // it did clear itself first
    await expectAllBack(['old next day', 'old with photo'])
  })
})

describe('manager: started over while this device was signed out, stopped or offline', () => {
  const MARKER = '.meta/reset.json'
  const PHOTO = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 4 }
  const NEW_FILE = '2026/2026-11-09.md'
  let dialog: typeof import('../lib/dialog')
  const texts = async () => (await dbm.db.entries.toArray()).filter((e) => !e.deleted).map((e) => e.text).sort()
  const cloud = (account = 'A1') => h.stores[`cloud:${account}`]
  /** Everything written in the day files. */
  const inFiles = (store = cloud()) => [...store.files].filter(([p]) => p.endsWith('.md')).map(([, f]) => f.content).join('\n')

  /** This device has really synced two old entries with `account`. */
  async function synced(account = 'A1') {
    await load()
    await dbm.setMeta('storage', { backendId: 'cloud', config: { account }, connectedAt: 1 })
    await dbm.db.entries.bulkPut([makeEntry('old one', DAY, 'e1'), makeEntry('old two', DAY + 1, 'e2')])
    await load()
    await m.initStorage()
    expect(inFiles(cloud(account))).toContain('old one')
    expect((await dbm.db.entries.get('e1'))!.dirty).toBe(0)
    await new Promise((r) => setTimeout(r, 5)) // what is written next is later than that sync
  }

  /** Another device starts over and then writes one entry. */
  function startedOverElsewhere(store = cloud()) {
    store.files.clear()
    store.blobs.clear()
    store.files.set(MARKER, { content: JSON.stringify({ id: 'm1', at: 1234 }), rev: 'r' })
    store.files.set(NEW_FILE, { content: '# Monday, 9 November 2026\n\n## 10:00 <!-- id:new1 created:1794218400000 updated:1794218400000 -->\nfresh start\n', rev: 'r2' })
  }

  /** Written on this device and not sent: a new entry with a photo, and a change to an old one. */
  async function writeUnsent() {
    await dbm.db.blobs.put({ hash: PHOTO.hash, blob: new Blob(['x']), mime: 'image/jpeg', size: 1, onRemote: 0, addedAt: 1 })
    await dbm.addEntry('never sent', [PHOTO])
    await dbm.updateEntryText('e2', 'old two, changed')
  }

  async function signIn(account = 'A1') {
    await startedSignIn()
    await load(`${APP}?code=${account}&state=s`)
    dialog = await import('../lib/dialog')
    await m.initStorage()
  }

  function question() {
    const q = dialog.currentDialog()
    expect(q?.message).toMatch(/started over/)
    return q!
  }

  it('signing in again clears what was synced, and keeps and sends what was not', async () => {
    await synced()
    await writeUnsent()
    startedOverElsewhere()
    await signIn()
    expect(dialog.currentDialog()).toBeNull()
    expect(await texts()).toEqual(['fresh start', 'never sent', 'old two, changed'])
    expect(inFiles()).toContain('never sent')
    expect(inFiles()).toContain('old two, changed')
    expect(inFiles()).not.toContain('old one')
    expect([...cloud().blobs.keys()].some((p) => p.includes(PHOTO.hash))).toBe(true)
    expect(m.storageState()).toMatchObject({ status: 'ok', startedOverAt: 1234 })
    expect(await dbm.getMeta('reset:cloud', null)).toBe('m1')
  })

  it('stays started over when this device syncs just between the emptying and the marker', async () => {
    const { eraseStorage } = await import('./startOver')
    await synced()
    const store = cloud()
    const removeAll = async () => {
      await store.removeAll!()
      await m.syncNow({ force: true })
    }
    await eraseStorage({ ...store, removeAll }, 'm1')
    await m.syncNow({ force: true })
    expect(m.storageState()).toMatchObject({ status: 'ok' })
    expect(await dbm.getMeta('reset:cloud', null)).toBe('m1') // it did follow
    expect(await texts()).toEqual([])
    expect(inFiles()).not.toContain('old one')
  })

  /** What a device that broke off halfway leaves: the note, and (part of) the storage emptied. */
  const NOTE = 'starting-over.json'
  const MINUTE = 60_000
  function brokeOff(id = 'm1') {
    cloud().files.clear()
    cloud().files.set(NOTE, { content: JSON.stringify({ id }), rev: 'n' })
  }

  it('says so when this device\'s own Start over broke off: the journal is still here and goes to the storage again', async () => {
    await synced()
    brokeOff('mine') // the app was closed while it emptied the storage
    await dbm.setMeta('startingOver:cloud', { id: 'mine', since: Date.now(), own: true })
    await load() // opened again
    await m.initStorage()
    expect(m.storageState()).toMatchObject({ status: 'ok', startOverBrokeOff: true, startedOverAt: null })
    expect(cloud().files.has(NOTE)).toBe(false)
    expect(await texts()).toEqual(['old one', 'old two'])
    expect(inFiles()).toContain('old one')
    await m.syncNow({ force: true })
    expect(m.storageState().startOverBrokeOff).toBe(true) // stays until it is read
    m.dismissStartOverBrokeOff()
    expect(m.storageState().startOverBrokeOff).toBe(false)
  })

  it('does not say that for a Start over that another device broke off, or for one of its own that got through', async () => {
    await synced()
    brokeOff('theirs')
    const start = Date.now()
    const now = vi.spyOn(Date, 'now').mockReturnValue(start)
    await m.syncNow({ force: true })
    now.mockReturnValue(start + 10 * MINUTE)
    await m.syncNow({ force: true })
    expect(m.storageState()).toMatchObject({ status: 'ok', startOverBrokeOff: false })
    now.mockRestore()

    // Its own: the storage was emptied and has the marker, but the app was closed before the note was taken away.
    cloud().files.clear()
    cloud().files.set(NOTE, { content: JSON.stringify({ id: 'mine' }), rev: 'n' })
    cloud().files.set('.meta/reset.json', { content: JSON.stringify({ id: 'mine', at: 1234 }), rev: 'm' })
    await dbm.setMeta('startingOver:cloud', { id: 'mine', since: Date.now(), own: true })
    await load()
    await m.initStorage()
    expect(m.storageState()).toMatchObject({ status: 'ok', startOverBrokeOff: false })
    expect(cloud().files.has(NOTE)).toBe(false)
  })

  it('waits while another device is starting over: sends nothing, keeps what is written, and follows when it is done', async () => {
    await synced()
    await writeUnsent()
    cloud().files.set(NOTE, { content: JSON.stringify({ id: 'm1' }), rev: 'n' }) // it has not emptied anything yet
    await m.syncNow({ force: true })
    expect(m.storageState()).toMatchObject({ status: 'waiting', problem: null })
    expect(inFiles()).not.toContain('never sent') // or it would be erased there while this device thinks it is safe
    expect(cloud().blobs.size).toBe(0)
    startedOverElsewhere() // the note is gone
    await m.syncNow({ force: true })
    expect(m.storageState()).toMatchObject({ status: 'ok', startedOverAt: 1234 })
    expect(await texts()).toEqual(['fresh start', 'never sent', 'old two, changed'])
    expect(inFiles()).toContain('never sent')
    expect(inFiles()).not.toContain('old one')
  })

  it('a note that stays is believed for 10 minutes from when it was first seen, also when the app was closed meanwhile', async () => {
    await synced()
    brokeOff()
    const start = Date.now()
    const now = vi.spyOn(Date, 'now').mockReturnValue(start)
    await m.syncNow({ force: true })
    expect(m.storageState().status).toBe('waiting')
    now.mockReturnValue(start + 9 * MINUTE)
    await load() // closed and opened again
    await m.initStorage()
    expect(m.storageState().status).toBe('waiting')
    expect(inFiles()).toBe('')
    now.mockReturnValue(start + 10 * MINUTE)
    await load()
    await m.initStorage()
    expect(m.storageState()).toMatchObject({ status: 'ok', startedOverAt: null })
    expect(await texts()).toEqual(['old one', 'old two'])
    expect(inFiles()).toContain('old one')

    brokeOff('m2') // tried again: that is another note, believed again
    await m.syncNow({ force: true })
    expect(m.storageState().status).toBe('waiting')
  })

  it.each([
    ['the note', () => cloud().files.set(NOTE, { content: '{"id":"m1"}', rev: 'n' }), 'waiting'],
    ['the marker', () => startedOverElsewhere(), 'ok'],
  ] as const)('looks again before it sends lost files back, when a start-over began after this sync did: %s', async (_what, elsewhere, status) => {
    await synced()
    const list = cloud().list
    cloud().list = async () => {
      cloud().list = list
      cloud().files.clear()
      cloud().blobs.clear()
      elsewhere()
      return list()
    }
    await m.syncNow({ force: true })
    expect(m.storageState().status).toBe(status)
    expect(inFiles()).not.toContain('old one')
    expect(await texts()).toEqual(status === 'ok' ? ['fresh start'] : ['old one', 'old two'])
  })

  it('sends no photos either when it finds out halfway that another device is starting over', async () => {
    await synced()
    await writeUnsent()
    const list = cloud().list
    cloud().list = async () => {
      cloud().list = list
      brokeOff()
      return list()
    }
    await m.syncNow({ force: true })
    expect(m.storageState().status).toBe('waiting')
    expect(cloud().blobs.size).toBe(0)
    expect(inFiles()).toBe('')
  })

  it('a note that stayed behind after a start-over that did finish stops nobody', async () => {
    await synced()
    startedOverElsewhere()
    cloud().files.set(NOTE, { content: '{"id":"m1"}', rev: 'n' })
    await m.syncNow({ force: true })
    expect(m.storageState()).toMatchObject({ status: 'ok', startedOverAt: 1234 })
    expect(await texts()).toEqual(['fresh start'])
  })

  it('when emptying fails, the note is taken away, no marker is left and this device sends its copy again', async () => {
    await synced()
    const removeAll = cloud().removeAll
    cloud().removeAll = async () => { await removeAll(); throw new Error('offline') }
    await expect(m.startOver()).rejects.toThrow('offline')
    expect([...cloud().files.keys()]).toEqual([])
    await m.syncNow({ force: true })
    expect(await texts()).toEqual(['old one', 'old two'])
    expect(inFiles()).toContain('old one')
  })

  it('the device that broke off knows its own note after a restart: it removes it and does not wait', async () => {
    await synced()
    const { removeAll, remove } = cloud()
    cloud().removeAll = async () => { await removeAll(); throw new Error('offline') }
    cloud().remove = async () => { throw new Error('offline') }
    await expect(m.startOver()).rejects.toThrow('offline')
    expect(cloud().files.has(NOTE)).toBe(true)
    cloud().removeAll = removeAll
    cloud().remove = remove
    await load()
    await m.initStorage()
    expect(m.storageState().status).toBe('ok')
    expect(cloud().files.has(NOTE)).toBe(false)
    expect(inFiles()).toContain('old one')
  })

  it('another window of the device that is starting over waits too: that note is not left over', async () => {
    await synced()
    const first = m
    vi.resetModules()
    const second = await import('./manager')
    const secondDb = await import('../lib/db')
    await second.initStorage()
    const { removeAll } = cloud()
    let during = ''
    let other = Promise.resolve()
    cloud().removeAll = async () => {
      await removeAll()
      other = second.syncNow({ force: true })
      await new Promise((r) => setTimeout(r, 50))
      during = `${second.storageState().status} ${inFiles()}`
    }
    await first.startOver()
    await other
    expect(during).toBe('syncing ') // it waits for its turn
    expect(second.storageState().status).toBe('ok')
    secondDb.db.close()
    expect(await texts()).toEqual([])
    expect(inFiles()).not.toContain('old one')
  })

  it('also when the first sync after signing in fails, and on a device that did not keep the time of its last sync', async () => {
    await synced()
    await dbm.db.meta.delete('lastSync:cloud') // builds up to 26
    await writeUnsent()
    startedOverElsewhere()
    const read = cloud().read
    cloud().read = async () => { throw new Error('offline') }
    await signIn()
    expect(m.storageState().status).toBe('error')
    expect(await texts()).toEqual(['never sent', 'old one', 'old two, changed'])
    cloud().read = read
    await load()
    await m.initStorage()
    expect(await texts()).toEqual(['fresh start', 'never sent', 'old two, changed'])
    expect(inFiles()).not.toContain('old one')
  })

  it('an old entry from a device whose clock runs ahead still counts as synced', async () => {
    await synced()
    await dbm.db.entries.update('e1', { updatedAt: Date.now() + 3 * 3_600_000 })
    startedOverElsewhere()
    await signIn()
    expect(await texts()).toEqual(['fresh start'])
  })

  it('signing in again when nothing was started over keeps everything', async () => {
    await synced()
    await signIn()
    expect(await texts()).toEqual(['old one', 'old two'])
    expect(m.storageState()).toMatchObject({ status: 'ok', startedOverAt: null })
  })

  it('a device that stayed signed in keeps what it had not sent, but not its unsent deletions', async () => {
    await synced()
    await writeUnsent()
    await dbm.deleteEntry('e1')
    startedOverElsewhere()
    await load()
    await m.initStorage()
    expect(await texts()).toEqual(['fresh start', 'never sent', 'old two, changed'])
    expect(await dbm.db.entries.get('e1')).toBeUndefined()
    expect(inFiles()).toContain('never sent')
    expect([...cloud().blobs.keys()].some((p) => p.includes(PHOTO.hash))).toBe(true)
  })

  it('a device whose first sync there never finished has sent nothing, so it keeps everything', async () => {
    await load()
    await dbm.setMeta('storage', { backendId: 'cloud', config: { account: 'A1' }, connectedAt: 1 })
    await dbm.setMeta('reset:cloud', 'none') // noted before the sync failed
    await dbm.db.entries.put({ ...makeEntry('from a folder', DAY, 'e1'), dirty: 0 })
    h.stores['cloud:A1'] = (await import('./memory')).memoryStore()
    startedOverElsewhere()
    await load()
    await m.initStorage()
    expect(await texts()).toEqual(['fresh start', 'from a folder'])
    expect(inFiles()).toContain('from a folder')
  })

  it('Stop during a sync that then finds the marker: nothing is erased or sent any more', async () => {
    await synced()
    startedOverElsewhere()
    const read = cloud().read
    let release = () => {}
    const gate = new Promise<void>((r) => { release = r })
    let reading = false
    cloud().read = async (p) => { reading = true; await gate; return read(p) }
    const syncing = m.syncNow({ force: true })
    await until(() => reading, 'the sync is reading the marker')
    await m.disconnect()
    release()
    await syncing
    expect(await texts()).toEqual(['old one', 'old two'])
    expect(inFiles()).not.toContain('old one')
    expect(await dbm.getMeta('reset:cloud', null)).toBe('none') // so connecting again asks
    expect(m.storageState()).toMatchObject({ status: 'off', startedOverAt: null })
  })

  describe('connecting again after Stop asks first', () => {
    /** Stop, write, started over elsewhere, sign in: the question is on screen. */
    async function asked() {
      await synced()
      await m.disconnect()
      await writeUnsent()
      startedOverElsewhere()
      await signIn()
      await m.syncNow({ force: true })
      expect([...cloud().files.keys()]).toEqual([MARKER, NEW_FILE]) // nothing was sent
      expect(await texts()).toEqual(['never sent', 'old one', 'old two, changed']) // nor erased
      expect(await saved()).toBeNull()
    }

    it('Cancel changes nothing, and it asks again next time', async () => {
      await asked()
      dialog.settleDialog(question(), null)
      await new Promise((r) => setTimeout(r, 20))
      expect([...cloud().files.keys()]).toEqual([MARKER, NEW_FILE])
      expect(await texts()).toEqual(['never sent', 'old one', 'old two, changed'])
      expect(m.storageState()).toMatchObject({ backendId: null, status: 'off' })
      await signIn()
      question()
    })

    it('"Clear" keeps and sends what was not saved there', async () => {
      await asked()
      dialog.settleDialog(question(), 'main')
      await until(() => m.storageState().status === 'ok', 'synced')
      expect(await texts()).toEqual(['fresh start', 'never sent', 'old two, changed'])
      expect(inFiles()).not.toContain('old one')
      expect(inFiles()).toContain('never sent')
    })

    it('"Keep" sends everything, and is not asked about again', async () => {
      await asked()
      dialog.settleDialog(question(), 'other')
      await until(() => m.storageState().status === 'ok', 'synced')
      expect(await texts()).toEqual(['fresh start', 'never sent', 'old one', 'old two, changed'])
      expect(inFiles()).toContain('old one')
      await m.disconnect()
      await signIn()
      expect(dialog.currentDialog()).toBeNull()
      expect(await texts()).toHaveLength(4)
    })

    it('counts what was only saved to a folder meanwhile as not saved there', async () => {
      await synced()
      await m.connect('local')
      await writeUnsent()
      await m.syncNow({ force: true })
      expect((await dbm.db.entries.toArray()).every((e) => !e.dirty)).toBe(true)
      startedOverElsewhere()
      await signIn()
      dialog.settleDialog(question(), 'main')
      await until(() => m.storageState().backendId === 'cloud' && m.storageState().status === 'ok', 'synced')
      expect(await texts()).toEqual(['fresh start', 'never sent', 'old two, changed'])
      expect(inFiles()).toContain('never sent')
      expect(inFiles(h.stores['local:L'])).toContain('old one') // the folder's files stay
    })

    it('has nothing to ask when nothing here would be erased', async () => {
      await synced()
      await m.disconnect()
      await m.startOver() // this device only
      await dbm.addEntry('never sent')
      startedOverElsewhere()
      await signIn()
      expect(dialog.currentDialog()).toBeNull()
      expect(await texts()).toEqual(['fresh start', 'never sent'])
    })

    it('changes nothing when the storage cannot say whether it was started over', async () => {
      await synced()
      await m.disconnect()
      startedOverElsewhere()
      cloud().read = async () => { throw new Error('offline') }
      await signIn()
      expect(await saved()).toBeNull()
      expect(m.storageState()).toMatchObject({ backendId: null, signInError: 'offline' })
      expect(await texts()).toEqual(['old one', 'old two'])
    })
  })

  describe('a folder chosen again asks first too (N8)', () => {
    const folder = () => h.stores['local:L']

    /** This device synced two old entries with a folder, `meanwhile` happens, it writes something, and it was started over elsewhere. */
    async function folderStartedOver(meanwhile: () => Promise<unknown>) {
      await load()
      dialog = await import('../lib/dialog')
      await m.initStorage()
      await dbm.db.entries.bulkPut([makeEntry('old one', DAY, 'e1'), makeEntry('old two', DAY + 1, 'e2')])
      await m.connect('local')
      expect(inFiles(folder())).toContain('old one')
      await new Promise((r) => setTimeout(r, 5))
      await meanwhile()
      await writeUnsent()
      startedOverElsewhere(folder())
    }

    it.each<[string, () => Promise<unknown>]>([
      ['after Stop', () => m.disconnect()],
      ['with another storage in between', async () => { await signIn('B2'); await m.syncNow({ force: true }) }],
      ['while it is still in use', async () => {}],
    ])('%s: "Clear" keeps and sends what was not saved there', async (_what, meanwhile) => {
      await folderStartedOver(meanwhile)
      await m.connect('local')
      expect(question().message).toMatch(/not the folder/)
      expect([...folder().files.keys()]).toEqual([MARKER, NEW_FILE]) // nothing was sent
      expect(await texts()).toEqual(['never sent', 'old one', 'old two, changed']) // nor erased
      dialog.settleDialog(question(), 'main')
      await until(() => inFiles(folder()).includes('never sent'), 'synced')
      await m.syncNow({ force: true })
      expect(await texts()).toEqual(['fresh start', 'never sent', 'old two, changed'])
      expect(inFiles(folder())).not.toContain('old one')
    })

    it('"Keep" sends everything, and is not asked about again; Cancel stays stopped', async () => {
      await folderStartedOver(() => m.disconnect())
      await m.connect('local')
      dialog.settleDialog(question(), null)
      await new Promise((r) => setTimeout(r, 20))
      expect(await saved()).toBeNull()
      expect([...folder().files.keys()]).toEqual([MARKER, NEW_FILE])
      await m.connect('local')
      dialog.settleDialog(question(), 'other')
      await until(() => inFiles(folder()).includes('old one'), 'synced')
      await m.syncNow({ force: true })
      expect(await texts()).toEqual(['fresh start', 'never sent', 'old one', 'old two, changed'])
      await m.disconnect()
      await m.connect('local')
      expect(dialog.currentDialog()).toBeNull()
    })

    it('changes nothing when the folder cannot say whether it was started over', async () => {
      await folderStartedOver(() => m.disconnect())
      folder().read = async () => { throw new Error('unreadable') }
      await m.connect('local')
      expect(await saved()).toBeNull()
      expect(m.storageState()).toMatchObject({ status: 'error', message: 'unreadable' })
    })
  })

  describe('back from another account asks about a start-over there too (N8)', () => {
    /** The question about the account comes first. */
    async function backToA1() {
      await signIn('A1')
      expect(dialog.currentDialog()?.message).toMatch(/different Cloud account/)
      dialog.settleDialog(dialog.currentDialog()!, true)
    }
    const goToB2 = async () => {
      await signIn('B2')
      dialog.settleDialog(dialog.currentDialog()!, true)
      await until(() => inFiles(cloud('B2')).includes('old two'), 'synced with B2')
      await m.syncNow({ force: true })
    }
    async function asked() {
      await synced()
      await goToB2()
      await writeUnsent()
      await m.syncNow({ force: true }) // B2 has it all, A1 does not
      expect((await dbm.db.entries.toArray()).every((e) => !e.dirty)).toBe(true)
      startedOverElsewhere()
      await backToA1()
      await until(() => dialog.currentDialog() !== null, 'the second question')
      question()
      expect([...cloud().files.keys()]).toEqual([MARKER, NEW_FILE])
    }

    it('"Clear" keeps and sends what that account never got, also when the other one did', async () => {
      await asked()
      dialog.settleDialog(question(), 'main')
      await until(() => inFiles().includes('never sent'), 'synced')
      await m.syncNow({ force: true })
      expect(await texts()).toEqual(['fresh start', 'never sent', 'old two, changed'])
      expect(inFiles()).not.toContain('old one')
      expect(inFiles(cloud('B2'))).toContain('old one') // the other account's files stay
    })

    it('Cancel goes on with the other account; "Keep" sends everything', async () => {
      await asked()
      dialog.settleDialog(question(), null)
      await m.syncNow({ force: true })
      expect(await saved()).toMatchObject({ config: { account: 'B2' } })
      expect([...cloud().files.keys()]).toEqual([MARKER, NEW_FILE])
      await backToA1()
      await until(() => dialog.currentDialog() !== null, 'the second question')
      dialog.settleDialog(question(), 'other')
      await until(() => inFiles().includes('old one'), 'synced')
      await m.syncNow({ force: true })
      expect(await texts()).toEqual(['fresh start', 'never sent', 'old one', 'old two, changed'])
    })

    it('does not ask about a start-over this device already followed there', async () => {
      await synced()
      startedOverElsewhere()
      await m.syncNow({ force: true })
      expect(await texts()).toEqual(['fresh start'])
      await dbm.addEntry('old two') // what goToB2 waits for
      await m.syncNow({ force: true })
      await goToB2()
      await backToA1()
      await until(async () => (await saved())?.config !== undefined && m.storageState().label === 'Cloud A1' && m.storageState().status === 'ok', 'back')
      expect(dialog.currentDialog()).toBeNull()
      expect(await texts()).toEqual(['fresh start', 'old two'])
    })
  })

  it.each<[string, string[]]>([
    ['an account that cannot be told', ['unknown']],
    ['the known account after one that cannot be told', ['unknown', 'A1']],
  ])('%s counts as newly connected: everything is kept', async (_what, accounts) => {
    await synced()
    const { memoryStore } = await import('./memory')
    h.stores['cloud:unknown'] = memoryStore()
    for (const a of accounts.slice(0, -1)) await signIn(a)
    const last = accounts.at(-1)!
    startedOverElsewhere(cloud(last))
    await signIn(last)
    expect(dialog.currentDialog()).toBeNull()
    expect(await texts()).toEqual(['fresh start', 'old one', 'old two'])
  })
})

describe('manager: delete permanently', () => {
  const PHOTO = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 4 }
  const row = (id: string) => dbm.db.entries.get(id)

  async function connectedWith(entries: ReturnType<typeof makeEntry>[]) {
    await load()
    await dbm.setMeta('storage', { backendId: 'cloud', config: { account: 'A1' }, connectedAt: 1 })
    for (const e of entries) await dbm.db.entries.put(e)
    await load()
    await m.initStorage()
    return h.stores['cloud:A1']
  }

  it('syncs the deletion first, then erases the entry, lists it in purged.json and keeps the tombstone', async () => {
    const store = await connectedWith([makeEntry('secret', DAY, 'e1'), makeEntry('keep', DAY + 1, 'e2')])
    await dbm.deleteEntry('e1') // dirty: not in storage yet
    expect(await m.purgeDeleted(['e1', 'e2'])).toEqual({ erased: 1, photosLeft: 0 }) // e2 is live: untouched
    await m.syncNow()
    expect(await row('e1')).toMatchObject({ text: '', deleted: 1, purged: 1, dirty: 0 })
    expect((await row('e2'))!.text).toBe('keep')
    expect(JSON.parse(store.files.get('.meta/purged.json')!.content)).toEqual(['e1'])
    expect(Object.keys(JSON.parse(store.files.get('.meta/tombstones.json')!.content))).toEqual(['e1'])
    expect(JSON.stringify([...store.files.values()])).not.toContain('secret')
  })

  it('removes the photo files only these entries used, but keeps one another entry still uses', async () => {
    const store = await connectedWith([
      { ...makeEntry('mine', DAY, 'e1', [PHOTO]) },
      { ...makeEntry('shared', DAY + 1, 'e2', [PHOTO, { ...PHOTO, hash: 'bbbbbbbbbbbbbbbb' }]) },
    ])
    store.blobs.set('2026/images/aaaaaaaaaaaaaaaa.jpg', new Blob(['a']))
    store.blobs.set('2026/images/bbbbbbbbbbbbbbbb.jpg', new Blob(['b']))
    await dbm.deleteEntry('e1')
    await dbm.deleteEntry('e2') // deleted, but stays restorable
    await m.purgeDeleted(['e1'])
    expect([...store.blobs.keys()]).toEqual(['2026/images/aaaaaaaaaaaaaaaa.jpg', '2026/images/bbbbbbbbbbbbbbbb.jpg']) // e2 still uses both
    expect((await row('e2'))!.images).toHaveLength(2)

    await m.purgeDeleted(['e2'])
    expect(store.blobs.size).toBe(0)
  })

  it('forgets an unfinished edit of the entry, so neither its text nor its photo stays behind', async () => {
    const store = await connectedWith([makeEntry('secret', DAY, 'e1', [PHOTO]), makeEntry('other', DAY + 1, 'e2')])
    store.blobs.set('2026/images/aaaaaaaaaaaaaaaa.jpg', new Blob(['a']))
    await dbm.db.blobs.put({ hash: PHOTO.hash, blob: new Blob(['a']), mime: 'image/jpeg', size: 1, onRemote: 1, addedAt: 1 })
    const edits = await import('../lib/openEdits') // the copy that this app start uses
    for (const id of ['e1', 'e2']) edits.keepEdit({ base: (await row(id))!, text: 'secret, changed', photos: id === 'e1' ? [PHOTO] : [], time: null })
    await dbm.deleteEntry('e1')
    await m.purgeDeleted(['e1'])
    expect([edits.hasEdit('e1'), edits.hasEdit('e2')]).toEqual([false, true])
    expect(await dbm.db.blobs.count()).toBe(0)
    expect(store.blobs.size).toBe(0)
  })

  it('erases old versions of the entry with their photos; a live entry’s old version keeps its photo', async () => {
    const B = { ...PHOTO, hash: 'bbbbbbbbbbbbbbbb' }
    const store = await connectedWith([makeEntry('secret', DAY, 'e1', [PHOTO, B]), makeEntry('mine', DAY + 1, 'e2', [B])])
    for (const { hash } of [PHOTO, B]) {
      store.blobs.set(`2026/images/${hash}.jpg`, new Blob(['a']))
      await dbm.db.blobs.put({ hash, blob: new Blob(['a']), mime: 'image/jpeg', size: 1, onRemote: 1, addedAt: 1 })
    }
    const path = '2026/2026-11-08.md' // another device wrote both entries anew, without photos
    const theirs = ['e1', 'e2'].map((id, i) => `## 09:00 <!-- id:${id} created:${DAY + i} updated:${Date.now() + 1000} -->\ntheirs\n`).join('\n')
    store.files.set(path, { content: `# Sunday, 8 November 2026\n\n${theirs}`, rev: 'other-device' })
    await m.syncNow({ force: true })
    expect((await row('e1'))!.text).toBe('theirs')
    expect((await dbm.db.versions.toArray()).map((v) => v.text).sort()).toEqual(['mine', 'secret'])

    await dbm.deleteEntry('e1')
    expect(await m.purgeDeleted(['e1'])).toEqual({ erased: 1, photosLeft: 0 })
    expect((await dbm.db.versions.toArray()).map((v) => v.text)).toEqual(['mine'])
    expect(await dbm.db.blobs.toCollection().primaryKeys()).toEqual([B.hash])
    expect([...store.blobs.keys()]).toEqual([`2026/images/${B.hash}.jpg`])
  })

  it('erased on another device: this one drops the photo from its database and from storage', async () => {
    const store = await connectedWith([makeEntry('secret', DAY, 'e1', [PHOTO])])
    store.blobs.set('2026/images/aaaaaaaaaaaaaaaa.jpg', new Blob(['a']))
    await dbm.db.blobs.put({ hash: PHOTO.hash, blob: new Blob(['a']), mime: 'image/jpeg', size: 1, onRemote: 1, addedAt: 1 })
    await dbm.db.thumbs.put({ hash: PHOTO.hash, blob: new Blob(['t']), w: 4, h: 4 })
    store.files.set('.meta/purged.json', { content: '["e1"]', rev: 'other-device' })
    await m.syncNow({ force: true })
    expect(await row('e1')).toMatchObject({ text: '', purged: 1 })
    expect(store.blobs.size).toBe(0)
    expect(await dbm.db.blobs.count()).toBe(0)
    expect(await dbm.db.thumbs.count()).toBe(0)
  })

  it('erased on another device: a photo that only an old version here had goes too, but not one another entry uses (N4)', async () => {
    const B = { ...PHOTO, hash: 'bbbbbbbbbbbbbbbb' }
    const FILE = '2026/2026-11-08.md'
    const store = await connectedWith([makeEntry('private', DAY, 'e1', [PHOTO, B])])
    for (const { hash } of [PHOTO, B]) {
      await dbm.db.blobs.put({ hash, blob: new Blob(['a']), mime: 'image/jpeg', size: 1, onRemote: 0, addedAt: 1 })
      await dbm.db.thumbs.put({ hash, blob: new Blob(['t']), w: 4, h: 4 })
    }
    await m.syncNow({ force: true })
    expect(store.blobs.size).toBe(4)
    // The other device takes both photos out of e1, and writes an entry of its own with one of them.
    const line = (id: string, at: number, text: string) => `## 09:00 <!-- id:${id} created:${at} updated:${Date.now() + 1000} -->\n${text}\n`
    const e2 = line('e2', DAY + 1, `mine\n\n![4x4](images/${B.hash}.jpg)`)
    store.files.set(FILE, { content: `# Sunday, 8 November 2026\n\n${line('e1', DAY, 'harmless')}\n${e2}`, rev: 'other-device' })
    await m.syncNow({ force: true })
    expect((await row('e1'))!.images ?? []).toEqual([])
    expect((await row('e2'))!.images!.map((i) => i.hash)).toEqual([B.hash])
    expect((await dbm.db.versions.toArray()).map((v) => v.text)).toEqual(['private'])
    // Then it erases e1 for good.
    store.files.set(FILE, { content: `# Sunday, 8 November 2026\n\n${e2}`, rev: 'other-device-2' })
    store.files.set('.meta/purged.json', { content: '["e1"]', rev: 'other-device' })
    await m.syncNow({ force: true })
    expect(await row('e1')).toMatchObject({ text: '', purged: 1 })
    expect(await dbm.db.versions.count()).toBe(0)
    expect([...store.blobs.keys()].sort()).toEqual([`.thumbs/${B.hash}.webp`, `2026/images/${B.hash}.jpg`])
    expect(await dbm.db.blobs.toCollection().primaryKeys()).toEqual([B.hash])
    expect(await dbm.db.thumbs.toCollection().primaryKeys()).toEqual([B.hash])
  })

  describe('a photo that was taken out of the entry before (N4)', () => {
    const FILE = '2026/2026-11-08.md'
    const B = { ...PHOTO, hash: 'bbbbbbbbbbbbbbbb' }
    const photosHere = async (...photos: (typeof PHOTO)[]) => {
      for (const { hash } of photos) {
        await dbm.db.blobs.put({ hash, blob: new Blob(['a']), mime: 'image/jpeg', size: 1, onRemote: 0, addedAt: 1 })
        await dbm.db.thumbs.put({ hash, blob: new Blob(['t']), w: 4, h: 4 })
      }
    }
    const remembered = () => dbm.db.meta.where('key').startsWith('had:').primaryKeys()
    /** Only photo B is left, here and in the storage, and nothing is remembered about the erased entry. */
    const onlyBLeft = async (store: Awaited<ReturnType<typeof connectedWith>>) => {
      expect([...store.blobs.keys()].sort()).toEqual([`.thumbs/${B.hash}.webp`, `2026/images/${B.hash}.jpg`])
      expect(await dbm.db.blobs.toCollection().primaryKeys()).toEqual([B.hash])
      expect(await dbm.db.thumbs.toCollection().primaryKeys()).toEqual([B.hash])
      expect(await remembered()).toEqual([])
    }

    it.each([
      ['with Remove', () => dbm.setEntryImages('e1', [])],
      ['in the edit box', async () => { await dbm.saveEdit((await row('e1'))!, { text: 'harmless', images: [] }) }],
    ])('here, %s: goes when the entry is erased here, but not one another entry uses', async (_, takeOut) => {
      const store = await connectedWith([makeEntry('private', DAY, 'e1', [PHOTO, B]), makeEntry('mine', DAY + 1, 'e2', [B])])
      await photosHere(PHOTO, B)
      await m.syncNow({ force: true })
      expect(store.blobs.size).toBe(4)
      await takeOut()
      await m.syncNow({ force: true })
      expect(store.blobs.size).toBe(4) // taking it out alone removes no file
      await dbm.deleteEntry('e1')
      expect(await m.purgeDeleted(['e1'])).toEqual({ erased: 1, photosLeft: 0 })
      await onlyBLeft(store)
    })

    it('here, also after a restart: goes when another device erases the entry', async () => {
      const store = await connectedWith([makeEntry('private', DAY, 'e1', [PHOTO, B]), makeEntry('mine', DAY + 1, 'e2', [B])])
      await photosHere(PHOTO, B)
      await m.syncNow({ force: true })
      await dbm.setEntryImages('e1', [])
      await m.syncNow({ force: true })
      await load()
      await m.initStorage()
      store.files.set('.meta/purged.json', { content: '["e1"]', rev: 'other-device' })
      await m.syncNow({ force: true })
      expect(await row('e1')).toMatchObject({ text: '', purged: 1 })
      await onlyBLeft(store)
    })

    it.each([
      ['whose old version is gone', () => oldVersionsExpire()],
      ['whose old version is from before this was remembered', async () => {
        await dbm.db.meta.where('key').startsWith('had:').delete()
        await oldVersionsExpire()
      }],
    ])('by another device, %s: goes when the entry is erased here', async (_, expire) => {
      const store = await connectedWith([makeEntry('private', DAY, 'e1', [PHOTO]), makeEntry('mine', DAY + 1, 'e2', [B])])
      await photosHere(PHOTO, B)
      await m.syncNow({ force: true })
      const theirs = `## 09:00 <!-- id:e1 created:${DAY} updated:${Date.now() + 1000} -->\nharmless\n`
      store.files.set(FILE, { content: `# Sunday, 8 November 2026\n\n${theirs}`, rev: 'other-device' })
      await m.syncNow({ force: true })
      await expire()
      expect(await dbm.db.versions.count()).toBe(0)
      expect(store.blobs.size).toBe(4)
      await dbm.deleteEntry('e1')
      await m.purgeDeleted(['e1'])
      await onlyBLeft(store)
    })

    it('is looked for in the year the entry was in then', async () => {
      const store = await connectedWith([makeEntry('private', Date.UTC(2019, 5, 1, 9), 'e1', [PHOTO])])
      await photosHere(PHOTO)
      await m.syncNow({ force: true })
      expect(store.blobs.has(`2019/images/${PHOTO.hash}.jpg`)).toBe(true)
      await dbm.setEntryImages('e1', [])
      await dbm.saveEdit((await row('e1'))!, { text: 'private', images: [], time: DAY })
      expect((await row('e1'))!.day).toBe('2026-11-08')
      await m.syncNow({ force: true })
      await dbm.deleteEntry('e1')
      await m.purgeDeleted(['e1'])
      expect([...store.blobs.keys()]).toEqual([])
    })

    it('stays when the erase breaks off, and goes with a later sync', async () => {
      const store = await connectedWith([makeEntry('private', DAY, 'e1', [PHOTO])])
      await photosHere(PHOTO)
      await m.syncNow({ force: true })
      await dbm.setEntryImages('e1', [])
      await dbm.deleteEntry('e1')
      const { removeBlob } = store
      store.removeBlob = async () => { throw new Error('connection lost') }
      expect(await m.purgeDeleted(['e1'])).toEqual({ erased: 1, photosLeft: 1 })
      store.removeBlob = removeBlob
      await m.syncNow()
      expect(store.blobs.size).toBe(0)
    })

    it('without a storage: this device’s copy goes, and Start over forgets what was remembered', async () => {
      await load()
      for (const e of [makeEntry('private', DAY, 'e1', [PHOTO]), makeEntry('mine', DAY + 1, 'e2', [B])]) await dbm.db.entries.put(e)
      await photosHere(PHOTO, B)
      await dbm.setEntryImages('e1', [])
      await dbm.setEntryImages('e2', [])
      await dbm.deleteEntry('e1')
      await m.purgeDeleted(['e1'])
      expect(await dbm.db.blobs.toCollection().primaryKeys()).toEqual([B.hash])
      expect(await remembered()).toEqual(['had:e2'])
      await dbm.eraseLocalJournal()
      expect(await remembered()).toEqual([])
    })
  })

  describe('erased on another device while this one has writing that was never sent (N2)', () => {
    const FILE = '2026/2026-11-08.md'
    const PATH = '2026/images/aaaaaaaaaaaaaaaa.jpg'
    const edits = () => import('../lib/openEdits') // the copy that this app start uses
    /** The other device erased e1: its text and photo are out of the storage. */
    const eraseElsewhere = async (store: Awaited<ReturnType<typeof connectedWith>>) => {
      store.files.delete(FILE)
      store.files.set('.meta/purged.json', { content: '["e1"]', rev: 'other-device' })
      store.blobs.clear()
      await m.syncNow({ force: true })
    }
    const photoHere = () => dbm.db.blobs.put({ hash: PHOTO.hash, blob: new Blob(['a']), mime: 'image/jpeg', size: 1, onRemote: 0, addedAt: 1 })

    it('keeps the text and photo here and asks; the entry itself is erased; saved as new, both are sent', async () => {
      const store = await connectedWith([])
      await photoHere()
      await dbm.db.entries.put(makeEntry('short', DAY, 'e1', [PHOTO]))
      await m.syncNow({ force: true })
      expect((await dbm.db.blobs.get(PHOTO.hash))!.onRemote).toBe(1)
      await dbm.updateEntryText('e1', 'two pages written on vacation')
      await eraseElsewhere(store)
      expect(await row('e1')).toMatchObject({ text: '', purged: 1 })
      expect(JSON.stringify([...store.files.values()])).not.toContain('two pages')
      const e = await edits()
      const [kept] = e.waitingEdits()
      expect(kept).toMatchObject({ text: 'two pages written on vacation', photos: [PHOTO], base: { createdAt: DAY } })
      expect(e.isErased(kept)).toBe(true)
      await m.syncNow({ force: true })
      expect(e.waitingEdits()).toHaveLength(1)
      expect(await dbm.db.blobs.count()).toBe(1)
      expect(store.blobs.size).toBe(0) // nothing goes to the storage before the answer

      const saved = (await dbm.saveEditAsNew(kept))!
      e.dropEdit(kept.base.id)
      await m.syncNow({ force: true })
      expect(saved.id).not.toBe('e1')
      expect(store.files.get(FILE)!.content).toContain('two pages')
      expect(store.files.get(FILE)!.content).not.toContain('id:e1 ')
      expect(store.blobs.has(PATH)).toBe(true) // the other device had removed it
      expect(await row('e1')).toMatchObject({ text: '', purged: 1 })
    })

    it('Erase: nothing is left, the photo included', async () => {
      const store = await connectedWith([])
      await photoHere()
      await dbm.db.entries.put(makeEntry('short', DAY, 'e1', [PHOTO]))
      await m.syncNow({ force: true })
      await dbm.updateEntryText('e1', 'two pages')
      await eraseElsewhere(store)
      const e = await edits()
      e.dropEdit(e.waitingEdits()[0].base.id)
      await m.syncNow({ force: true })
      expect([await dbm.db.blobs.count(), store.blobs.size, e.allEdits().length]).toEqual([0, 0, 0])
    })

    it.each<[string, () => Promise<unknown>]>([
      ['nothing was changed', async () => {}],
      ['it was deleted here too', async () => { await dbm.updateEntryText('e1', 'two pages'); await dbm.deleteEntry('e1') }],
    ])('asks nothing when %s', async (_what, change) => {
      const store = await connectedWith([makeEntry('short', DAY, 'e1')])
      await m.syncNow({ force: true })
      await change()
      await eraseElsewhere(store)
      expect(await row('e1')).toMatchObject({ text: '', purged: 1 })
      expect((await edits()).allEdits()).toEqual([])
    })

    it('an unfinished edit stays, its photo is sent again when it is saved, and text it already holds is not kept twice', async () => {
      const store = await connectedWith([])
      await photoHere()
      await dbm.db.entries.put(makeEntry('short', DAY, 'e1', [PHOTO]))
      await m.syncNow({ force: true })
      await dbm.updateEntryText('e1', 'page one')
      const e = await edits()
      e.keepEdit({ base: (await row('e1'))!, text: 'page one and page two', photos: [PHOTO], time: null })
      await eraseElsewhere(store)
      expect(e.allEdits().map((x) => x.text)).toEqual(['page one and page two'])
      await dbm.saveEditAsNew(e.allEdits()[0])
      e.dropEdit('e1')
      await m.syncNow({ force: true })
      expect(store.blobs.has(PATH)).toBe(true)
    })

    it('an unfinished edit that lacks some of the saved text does not replace it: both are kept', async () => {
      const store = await connectedWith([makeEntry('short', DAY, 'e1')])
      await dbm.updateEntryText('e1', 'two pages')
      const e = await edits()
      e.keepEdit({ base: (await row('e1'))!, text: 'two', photos: [], time: null })
      await eraseElsewhere(store)
      expect(e.allEdits().map((x) => x.text).sort()).toEqual(['two', 'two pages'])
    })
  })

  it('erases nothing when the storage can’t be reached, and says so', async () => {
    const store = await connectedWith([makeEntry('secret', DAY, 'e1', [PHOTO])])
    store.blobs.set('2026/images/aaaaaaaaaaaaaaaa.jpg', new Blob(['a']))
    const write = store.write
    store.write = async () => { throw new Error('Your Dropbox is full.') } // N3c
    await dbm.deleteEntry('e1')
    await expect(m.purgeDeleted(['e1'])).rejects.toThrow(/^Nothing was erased.*Your Dropbox is full\./)
    expect((await row('e1'))!.text).toBe('secret')
    store.write = write
    await m.syncNow()

    h.openRefuses = true
    await load()
    await m.initStorage()
    await expect(m.purgeDeleted(['e1'])).rejects.toThrow(/^Nothing was erased.*[Aa]llow access/)
    expect((await row('e1'))!.text).toBe('secret')
    expect(store.blobs.size).toBe(1)
  })

  describe('when a photo can’t be removed from the storage (N3)', () => {
    const B = { ...PHOTO, hash: 'bbbbbbbbbbbbbbbb' }
    const path = (p: typeof PHOTO) => `2026/images/${p.hash}.jpg`

    /** e1 with two photos, in storage and here, deleted; the storage refuses to remove the second one until `mend`. */
    async function brokenOff() {
      const store = await connectedWith([])
      for (const { hash } of [PHOTO, B]) {
        await dbm.db.blobs.put({ hash, blob: new Blob(['a']), mime: 'image/jpeg', size: 1, onRemote: 0, addedAt: 1 })
        await dbm.db.thumbs.put({ hash, blob: new Blob(['t']), w: 4, h: 4 })
      }
      await dbm.db.entries.put(makeEntry('secret', DAY, 'e1', [PHOTO, B]))
      const seen = { skipped: 0 }
      Object.assign(store, { changes: { bookmark: async () => 'b', changedSince: async () => { seen.skipped++; return false } } })
      await m.syncNow({ force: true })
      expect([...store.blobs.keys()]).toEqual(expect.arrayContaining([path(PHOTO), path(B)]))
      await dbm.deleteEntry('e1')
      const removeBlob = store.removeBlob
      store.removeBlob = async (p) => { if (p === path(B)) throw new Error('connection lost'); return removeBlob(p) }
      return { store, seen, mend: () => { store.removeBlob = removeBlob } }
    }

    it('the entry is erased here with its photos, it says what is left, and an ordinary later sync finishes it', async () => {
      const { store, seen, mend } = await brokenOff()
      expect(await m.purgeDeleted(['e1'])).toEqual({ erased: 1, photosLeft: 1 })
      expect(await row('e1')).toMatchObject({ text: '', purged: 1 })
      expect([await dbm.db.blobs.count(), await dbm.db.thumbs.count()]).toEqual([0, 0])
      expect(store.blobs.has(path(PHOTO))).toBe(false)
      expect(store.blobs.has(path(B))).toBe(true)
      await m.syncNow() // still failing
      expect(m.storageState()).toMatchObject({ status: 'ok', imageError: expect.stringContaining('connection lost') })
      expect(JSON.parse(store.files.get('.meta/purged.json')!.content)).toEqual(['e1'])

      mend()
      seen.skipped = 0
      await m.syncNow() // nothing new anywhere: it must not end after the cheap question
      expect(seen.skipped).toBe(0)
      expect(store.blobs.size).toBe(0)
      expect(await dbm.getMeta('erase:cloud', null)).toBeNull()
      expect(m.storageState().imageError).toBeNull()
    })

    it('it goes on after the app was closed', async () => {
      const { store, mend } = await brokenOff()
      await m.purgeDeleted(['e1'])
      await m.syncNow()
      mend()
      await load()
      await m.initStorage()
      await until(() => store.blobs.size === 0, 'the photo to be removed')
    })

    it('closed before the text was erased: the entry and its photos are untouched and can be restored', async () => {
      const { store, mend } = await brokenOff()
      mend()
      await m.syncNow({ force: true })
      vi.spyOn(dbm.db.versions, 'where').mockImplementation(() => { throw new Error('closed') }) // the first step after noting the photos
      await expect(m.purgeDeleted(['e1'])).rejects.toThrow('closed')
      vi.mocked(dbm.db.versions.where).mockRestore()
      await m.syncNow({ force: true })
      expect(await row('e1')).toMatchObject({ text: 'secret', images: [PHOTO, B] })
      expect(await dbm.db.blobs.count()).toBe(2)
      expect([...store.blobs.keys()]).toEqual(expect.arrayContaining([path(PHOTO), path(B)]))
    })

    it('a photo that another entry uses by then is left alone', async () => {
      const { store, mend } = await brokenOff()
      await m.purgeDeleted(['e1'])
      await m.syncNow()
      mend()
      await dbm.db.blobs.put({ hash: B.hash, blob: new Blob(['a']), mime: 'image/jpeg', size: 1, onRemote: 0, addedAt: 2 })
      await dbm.db.entries.put(makeEntry('new one', DAY + 1, 'e2', [B]))
      await m.syncNow({ force: true })
      expect(store.blobs.has(path(B))).toBe(true)
      expect(await dbm.db.blobs.count()).toBe(1)
      expect(await dbm.getMeta('erase:cloud', null)).toBeNull()
    })
  })

  describe('erased after Stop, or while another storage is in use (N5)', () => {
    const PATH = '2026/images/aaaaaaaaaaaaaaaa.jpg'
    /** e1 with a photo went to the cloud storage, perhaps its deletion too; then Stop. */
    async function stopped(deletionSent: boolean) {
      const store = await connectedWith([])
      await dbm.db.blobs.put({ hash: PHOTO.hash, blob: new Blob(['a']), mime: 'image/jpeg', size: 1, onRemote: 0, addedAt: 1 })
      await dbm.db.entries.put(makeEntry('secret', DAY, 'e1', [PHOTO]))
      await m.syncNow({ force: true })
      expect(store.blobs.has(PATH)).toBe(true)
      if (deletionSent) { await dbm.deleteEntry('e1'); await m.syncNow({ force: true }) }
      await m.disconnect()
      if (!deletionSent) await dbm.deleteEntry('e1')
      return store
    }
    const signInAgain = async () => {
      await startedSignIn()
      await load(`${APP}?code=A1&state=s`)
      await m.initStorage()
      await m.syncNow({ force: true })
    }
    const nothingLeft = (store: MemStore) => {
      expect([...store.blobs.keys()]).toEqual([])
      expect(JSON.stringify([...store.files.values()])).not.toContain('secret')
      expect(JSON.parse(store.files.get('.meta/purged.json')!.content)).toEqual(['e1'])
    }

    it.each([true, false])('once connected again, text and photo leave the storage (deletion sent before Stop: %s)', async (sent) => {
      const store = await stopped(sent)
      expect(await m.storagesBefore()).toEqual(['Cloud'])
      expect(await m.purgeDeleted(['e1'])).toEqual({ erased: 1, photosLeft: 0 })
      expect(await dbm.db.blobs.count()).toBe(0)
      await signInAgain()
      nothingLeft(store)
      expect(await dbm.getMeta('erase:cloud', null)).toBeNull()
      expect(await m.storagesBefore()).toEqual([])
    })

    it('the same when a folder is in use meanwhile; both storages lose the photo', async () => {
      const store = await stopped(true)
      await m.connect('local')
      const folder = h.stores['local:L']
      folder.blobs.set(PATH, new Blob(['a']))
      expect(await m.storagesBefore()).toEqual(['Cloud'])
      expect(await m.purgeDeleted(['e1'])).toEqual({ erased: 1, photosLeft: 0 })
      expect(folder.blobs.size).toBe(0)
      expect(store.blobs.has(PATH)).toBe(true) // out of reach for now
      await signInAgain()
      nothingLeft(store)
      expect(await m.storagesBefore()).toEqual(['Local'])
    })

    it('a photo that another device’s entry uses by then stays in the storage', async () => {
      const store = await stopped(true)
      await m.purgeDeleted(['e1'])
      const now = DAY + 60_000
      store.files.set('2026/2026-11-08.md', {
        content: `# x\n\n## 09:01 <!-- id:e2 created:${now} updated:${now} -->\ntheirs\n\n![](images/${PHOTO.hash}.jpg)\n`, rev: 'other-device',
      })
      await signInAgain()
      expect((await row('e2'))!.images).toHaveLength(1)
      expect(store.blobs.has(PATH)).toBe(true)
      expect(await dbm.getMeta('erase:cloud', null)).toBeNull()
    })
  })

  it('without a storage the photos on this device go right away, except those another entry uses', async () => {
    await load()
    await m.initStorage()
    const B = { ...PHOTO, hash: 'bbbbbbbbbbbbbbbb' }
    const OLD = { ...PHOTO, hash: 'cccccccccccccccc' } // only on an old version of e1
    for (const { hash } of [PHOTO, B, OLD]) await dbm.db.blobs.put({ hash, blob: new Blob(['a']), mime: 'image/jpeg', size: 1, onRemote: 0, addedAt: 1 })
    await dbm.db.entries.bulkPut([makeEntry('secret', DAY, 'e1', [PHOTO, B]), makeEntry('waits in the trash', DAY + 1, 'e2', [B])])
    const { oldVersion } = await import('../lib/versions')
    await dbm.db.versions.put(oldVersion(makeEntry('older', DAY, 'e1', [OLD]), 'sync', Date.now()))
    await dbm.deleteEntry('e1')
    await dbm.deleteEntry('e2')
    expect(await m.purgeDeleted(['e1'])).toEqual({ erased: 1, photosLeft: 0 })
    expect(await dbm.db.blobs.toCollection().primaryKeys()).toEqual([B.hash])
    expect(await dbm.db.versions.count()).toBe(0)
  })

  it('without a storage it erases right away, and lists the id once a storage is connected', async () => {
    await load()
    await dbm.db.entries.put(makeEntry('secret', DAY, 'e1'))
    await m.initStorage()
    await dbm.deleteEntry('e1')
    expect(await m.purgeDeleted(['e1'])).toEqual({ erased: 1, photosLeft: 0 })
    expect(await row('e1')).toMatchObject({ text: '', purged: 1 })
    await m.connect('local')
    expect(JSON.parse(h.stores['local:L'].files.get('.meta/purged.json')!.content)).toEqual(['e1'])
  })
})

describe('manager: a check that finds nothing new', () => {
  /** A connected "local" storage whose answers to the change check, and the number of full listings, can be watched. */
  async function connected() {
    await load()
    const { memoryStore } = await import('./memory')
    const store = memoryStore()
    const seen = { bookmarks: 0, checked: [] as string[], changed: false, lists: 0 }
    Object.assign(store, {
      changes: {
        bookmark: async () => `b${++seen.bookmarks}`,
        changedSince: async (b: string) => { seen.checked.push(b); return seen.changed },
      },
    })
    const list = store.list.bind(store)
    store.list = async () => { seen.lists++; return list() }
    h.stores['local:L'] = store
    await m.initStorage()
    await m.connect('local')
    return { store, seen }
  }

  it('the first sync is a full one and takes a bookmark first', async () => {
    const { seen } = await connected()
    expect(seen).toMatchObject({ bookmarks: 1, lists: 1, checked: [] })
  })

  it('later it asks one question with that bookmark and, with no change, does no listing at all', async () => {
    const { seen } = await connected()
    const before = m.storageState().lastSync
    await new Promise((r) => setTimeout(r, 5))
    await m.syncNow()
    expect(seen).toMatchObject({ bookmarks: 1, lists: 1, checked: ['b1'] })
    expect(m.storageState()).toMatchObject({ status: 'ok', message: null, activity: null })
    expect(m.storageState().lastSync!).toBeGreaterThan(before!) // "Saved just now": it was checked
  })

  it('a change in the storage means a full sync, and a new bookmark for the next check', async () => {
    const { seen } = await connected()
    seen.changed = true
    await m.syncNow()
    expect(seen).toMatchObject({ bookmarks: 2, lists: 2, checked: ['b1'] })
    seen.changed = false
    await m.syncNow()
    expect(seen).toMatchObject({ bookmarks: 2, lists: 2, checked: ['b1', 'b2'] })
  })

  it('"Save now" and the other forced syncs are always full', async () => {
    const { seen } = await connected()
    await m.syncNow({ force: true })
    expect(seen).toMatchObject({ bookmarks: 2, lists: 2, checked: [] })
  })

  it('a failed sync forgets the bookmark, so the next one is full even without force', async () => {
    const { store, seen } = await connected()
    const list = store.list
    store.list = async () => { throw new Error('offline') }
    await m.syncNow({ force: true })
    expect(m.storageState()).toMatchObject({ status: 'error', message: 'offline' })
    store.list = list
    await m.syncNow()
    expect(m.storageState().status).toBe('ok')
    expect(seen.checked).toEqual([]) // never asked: it had no bookmark to ask with
  })

  it('a storage that cannot tell is always checked in full', async () => {
    await load()
    await m.initStorage()
    await m.connect('local') // the plain in-memory storage: no change check
    const { memoryStore } = await import('./memory')
    expect(memoryStore().changes).toBeUndefined()
    await m.syncNow()
    expect(m.storageState().status).toBe('ok')
  })

  it('only skips when nothing here is waiting to be saved or fetched', async () => {
    await load()
    const base = { ...m.storageState(), pending: 0, imagesWaiting: 0, imagesFailed: 0 }
    expect(m.canSkipFullSync(base, true, 0)).toBe(true)
    expect(m.canSkipFullSync(base, false, 0)).toBe(false) // no bookmark yet
    expect(m.canSkipFullSync({ ...base, pending: 1 }, true, 0)).toBe(false) // an entry still to save
    expect(m.canSkipFullSync({ ...base, imagesWaiting: 1 }, true, 0)).toBe(false) // a photo still to send
    expect(m.canSkipFullSync({ ...base, imagesFailed: 1 }, true, 0)).toBe(false) // a thumbnail that failed to come
    expect(m.canSkipFullSync(base, true, 2)).toBe(false) // photos from another device not arrived yet
  })
})

describe('manager: connect and reconnect', () => {
  it('connect saves the storage with connectedAt, resets its sync state and syncs', async () => {
    await load()
    await dbm.db.entries.put(makeEntry('first', DAY, 'e1'))
    await dbm.setMeta('sync:local', { revs: { 'x.md': 'r1' } })
    await m.initStorage()
    await m.connect('local')
    expect(m.storageState()).toMatchObject({ backendId: 'local', status: 'ok' })
    expect((await saved())?.connectedAt).toBeGreaterThan(0)
    expect(Object.keys((await dbm.getMeta<{ revs: Record<string, string> }>('sync:local', { revs: {} })).revs)).toEqual(['2026/2026-11-08.md'])
    expect(h.stores['local:L'].files.has('2026/2026-11-08.md')).toBe(true)
  })

  it('a sign-in module that lost access signs in again; a folder asks for permission again', async () => {
    await load()
    await dbm.setMeta('storage', { backendId: 'cloud', config: { account: 'A1' }, connectedAt: 1 })
    h.openRefuses = true
    await load()
    await m.initStorage()
    expect(m.storageState().status).toBe('needs-permission')
    h.calls = []
    void m.reconnect() // leaves the page (never resolves)
    await until(() => h.calls.length > 0, 'reconnect')
    expect(h.calls).toEqual(['cloud.setup'])

    await dbm.db.delete()
    await load()
    await dbm.setMeta('storage', { backendId: 'local', config: { name: 'L' }, connectedAt: 1 })
    await load()
    await m.initStorage()
    expect(m.storageState().status).toBe('needs-permission')
    h.calls = []
    await m.reconnect()
    expect(h.calls).toEqual(['local.open L true'])
    expect(m.storageState().status).toBe('ok')
  })

  it('a storage that stops answering ends the sync in an error and tries again in 20 seconds; other errors wait for the next trigger', async () => {
    const retries: number[] = []
    const realSetTimeout = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
      if (ms === 20_000) { retries.push(ms); return 0 } // do not really wait; the retry itself is just a syncNow
      return realSetTimeout(fn, ms, ...rest)
    }) as unknown as typeof setTimeout)

    await load()
    // after load(): it resets the modules, and the manager checks for this copy of the error class
    const { memoryStore } = await import('./memory')
    const { RequestTimeoutError } = await import('./backends/timeout')
    const stalled = memoryStore()
    stalled.list = async () => { throw new RequestTimeoutError('Cloud', 45_000) }
    h.stores['local:L'] = stalled
    await m.initStorage()
    await m.connect('local')
    expect(m.storageState()).toMatchObject({ status: 'error', problem: 'slow', message: 'Cloud did not answer within 45 seconds. It will try again.' })
    expect(retries).toEqual([20_000])

    // the connection is back: the next sync works and clears the error
    stalled.list = memoryStore().list
    await m.syncNow()
    expect(m.storageState()).toMatchObject({ status: 'ok', problem: null })

    // an ordinary error (not a timeout) does not schedule the quick retry
    stalled.list = async () => { throw new Error('boom') }
    await m.syncNow()
    expect(m.storageState()).toMatchObject({ status: 'error', problem: 'other', message: 'boom' })
    expect(retries).toEqual([20_000])

    // no connection: the state says so, and what was written meanwhile is still counted as waiting
    stalled.list = async () => { throw new TypeError('Failed to fetch') }
    await dbm.db.entries.put({ ...makeEntry('written offline', DAY, 'off-1'), dirty: 1 })
    await m.syncNow()
    await until(() => m.storageState().pending === 1, 'the waiting change is counted')
    expect(m.storageState()).toMatchObject({ status: 'error', problem: 'offline', pending: 1 })
  })

  it('photos that stop mid-way still let the text save, show what it was doing, and retry in 20 seconds', async () => {
    const retries: number[] = []
    const realSetTimeout = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
      if (ms === 20_000) { retries.push(ms); return 0 }
      return realSetTimeout(fn, ms, ...rest)
    }) as unknown as typeof setTimeout)

    await load()
    const { memoryStore } = await import('./memory')
    const { RequestTimeoutError } = await import('./backends/timeout')
    const store = memoryStore()
    store.writeBlob = async () => { throw new RequestTimeoutError('Cloud', 120_000) }
    h.stores['local:L'] = store
    const ref = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 3 }
    await dbm.db.entries.put(makeEntry('with a photo', DAY, 'e1', [ref]))
    await dbm.db.blobs.put({ hash: ref.hash, blob: new Blob([new Uint8Array(10)]), mime: 'image/jpeg', size: 10, onRemote: 0, addedAt: 1 })
    await m.initStorage()
    await m.connect('local')

    expect(store.files.has('2026/2026-11-08.md')).toBe(true) // the text was saved although the photo stalled
    expect(m.storageState()).toMatchObject({ status: 'ok', activity: null })
    expect(m.storageState().imageError).toContain('did not answer')
    expect(retries).toEqual([20_000])
  })

  it('the app closed while a photo is still being sent: what the text sync did is remembered at the next start', async () => {
    await load()
    const store = (await import('./memory')).memoryStore()
    const writeBlob = store.writeBlob
    store.writeBlob = () => new Promise(() => {}) // never finishes while this window is open
    h.stores['local:L'] = store
    const ref = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 3 }
    await dbm.db.entries.put(makeEntry('with a photo', DAY, 'e1', [ref]))
    await dbm.db.blobs.put({ hash: ref.hash, blob: new Blob([new Uint8Array(10)]), mime: 'image/jpeg', size: 10, onRemote: 0, addedAt: 1 })
    await dbm.setMeta('storage', { backendId: 'local', config: { name: 'L' }, connectedAt: 1 })
    await load()
    void m.initStorage()
    await until(() => m.storageState().activity?.startsWith('Sending photo') ?? false, 'the photo is being sent')
    const at = m.storageState().lastSync!
    expect(at).toBeGreaterThan(0)
    expect(m.storageState().status).toBe('syncing') // not "Saved" yet

    const reads: string[] = []
    const read = store.read
    store.read = async (p) => { reads.push(p); return read(p) }
    store.writeBlob = writeBlob
    await load()
    expect(await dbm.getMeta('lastSync:local', null)).toBe(at)
    await m.initStorage()
    expect(reads).not.toContain('2026/2026-11-08.md') // known from before, not taken as changed by someone else
    expect(store.blobs.has('2026/images/aaaaaaaaaaaaaaaa.jpg')).toBe(true)
    expect(await dbm.db.blobs.get(ref.hash)).toMatchObject({ onRemote: 1 })
  })

  it('remembers after a restart when it last synced, also when it cannot sync now; a new storage starts afresh', async () => {
    await load()
    await m.initStorage()
    await m.connect('local')
    const at = m.storageState().lastSync!
    expect(at).toBeGreaterThan(0)

    h.stores['local:L'].list = async () => { throw new Error('offline') }
    await load()
    await m.initStorage()
    expect(m.storageState()).toMatchObject({ status: 'error', lastSync: at })

    h.openRefuses = true
    await load()
    await m.initStorage()
    expect(m.storageState()).toMatchObject({ status: 'needs-permission', lastSync: at })

    h.localName = 'M'
    h.stores['local:M'] = (await import('./memory')).memoryStore()
    h.stores['local:M'].list = async () => { throw new Error('offline') }
    await m.connect('local')
    expect(m.storageState()).toMatchObject({ status: 'error', lastSync: null })
    h.openRefuses = false
    await load()
    await m.initStorage()
    expect(m.storageState().lastSync).toBeNull()
  })

  it('disconnect forgets the storage, so another tab choosing the same one later is picked up', async () => {
    await load()
    await dbm.setMeta('storage', { backendId: 'local', config: { name: 'L' }, connectedAt: 1 })
    await load()
    await m.initStorage()
    await m.disconnect()
    expect(m.storageState()).toMatchObject({ backendId: null, status: 'off' })
    expect(await saved()).toBeNull()
    await dbm.setMeta('storage', { backendId: 'local', config: { name: 'L' }, connectedAt: 1 })
    page.doc.dispatchEvent(new Event('visibilitychange'))
    await until(() => m.storageState().backendId === 'local', 'reopened')
  })
})

describe('manager: a clock that is wrong', () => {
  it('is shown after a sync, kept while nothing is sent, and forgotten with the storage', async () => {
    await load()
    const { storageState, connect, disconnect, syncNow } = m
    await connect('local')
    expect(storageState().clockOff).toBeNull() // this storage cannot tell
    let off: number | null = 3 * 3_600_000
    h.stores['local:L'].clockOff = () => off
    await syncNow({ force: true })
    expect(storageState().clockOff).toBe(off)
    off = 0
    await syncNow({ force: true })
    expect(storageState().clockOff).toBe(0)
    off = 3 * 3_600_000
    await syncNow({ force: true })
    await disconnect()
    expect(storageState().clockOff).toBeNull()
  })
})

describe('manager: a photo that does not arrive', () => {
  const PHOTO = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 4 }
  const THUMB = '.thumbs/aaaaaaaaaaaaaaaa.webp'
  const since = async () => (await dbm.getMeta<Record<string, number>>('missing:local', {}))[PHOTO.hash]
  const sync = () => m.syncNow({ force: true })

  /** A device that has an entry from another device, but its photo is nowhere. */
  async function waiting() {
    await load()
    await dbm.setMeta('storage', { backendId: 'local', config: { name: 'L' }, connectedAt: 1 })
    await dbm.db.entries.put({ ...makeEntry('photo', DAY, 'e1', [PHOTO]), dirty: 0 as const })
    await load()
    await m.initStorage()
    expect(m.missingImages.has(PHOTO.hash)).toBe(true)
    expect(m.lateImages.size).toBe(0)
    return h.stores['local:L']
  }
  const daysAgo = async (n: number) => dbm.setMeta('missing:local', { [PHOTO.hash]: (await since()) - n * 24 * 3_600_000 })

  it('is called late after three days, also after a restart, and no longer once it is there', async () => {
    const store = await waiting()
    const first = await since()
    expect(first).toBeGreaterThan(0)
    await sync()
    expect(await since()).toBe(first)
    await daysAgo(3)
    await load()
    await m.initStorage()
    expect(m.lateImages.has(PHOTO.hash)).toBe(true)
    store.blobs.set(THUMB, new Blob(['t']))
    await sync()
    expect(m.missingImages.size).toBe(0)
    expect(m.lateImages.size).toBe(0)
    expect(await since()).toBeUndefined()
  })

  it('a check that fails does not start the count again', async () => {
    const store = await waiting()
    await daysAgo(3)
    const readBlob = store.readBlob
    store.readBlob = async () => { throw new Error('no signal') }
    await sync()
    expect(m.lateImages.size).toBe(0) // unknown right now, so nothing is claimed
    store.readBlob = readBlob
    await sync()
    expect(m.lateImages.has(PHOTO.hash)).toBe(true)
  })

  it('starts counting afresh with another storage, and Stop takes the message away', async () => {
    await waiting()
    await daysAgo(3)
    await sync()
    expect(m.lateImages.size).toBe(1)
    h.localName = 'M'
    await m.connect('local')
    expect(m.missingImages.has(PHOTO.hash)).toBe(true)
    expect(m.lateImages.size).toBe(0)
    await daysAgo(3)
    await sync()
    expect(m.lateImages.size).toBe(1)
    await m.disconnect()
    expect(m.lateImages.size).toBe(0)
  })
})

describe('manager: a photo that was never sent, taken out of its entry on another device (N1)', () => {
  const PHOTO = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 4 }
  const PATH = '2026/images/aaaaaaaaaaaaaaaa.jpg'
  const FILE = '2026/2026-11-08.md'

  it('outlives the 30 days of the old version, and is sent when that is brought back', async () => {
    await load()
    await dbm.setMeta('storage', { backendId: 'local', config: { name: 'L' }, connectedAt: 1 })
    await load()
    await m.initStorage()
    const store = h.stores['local:L']
    const writeBlob = store.writeBlob
    store.writeBlob = async () => { throw new Error('connection lost') } // the text goes out, the photo does not
    await dbm.db.blobs.put({ hash: PHOTO.hash, blob: new Blob(['x']), mime: 'image/jpeg', size: 1, onRemote: 0, addedAt: 1 })
    await dbm.db.entries.put(makeEntry('bus station', DAY, 'e1', [PHOTO]))
    await m.syncNow({ force: true })
    expect(store.files.get(FILE)!.content).toContain(PHOTO.hash)
    store.files.set(FILE, { content: `# x\n\n## 09:00 <!-- id:e1 created:${DAY} updated:${Date.now() + 1000} -->\nbus station\n`, rev: 'laptop' })
    store.writeBlob = writeBlob
    await m.syncNow({ force: true })
    expect(store.blobs.has(PATH)).toBe(false) // no entry has it any more, so it is not sent
    await oldVersionsExpire()
    expect(await dbm.db.blobs.count()).toBe(1)
    expect(await dbm.bringBack((await dbm.db.versions.toCollection().first())!.key)).toBe(true)
    await m.syncNow({ force: true })
    expect(store.blobs.has(PATH)).toBe(true)
  })
})

describe('manager: old versions and a wrong clock (N7)', () => {
  it('opening the app once with the date a month and a half ahead deletes none', async () => {
    await load()
    await dbm.setMeta('storage', { backendId: 'local', config: { name: 'L' }, connectedAt: 1 })
    await dbm.db.entries.put(makeEntry('my text', DAY, 'e1'))
    await load()
    await m.initStorage()
    await m.syncNow({ force: true })
    h.stores['local:L'].files.set('2026/2026-11-08.md', { content: `# x\n\n## 09:00 <!-- id:e1 created:${DAY} updated:${Date.now() + 1000} -->\ntheirs\n`, rev: 'laptop' })
    await m.syncNow({ force: true })
    expect(await dbm.db.versions.count()).toBe(1)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 45 * 86_400_000 })
    try {
      await load()
      await m.initStorage()
      await new Promise((r) => setTimeout(r, 50)) // the look at old versions is not waited for
      expect((await dbm.db.versions.toArray()).map((v) => v.text)).toEqual(['my text'])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('manager: opening a photo that was left in another year', () => {
  it('finds it, and the next sync puts it in the folder of the entry’s own year', async () => {
    const { memoryStore } = await import('./memory')
    const { hashBytes } = await import('../lib/images')
    const bytes = new Uint8Array(10).fill(7)
    const photo = { hash: await hashBytes(bytes), ext: 'jpg', w: 4, h: 4 }
    const [old, own] = [2027, 2026].map((y) => `${y}/images/${photo.hash}.jpg`)
    await load()
    await dbm.setMeta('storage', { backendId: 'local', config: { name: 'L' }, connectedAt: 1 })
    await dbm.db.entries.put({ ...makeEntry('moved back over New Year', new Date(2026, 11, 31, 9).getTime(), 'e1', [photo]), dirty: 0 as const })
    await dbm.db.thumbs.put({ hash: photo.hash, blob: new Blob(['t']), w: 4, h: 4 })
    const store = (h.stores['local:L'] = memoryStore())
    store.blobs.set(old, new Blob([bytes]))
    await m.initStorage()
    expect(store.blobs.has(own)).toBe(false) // this device has no full photo to send

    expect((await m.loadOriginal(photo, '2026-12-31')).kind).toBe('ok')
    await m.syncNow({ force: true })
    expect(store.blobs.has(own)).toBe(true)
    expect(store.blobs.has(old)).toBe(true) // nothing is moved or deleted
  })
})

describe('manager: making room for photos', () => {
  const MB = 1024 * 1024
  const PHOTO = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 4 }
  const PATH = '2026/images/aaaaaaaaaaaaaaaa.jpg'
  const original = () => dbm.db.blobs.get(PHOTO.hash)

  /** A photo over the cache limit (300 MB on paper) that this device believes is in storage; `inStorage` is the truth. */
  async function overTheLimit(inStorage: boolean) {
    const { memoryStore } = await import('./memory')
    await load()
    await dbm.setMeta('storage', { backendId: 'local', config: { name: 'L' }, connectedAt: 1 })
    await dbm.setMeta('images:local', [PATH])
    await dbm.setOriginalsLimit(256 * MB)
    await dbm.db.entries.put({ ...makeEntry('photo', DAY, 'e1', [PHOTO]), dirty: 0 as const })
    await dbm.db.blobs.put({ hash: PHOTO.hash, blob: new Blob([new Uint8Array(4)]), mime: 'image/jpeg', size: 300 * MB, onRemote: 1, addedAt: 1 })
    const store = (h.stores['local:L'] = memoryStore())
    if (inStorage) store.blobs.set(PATH, { size: 300 * MB } as Blob)
    await load()
    return store
  }

  it('drops the full copy of a photo that storage really has', async () => {
    await overTheLimit(true)
    await m.initStorage()
    expect(await original()).toBeUndefined()
  })

  it('keeps the full copy when its file vanished from storage, and sends it again', async () => {
    const store = await overTheLimit(false)
    await m.initStorage()
    expect(await original()).toMatchObject({ onRemote: 0 })
    await m.syncNow()
    expect(store.blobs.has(PATH)).toBe(true)
    expect(await original()).toBeDefined()
  })

  it('keeps the full copy when the file in storage has another size (damaged or replaced)', async () => {
    const store = await overTheLimit(false)
    store.blobs.set(PATH, new Blob(['cut off']))
    await m.initStorage()
    expect(await original()).toBeDefined()
  })

  it('keeps the full copy of a photo that only an older version uses when its file vanished from storage, and sends it when that version is brought back', async () => {
    const store = await overTheLimit(false)
    await dbm.db.entries.put({ ...makeEntry('without it', DAY, 'e1'), dirty: 0 as const })
    await dbm.db.versions.put({ key: 'e1:1', entryId: 'e1', text: 'photo', images: [PHOTO], replacedAt: Date.now(), by: 'sync' })
    await m.initStorage()
    expect(await original()).toMatchObject({ onRemote: 0 })
    await dbm.bringBack('e1:1')
    await m.syncNow()
    expect(store.blobs.has(PATH)).toBe(true)
  })

  it('keeps the full copy of a photo taken out of its entry here when its file vanished from storage, and sends it when another device brings it back', async () => {
    const store = await overTheLimit(false)
    await dbm.setEntryImages('e1', [])
    await m.initStorage()
    expect(await original()).toMatchObject({ onRemote: 0 })
    // The other device still had the photo in an older version, but not the full copy.
    const e = (await dbm.db.entries.get('e1'))!
    await dbm.applySynced([{ ...e, images: [PHOTO], updatedAt: e.updatedAt + 1, dirty: 0 }], new Map([['e1', e.updatedAt]]))
    await m.syncNow({ force: true })
    expect(store.blobs.has(PATH)).toBe(true)
  })

  it('drops the full copy of a photo that no entry has any more when storage really has it', async () => {
    await overTheLimit(true)
    await dbm.setEntryImages('e1', [])
    await m.initStorage()
    expect(await original()).toBeUndefined()
  })

  it('keeps the full copy when storage cannot answer', async () => {
    const store = await overTheLimit(true)
    store.hasBlob = async () => { throw new Error('offline') }
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await m.initStorage()
    expect(await original()).toMatchObject({ onRemote: 1 }) // unknown is not "gone"
    expect(m.storageState().status).toBe('ok')
  })
})

describe('manager: choosing another storage while a sync is running', () => {
  const PHOTO = { hash: 'aaaaaaaaaaaaaaaa', ext: 'jpg', w: 4, h: 4 }
  const PATH = '2026/images/aaaaaaaaaaaaaaaa.jpg'
  const revsOf = async (id: string) => Object.keys((await dbm.getMeta<{ revs: Record<string, string> }>(`sync:${id}`, { revs: {} })).revs)
  const aMoment = () => new Promise((r) => setTimeout(r, 20)) // lets the switch get as far as it can while the sync is held

  /** Makes the store's next listing wait until `release()`; `reached` resolves once a sync is waiting there. */
  function holdListing(store: MemStore) {
    const list = store.list.bind(store)
    let release = () => {}
    let arrived = () => {}
    const gate = new Promise<void>((r) => { release = r })
    const reached = new Promise<void>((r) => { arrived = r })
    store.list = async () => { arrived(); await gate; store.list = list; return list() }
    return { release, reached }
  }

  it('the new storage gets its own fresh sync state, not the one of the storage that was syncing', async () => {
    await load()
    await dbm.setMeta('storage', { backendId: 'cloud', config: { account: 'A1' }, connectedAt: 1 })
    await dbm.db.entries.put(makeEntry('first', DAY, 'e1'))
    await load()
    await m.initStorage()
    const hold = holdListing(h.stores['cloud:A1'])
    const syncing = m.syncNow({ force: true })
    await hold.reached
    const switching = m.connect('local')
    await aMoment()
    hold.release()
    await Promise.all([syncing, switching]) // no further sync: the one the switch itself runs must already be right
    expect(m.storageState()).toMatchObject({ backendId: 'local', status: 'ok' })
    expect(h.stores['local:L'].files.has('2026/2026-11-08.md')).toBe(true)
    expect(await revsOf('local')).toEqual(['2026/2026-11-08.md'])
  })

  it('photos confirmed in the old folder are not taken as saved in the new one', async () => {
    const { memoryStore } = await import('./memory')
    await load()
    await dbm.setMeta('storage', { backendId: 'local', config: { name: 'L' }, connectedAt: 1 })
    await dbm.setMeta('images:local', [PATH])
    await dbm.db.entries.put({ ...makeEntry('photo', DAY, 'e1', [PHOTO]), dirty: 0 as const })
    h.stores['local:L'] = memoryStore()
    h.stores['local:L'].blobs.set(PATH, new Blob(['a']))
    await load()
    await m.initStorage()
    expect(await dbm.getMeta<string[]>('images:local', [])).toContain(PATH)
    const hold = holdListing(h.stores['local:L'])
    const syncing = m.syncNow({ force: true })
    await hold.reached
    h.localName = 'M'
    const switching = m.connect('local')
    await aMoment()
    hold.release()
    await Promise.all([syncing, switching])
    await m.syncNow({ force: true })
    expect((await saved())?.config).toEqual({ name: 'M' })
    expect(h.stores['local:M'].blobs.has(PATH)).toBe(false) // this device has no copy of the photo to send
    expect(await dbm.getMeta<string[]>('images:local', [])).not.toContain(PATH)
  })

  it('disconnecting during a sync stays disconnected when that sync ends', async () => {
    await load()
    await dbm.setMeta('storage', { backendId: 'local', config: { name: 'L' }, connectedAt: 1 })
    await dbm.db.entries.put(makeEntry('first', DAY, 'e1'))
    await load()
    await m.initStorage()
    const before = await dbm.getMeta('lastSync:local', null)
    await aMoment()
    const hold = holdListing(h.stores['local:L'])
    const syncing = m.syncNow({ force: true })
    await hold.reached
    await m.disconnect()
    hold.release()
    await syncing
    expect(m.storageState()).toMatchObject({ backendId: null, status: 'off', activity: null, lastSync: null })
    expect(await dbm.getMeta('lastSync:local', null)).toBe(before) // its result is not saved either
  })

  /** Holds the first call of `method` until `release()`, and notes the path of every call that starts after `stop()`. */
  function holdFirst(store: MemStore, method: 'write' | 'writeBlob') {
    const real = store[method].bind(store) as (p: string, c: never) => Promise<unknown>
    let release = () => {}
    let arrived = () => {}
    const gate = new Promise<void>((r) => { release = r })
    const reached = new Promise<void>((r) => { arrived = r })
    const after: string[] = []
    let stopped = false
    store[method] = (async (p: string, c: never) => { if (stopped) after.push(p); arrived(); await gate; return real(p, c) }) as never
    return { release, reached, after, stop: () => { stopped = true } }
  }
  async function connectedCloud() {
    await load()
    await dbm.setMeta('storage', { backendId: 'cloud', config: { account: 'A' }, connectedAt: 1 })
    await load()
    await m.initStorage()
    await m.syncNow({ force: true })
    return h.stores['cloud:A']
  }

  it('Stop while the day files are being written: no other file is written after it, and nothing counts as sent (N9)', async () => {
    const store = await connectedCloud()
    await dbm.db.entries.bulkPut([makeEntry('first day', DAY, 'e1'), makeEntry('second day', DAY + 86_400_000, 'e2')])
    const hold = holdFirst(store, 'write')
    const syncing = m.syncNow({ force: true })
    await hold.reached
    await m.disconnect()
    hold.stop()
    hold.release()
    await syncing
    expect(hold.after).toEqual([])
    expect(m.storageState()).toMatchObject({ backendId: null, status: 'off', activity: null })
    expect((await dbm.db.entries.toArray()).map((e) => e.dirty)).toEqual([1, 1]) // still to be sent, wherever they go next
    expect(await revsOf('cloud')).toEqual([])
  })

  it('Stop while photos are being sent: no other photo is sent after it (N9)', async () => {
    const store = await connectedCloud()
    const photos = ['a', 'b', 'c'].map((c) => ({ ...PHOTO, hash: c.repeat(16) }))
    await dbm.db.entries.put(makeEntry('photos', DAY, 'e1', photos))
    for (const p of photos) await dbm.db.blobs.put({ hash: p.hash, blob: new Blob([p.hash]), mime: 'image/jpeg', size: 16, onRemote: 0, addedAt: 1 })
    const hold = holdFirst(store, 'writeBlob')
    const syncing = m.syncNow({ force: true })
    await hold.reached
    await m.disconnect()
    hold.stop()
    hold.release()
    await syncing
    expect(hold.after).toEqual([])
    expect((await dbm.db.blobs.toArray()).map((b) => b.onRemote)).toEqual([0, 0, 0]) // none counts as stored
    expect(m.storageState()).toMatchObject({ backendId: null, status: 'off', activity: null })
  })
})

describe('manager: two windows of one device', () => {
  const FILE = '2026/2026-11-08.md'
  type Window = { m: typeof m; dbm: typeof dbm }
  let first: Window
  let second: Window

  /** A browser tab and the installed app, say: one database, one saved sync state, each with its own copy of the code. */
  async function twoWindows(chosen: { connectedAt?: number } = { connectedAt: 1 }) {
    await load()
    await dbm.setMeta('storage', { backendId: 'local', config: { name: 'L' }, ...chosen })
    await load()
    await m.initStorage()
    first = { m, dbm }
    vi.resetModules()
    second = { dbm: await import('../lib/db'), m: await import('./manager') }
    await second.m.initStorage()
  }
  afterEach(() => second.dbm.db.close())

  const disk = () => h.stores['local:L']
  const aMoment = () => new Promise((r) => setTimeout(r, 50)) // lets a window get as far as it can while the other is held

  /** Makes the next call of this store function wait until `release()`; `reached` resolves once it is waiting there. */
  function hold(name: 'write' | 'writeBlob') {
    const store = disk() as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
    const real = store[name]
    let release = () => {}
    let arrived = () => {}
    const gate = new Promise<void>((r) => { release = r })
    const reached = new Promise<void>((r) => { arrived = r })
    store[name] = async (...a) => { store[name] = real; arrived(); await gate; return real(...a) }
    return { release, reached }
  }

  it('an entry saved while the other window writes the same day reaches the storage', async () => {
    await twoWindows()
    await second.dbm.db.entries.put(makeEntry('from before', DAY, 'e1'))
    const held = hold('write')
    const syncing = second.m.syncNow({ force: true })
    await held.reached // it read the entries, and is about to write the day file
    await first.dbm.db.entries.put(makeEntry('written meanwhile', DAY + 1, 'e2'))
    const other = first.m.syncNow({ force: true })
    await aMoment()
    held.release()
    await Promise.all([syncing, other])
    for (let i = 0; i < 3; i++) for (const w of [first, second]) await w.m.syncNow({ force: true })
    expect(await first.dbm.db.entries.get('e2')).toMatchObject({ dirty: 0 })
    expect(disk().files.get(FILE)!.content).toContain('from before')
    expect(disk().files.get(FILE)!.content).toContain('written meanwhile')
  })

  const photo = (c: string) => ({ hash: c.repeat(16), ext: 'jpg', w: 4, h: 4 })
  const stored = (c: string) => disk().blobs.has(`2026/images/${c.repeat(16)}.jpg`)
  async function writeWithPhoto(w: Window, text: string, id: string, c: string) {
    await w.dbm.db.blobs.put({ hash: photo(c).hash, blob: new Blob(['x']), mime: 'image/jpeg', size: 1, onRemote: 0, addedAt: 1 })
    await w.dbm.db.entries.put(makeEntry(text, DAY, id, [photo(c)]))
  }
  /** The first window is in the middle of sending a photo. */
  async function sendingPhoto() {
    await twoWindows()
    await writeWithPhoto(first, 'big photo', 'e1', 'a')
    const held = hold('writeBlob')
    const syncing = first.m.syncNow({ force: true })
    await held.reached
    return { release: held.release, syncing }
  }

  it('text does not wait for the photos of the other window; its own photo follows by itself when they are done', async () => {
    const { release, syncing } = await sendingPhoto()
    await writeWithPhoto(second, 'short note', 'e2', 'b')
    await second.m.syncNow({ force: true })
    expect(second.m.storageState().status).toBe('ok')
    expect(disk().files.get(FILE)!.content).toContain('short note')
    expect([stored('a'), stored('b')]).toEqual([false, false])
    release()
    await syncing
    await until(() => stored('b') && second.m.storageState().status === 'ok', 'the second photo')
    expect(stored('a')).toBe(true)
    expect(await second.dbm.getMeta<string[]>('images:local', [])).toEqual(expect.arrayContaining(['a', 'b'].map((c) => `2026/images/${c.repeat(16)}.jpg`)))
  })

  it.each<[string, () => void, string[]]>([
    ['the journal was started over on another device', () => {
      disk().files.clear()
      disk().files.set('.meta/reset.json', { content: JSON.stringify({ id: 'm1', at: 1234 }), rev: 'r' })
    }, []],
    ['a day file vanished', () => { disk().files.clear() }, ['big photo']],
  ])('waits for the photos of the other window when %s', async (_what, elsewhere, left) => {
    const { release, syncing } = await sendingPhoto()
    elsewhere()
    const other = second.m.syncNow({ force: true })
    await until(() => second.m.storageState().activity === 'Waiting for another window', 'the second window waits')
    expect((await second.dbm.db.entries.toArray()).map((e) => e.text)).toEqual(['big photo']) // nothing done yet
    expect(disk().files.has(FILE)).toBe(false)
    release()
    await Promise.all([syncing, other])
    expect(second.m.storageState().status).toBe('ok')
    expect((await second.dbm.db.entries.toArray()).map((e) => e.text)).toEqual(left)
    expect(disk().files.has(FILE)).toBe(left.length > 0)
  })

  it('starting over waits for the photos of the other window, so none is left behind', async () => {
    const { release, syncing } = await sendingPhoto()
    const starting = second.m.startOver()
    await aMoment()
    expect(disk().files.has(FILE)).toBe(true)
    release()
    await Promise.all([syncing, starting])
    expect(disk().files.has(FILE)).toBe(false)
    expect(stored('a')).toBe(false)
  })

  it('Stop while waiting for the other window: this one does nothing any more', async () => {
    await twoWindows()
    await first.dbm.db.entries.put(makeEntry('from before', DAY, 'e1'))
    const held = hold('write')
    const syncing = first.m.syncNow({ force: true })
    await held.reached
    const other = second.m.syncNow({ force: true })
    await aMoment()
    await second.m.disconnect()
    held.release()
    await Promise.all([syncing, other])
    expect(second.m.storageState()).toMatchObject({ status: 'off', activity: null, lastSync: null })
  })

  const OFF = { backendId: null, label: null, status: 'off', activity: null, lastSync: null }
  const written = () => disk().files.get(FILE)?.content ?? ''

  it('Stop in one window stops the other one too: what is written there later is not sent', async () => {
    await twoWindows()
    await first.m.disconnect()
    await second.dbm.db.entries.put(makeEntry('after Stop', DAY, 'e1'))
    await second.m.syncNow()
    expect(written()).toBe('')
    expect(second.m.storageState()).toMatchObject(OFF)
    expect(await second.dbm.db.entries.get('e1')).toMatchObject({ dirty: 1 })
  })

  it.each([['', { connectedAt: 1 }], [' (storage saved by an old version)', {}]])('Stop in one window shows in the other one when it comes back into view%s', async (_what, chosen) => {
    await twoWindows(chosen)
    for (const w of [first, second]) await w.m.syncNow()
    expect(second.m.storageState().status).toBe('ok')
    await first.m.disconnect()
    page.doc.dispatchEvent(new Event('visibilitychange'))
    await until(() => second.m.storageState().status === 'off', 'the second window is off')
    expect(second.m.storageState()).toMatchObject(OFF)
  })

  it('Stop in one window is noticed by the cheap check of the other one too', async () => {
    await twoWindows()
    Object.assign(disk(), { changes: { bookmark: async () => 'b', changedSince: async () => false } })
    await second.m.syncNow({ force: true })
    const last = await second.dbm.getMeta('lastSync:local', null)
    await first.m.disconnect()
    await aMoment()
    await second.m.syncNow()
    expect(second.m.storageState()).toMatchObject(OFF)
    expect(await second.dbm.getMeta('lastSync:local', null)).toBe(last)
  })

  it('Stop in the window that is syncing: the one waiting for its turn sends nothing after it', async () => {
    await twoWindows()
    await first.dbm.db.entries.put(makeEntry('from before', DAY, 'e1'))
    const held = hold('write')
    const syncing = first.m.syncNow({ force: true })
    await held.reached
    await second.dbm.db.entries.put(makeEntry('after Stop', DAY + 1, 'e2'))
    const other = second.m.syncNow({ force: true })
    await aMoment()
    await first.m.disconnect()
    held.release()
    await Promise.all([syncing, other])
    expect(written()).not.toContain('after Stop')
    expect(second.m.storageState()).toMatchObject(OFF)
  })

  it('a window that is behind when another folder was chosen goes on with the new one, not the old one', async () => {
    await twoWindows()
    h.localName = 'M'
    await first.m.connect('local')
    await second.dbm.db.entries.put(makeEntry('for the new folder', DAY, 'e1'))
    await second.m.syncNow()
    expect(written()).toBe('')
    expect(h.stores['local:M'].files.get(FILE)?.content).toContain('for the new folder')
    expect(second.m.storageState()).toMatchObject({ label: 'Local M', status: 'ok' })
  })

  it('...and sends nothing to the old one when the new one needs permission first', async () => {
    await twoWindows()
    h.localName = 'M'
    await first.m.connect('local')
    h.openRefuses = true
    await second.dbm.db.entries.put(makeEntry('not for the old folder', DAY, 'e1'))
    for (let i = 0; i < 2; i++) await second.m.syncNow({ force: true })
    expect(written()).toBe('')
    expect(second.m.storageState()).toMatchObject({ backendId: 'local', status: 'needs-permission' })
  })

  it('starting over in a window that missed Stop erases nothing, neither in the storage nor here', async () => {
    await twoWindows()
    await first.dbm.db.entries.put(makeEntry('keep me', DAY, 'e1'))
    await first.m.syncNow({ force: true })
    await first.m.disconnect()
    await expect(second.m.startOver()).rejects.toThrow('another window')
    expect(written()).toContain('keep me')
    expect(await second.dbm.db.entries.count()).toBe(1)
    await until(() => second.m.storageState().status === 'off', 'the second window is off')
  })

  it('a sync that fails does not keep the other window waiting', async () => {
    await twoWindows()
    const list = disk().list
    disk().list = async () => { throw new Error('offline') }
    await first.m.syncNow({ force: true })
    expect(first.m.storageState().status).toBe('error')
    disk().list = list
    await second.m.syncNow({ force: true })
    expect(second.m.storageState().status).toBe('ok')
  })
})

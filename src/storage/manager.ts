import { liveQuery } from 'dexie'
import { useSyncExternalStore } from 'react'
import {
  applySynced, db, entriesWithOldPhotos, eraseLocalJournal, evictOriginalsToLimit, expireVersions, getMeta, localImageSizes, purgeLocal,
  removeLocalImagesUnlessUsed, saveFetchedOriginal, setMeta, touchOriginal, withEveryPhoto,
} from '../lib/db'
import { choiceDialog, confirmDialog } from '../lib/dialog'
import { clearDraft, draftPhotoHashes } from '../lib/draft'
import { type Entry, type ImageRef } from '../lib/entry'
import { makeThumbnail } from '../lib/imageClient'
import { KeySet } from '../lib/keySet'
import { type MissingSince, latePhotos, noteMissing } from '../lib/latePhotos'
import { isDisplayable, typeForExt } from '../lib/images'
import { dropEdit } from '../lib/openEdits'
import { purgedIds } from '../lib/purge'
import { type ImageLocal, type PullReport, imagesWaiting } from './attachments'
import { backendById } from './backends'
import { RequestTimeoutError } from './backends/timeout'
import { type CleanupLocal, type CleanupPlan, type CleanupResult, type UnusedImage, erasePhotos, noteErased, planCleanup, removeUnusedImages } from './cleanup'
import { metaPending } from './oauthPending'
import { fetchOriginal, isStored, limitMode, otherYears } from './originals'
import { resumeFromRedirect } from './resume'
import {
  NOTE_WAIT, NO_MARKER, type ResetMarker, type SeenMarkers, StartedOverError, StartingOverError, eraseStorage, newResetId, readMarker, readNote,
  removeNote, resetAction, resetKey, seenAfter,
} from './startOver'
import { type ProblemKind, problemKind } from './statusText'
import { emptySyncState, syncOnce } from './sync'
import { syncAll } from './syncAll'
import { type Turn, othersDone, takeTurn } from './turns'
import { type FileStore, type LocalStore, type SyncReport, type SyncState, supportsBlobs } from './types'

/** The real LocalStore: the Dexie database. */
export const dexieLocal: LocalStore = {
  snapshot: () => db.entries.toArray(),
  apply: applySynced,
  withEveryPhoto,
}

/** The image side of the Dexie database, for the image passes (`forgetStored` and `erase` depend on the storage: see imagesFor). */
export const dexieImages: Omit<ImageLocal, 'forgetStored' | 'erase'> = {
  snapshot: () => db.entries.toArray(),
  original: async (hash) => (await db.blobs.get(hash))?.blob ?? null,
  thumb: async (hash) => (await db.thumbs.get(hash))?.blob ?? null,
  markOnRemote: async (hash) => { await db.blobs.update(hash, { onRemote: 1 }) },
  unsaved: () => db.blobs.where('onRemote').equals(0).primaryKeys(),
  saveThumb: async (hash, blob, w, h) => { await db.thumbs.put({ hash, blob, w, h }) },
  thumbnail: makeThumbnail,
}

/** The photo cleanup's view of the Dexie database: a photo of an entry's old version counts as the entry's own. */
const dexieCleanup: CleanupLocal = {
  snapshot: entriesWithOldPhotos,
  localSizes: localImageSizes,
  removeLocal: removeLocalImagesUnlessUsed,
}

interface SavedStorage {
  backendId: string
  config: unknown
  /** When it was chosen; another tab or the installed app sees a change and follows it (see `changedElsewhere`). */
  connectedAt?: number
}

export type StorageStatus = 'off' | 'needs-permission' | 'syncing' | 'ok' | 'error' | 'waiting' // waiting: another device is starting over

export interface StorageState {
  backendId: string | null
  label: string | null
  status: StorageStatus
  message: string | null
  problem: ProblemKind | null // why the last sync failed, in short (the pill); only with status 'error'
  lastSync: number | null
  lastReport: SyncReport | null
  pending: number // local changes not yet written to storage
  imagesWaiting: number // photos on this device that storage doesn't have yet (live, like `pending`)
  imagesFailed: number // photos the last run couldn't fetch from storage (retried next sync)
  imageError: string | null // last image problem; never turns the status into 'error'
  restored: boolean // the saved storage (if any) has been read at startup; before that 'off' just means "not known yet"
  signInError: string | null // a sign-in on another site (Dropbox) that could not be finished; the old storage stays
  startedOverAt: number | null // another device started the journal over (when), so this device cleared its copy
  startOverBrokeOff: boolean // this device's own Start over was cut short (the app was closed): the journal is still here
  activity: string | null // what a running sync is doing right now ("Sending photo file 1 of 3 (4.2 MB)"); null when none runs
  clockOff: number | null // how far this device's clock is ahead of the storage's (ms), when that is known (see FileStore.clockOff)
}

/** Photos the badge reports as waiting: still to save from here, plus ones that failed to download. */
export const imagesPending = (s: StorageState) => s.imagesWaiting + s.imagesFailed

let state: StorageState = {
  backendId: null, label: null, status: 'off', message: null, problem: null, lastSync: null, lastReport: null, pending: 0,
  imagesWaiting: 0, imagesFailed: 0, imageError: null, restored: false, signInError: null, startedOverAt: null, startOverBrokeOff: false, activity: null, clockOff: null,
}
const listeners = new Set<() => void>()
function set(patch: Partial<StorageState>) {
  // A new status ends the last problem, unless it names one itself.
  state = { ...state, ...(patch.status && patch.problem === undefined ? { problem: null } : {}), ...patch }
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export function useStorage(): StorageState {
  return useSyncExternalStore(subscribe, () => state)
}

/** The current state outside React (tests, debugging). */
export const storageState = (): StorageState => state

/**
 * Photos that the last sync found nowhere: no thumbnail in storage and no original on this device (usually the
 * device that added them hasn't synced yet). Shown as "Not synced yet". Recomputed on every sync.
 */
export const missingImages = new KeySet()

/** The ones among them that have been missing for days (lib/latePhotos.ts): perhaps they never come. */
export const lateImages = new KeySet()

function clearMissing() {
  missingImages.replace([])
  lateImages.replace([])
}

/** Whether this photo is known to be missing everywhere (re-renders only when that answer changes). */
export function useImageMissing(hash: string): boolean {
  return useSyncExternalStore(missingImages.subscribe, () => missingImages.has(hash))
}

/** Whether it has been missing for days. */
export function useImageLate(hash: string): boolean {
  return useSyncExternalStore(lateImages.subscribe, () => lateImages.has(hash))
}

let store: FileStore | null = null
let connectedAt: number | undefined // of the storage this window has open
let running: Promise<void> | null = null
let again = false
let forceNext = false // a full sync was asked for while one was running
let bookmark: string | null = null // the storage's state when the last full sync began (see ChangeCheck); this window only
let timer: ReturnType<typeof setTimeout> | undefined
const syncKey = (id: string) => `sync:${id}`
const imagesKey = (id: string) => `images:${id}` // image paths confirmed to exist in that storage
const missingKey = (id: string) => `missing:${id}` // since when photos of other devices are missing there
const lastSyncKey = (id: string) => `lastSync:${id}` // when a sync with that storage last worked, for after a restart
const accountKey = (id: string) => `account:${id}` // the account last used there, kept after Stop or a change of storage
const seenKey = (id: string) => `resets:${id}` // every start-over marker acted on there; counts only together with `reset:<id>`
/** In place of the module's id in the three keys that say what this device knows about a storage: an account it left (`replaceSaved`). */
const accountPlace = (id: string, account: string) => `${id}#${account}`
const noteKey = (id: string) => `startingOver:${id}` // the start-over note this device saw there last, or wrote itself
const eraseKey = (id: string) => `erase:${id}` // photos of entries erased for good, still to be removed there and here

const imagesFor = (id: string): ImageLocal => ({
  ...dexieImages,
  forgetStored: () => forgetStoredPhotos(id),
  erase: {
    pending: () => getMeta<UnusedImage[]>(eraseKey(id), []),
    savePending: (list) => (list.length ? setMeta(eraseKey(id), list) : db.meta.delete(eraseKey(id))),
    // Photos of old versions wait like the draft's: they stay in storage too until the old version is gone.
    draft: async () => new Set([...draftPhotoHashes(), ...(await db.versions.toArray()).flatMap((v) => (v.images ?? []).map((i) => i.hash))]),
    removeLocal: (hashes) => removeLocalImagesUnlessUsed(hashes, { keepRestorable: true }),
  },
})

function schedule(ms: number) {
  clearTimeout(timer)
  timer = setTimeout(() => void syncNow(), ms)
}

function describe(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** The state after a failed sync or connect: the full message for Settings, the short reason for the pill. */
const failed = (e: unknown): Partial<StorageState> => ({
  status: 'error', message: describe(e), problem: problemKind(e, typeof navigator === 'undefined' || navigator.onLine !== false),
})

/**
 * Whether a check can end after one cheap question to the storage ("anything changed since the bookmark?"): only when the
 * storage can answer that, a bookmark from the last full sync exists, and nothing here is waiting to be saved or fetched.
 * Anything else, and any doubt, is a full sync.
 */
export function canSkipFullSync(s: StorageState, hasBookmark: boolean, missing: number): boolean {
  return hasBookmark && s.pending === 0 && imagesPending(s) === 0 && missing === 0
}

/** While another window is busy with photos, this one found more to do than plain text: it needs a whole turn. */
class NeedsWholeTurn extends Error {}
const needWholeTurn = async () => { throw new NeedsWholeTurn() }

/**
 * Whether another window of this device pressed Stop or chose another storage since this one opened its own. All windows share
 * the saved storage, but each has its own open store. A storage saved by an old version has no `connectedAt`, on both sides.
 */
async function changedElsewhere(): Promise<boolean> {
  const saved = await getMeta<SavedStorage | null>('storage', null)
  return (saved?.backendId ?? null) !== state.backendId || saved?.connectedAt !== connectedAt
}

/** Do here what the other window did: stop, or open the storage chosen there. Doesn't sync. The old store is let go of first. */
async function followOtherWindow() {
  const saved = await getMeta<SavedStorage | null>('storage', null)
  letGoOfStore()
  if (!saved) return set(OFF)
  set({ lastSync: null, lastReport: null, imagesFailed: 0, imageError: null, signInError: null, clockOff: null, activity: null })
  try {
    await openStore(saved, false)
  } catch (e) {
    set(failed(e))
  }
}

let waitingForOthers = false
/** Only the text was synced, because another window was busy with photos: do the rest as soon as that one is done. */
async function syncAfterOthers() {
  if (waitingForOthers) return
  waitingForOthers = true
  try {
    await othersDone()
  } finally {
    waitingForOthers = false
  }
  await syncNow({ force: true })
}

/** A store that this window has let go of was asked for something: see `whileOurs`. */
class LetGoError extends Error {
  constructor() { super('This storage is no longer in use here.') }
}

/**
 * The store as one sync pass gets it: the same files, but every request is refused once this window has let go of the store
 * (Stop, or another storage opened in its place), and an answer that comes back after that is not handed on. So a sync
 * that is in the middle of its day files or photos ends there, instead of sending the rest (N9). A request already on its
 * way can't be called back. What a store can't do (photos, removing them, removeAll) stays missing here too.
 */
function whileOurs(real: FileStore): FileStore {
  const check = () => { if (store !== real) throw new LetGoError() }
  const ask = async <T>(request: () => Promise<T>): Promise<T> => {
    check()
    const answer = await request()
    check()
    return answer
  }
  const guarded: FileStore = {
    list: () => ask(() => real.list()),
    read: (p) => ask(() => real.read(p)),
    write: (p, c) => ask(() => real.write(p, c)),
    remove: (p) => ask(() => real.remove(p)),
  }
  // Looked up at each call, like the four above: the methods of a store may be replaced while it is open (tests do).
  if (real.readBlob) guarded.readBlob = (p) => ask(() => real.readBlob!(p))
  if (real.writeBlob) guarded.writeBlob = (p, b) => ask(() => real.writeBlob!(p, b))
  if (real.hasBlob) guarded.hasBlob = (p) => ask(() => real.hasBlob!(p))
  if (real.removeBlob) guarded.removeBlob = (p) => ask(() => real.removeBlob!(p))
  if (real.removeAll) guarded.removeAll = () => ask(() => real.removeAll!())
  if (real.changes) guarded.changes = real.changes // only asks, and must never throw
  if (real.clockOff) guarded.clockOff = () => real.clockOff!()
  return guarded
}

/**
 * Sync with the storage. Usually a full sync, but when nothing here is waiting and the storage can cheaply say that
 * nothing changed there, it stops after that one question. `force` always does the full sync (the "Save now" button,
 * the 5-minute timer, jobs that must work from the latest files). While another window of this device is busy with photos,
 * only the text is synced, and the photos follow when that one is done (turns.ts).
 */
export function syncNow(opts: { force?: boolean } = {}): Promise<void> {
  if (!store || !state.backendId) return Promise.resolve()
  if (opts.force) forceNext = true
  if (running) { again = true; return running }
  running = (async () => {
    let wait = false // for the other window's photos too
    do {
      again = false
      const force = forceNext
      forceNext = false
      // Read together on every pass: the saved sync state and confirmed photos belong to this storage only.
      const current: FileStore | null = store
      const id = state.backendId
      if (!current || !id) break
      const ours = whileOurs(current) // what the sync itself works with: it refuses as soon as Stop is pressed
      set({ status: 'syncing', activity: wait ? 'Waiting for another window' : 'Starting' })
      let turn: Turn | null = null
      try {
        const changed = await changedElsewhere()
        if (store !== current) { set({ activity: null }); break } // Stop was pressed here meanwhile
        if (changed) {
          await followOtherWindow()
          again = true // with the storage chosen there, if any
          continue
        }
        if (!force && bookmark && current.changes && canSkipFullSync(state, true, missingImages.size)) {
          set({ activity: null })
          if (!(await current.changes.changedSince(bookmark))) {
            if (store !== current) break // disconnected meanwhile
            await setMeta(lastSyncKey(id), Date.now())
            set({ status: 'ok', message: null, activity: null, lastSync: Date.now() }) // checked: nothing new, nothing to send
            continue
          }
        }
        turn = await takeTurn(wait)
        wait = false
        const changedMeanwhile = await changedElsewhere()
        if (store !== current) { set({ activity: null }); break } // disconnected while waiting
        if (changedMeanwhile) { again = true; continue } // in the other window: see above
        const mark = current.changes ? await current.changes.bookmark() : null // before reading anything, so a change made during this sync still shows up next time
        await waitForStartOver(id, ours) // the note first, then the marker: see eraseStorage
        await followStartOver(id, current, turn.whole) // before reading the sync state: clearing resets it
        if (store !== current) { set({ activity: null }); break } // disconnected meanwhile: send nothing more
        const prev = await getMeta<SyncState>(syncKey(id), emptySyncState())
        let at = 0
        const saveText = async (synced: SyncState) => {
          if (store !== current) return // disconnected meanwhile
          // Saved before the photos are sent: that can take minutes, and the app may be closed before it is done. The time is
          // the text's too: what is written during the photos is later than this sync (see `unsentTo`).
          at = Date.now()
          await setMeta(syncKey(id), synced)
          await setMeta(lastSyncKey(id), at)
          if (store === current) set({ lastSync: at })
        }
        if (!turn.whole) {
          // What touches more than the text (photos to look for or remove) could undo what the other window is doing now.
          const r = await syncOnce(dexieLocal, ours, prev, needWholeTurn, needWholeTurn)
          await saveText(r.state)
          if (store !== current) { set({ activity: null }); break }
          bookmark = null // the photos of what just arrived are not here yet
          set({ status: 'ok', message: null, activity: null, lastSync: at, lastReport: r.report, clockOff: current.clockOff?.() ?? null })
          void syncAfterOthers()
          continue
        }
        const confirmed = new Set(await getMeta<string[]>(imagesKey(id), []))
        const r = await syncAll(dexieLocal, imagesFor(id), ours, prev, confirmed, (activity) => set({ activity }), saveText, async () => {
          await waitForStartOver(id, ours)
          if (resetAction(await readSeen(id), await readMarker(ours), true) === 'clear') throw new StartedOverError()
        }, turn.textDone)
        if (store !== current) { set({ activity: null }); break } // disconnected meanwhile: its result is nobody's
        await setMeta(imagesKey(id), [...r.confirmed])
        bookmark = r.erased.errors.length ? null : mark // photos still to be erased: the next check must be a full sync, which goes on
        set({
          status: 'ok', message: null, activity: null, lastSync: at, lastReport: r.report, clockOff: current.clockOff?.() ?? null,
          imagesFailed: r.pulled?.failed ?? 0, // failed writes stay unsaved, so imagesWaiting already counts them
          imageError: r.images?.errors[0] ?? r.pulled?.errors[0] ?? r.erased.errors[0] ?? null,
        })
        await showMissing(id, current, r.pulled)
        if (r.images?.stalled) schedule(20_000) // photos stopped mid-way: try the rest soon, not in 5 minutes
        await trimOriginals(id)
      } catch (e) {
        if (store !== current) { set({ activity: null }); break } // disconnected meanwhile: not this storage's error
        bookmark = null // after a failure the next check is a full one
        if (e instanceof StartedOverError) { again = true; continue }
        if (e instanceof NeedsWholeTurn) { again = wait = true; continue }
        if (e instanceof StartingOverError) {
          set({ status: 'waiting', message: e.message, activity: null })
          schedule(20_000) // usually done in seconds
          break
        }
        const lost = e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError')
        set(lost ? { status: 'needs-permission', message: describe(e), activity: null } : { ...failed(e), activity: null })
        if (lost) store = null
        else if (e instanceof RequestTimeoutError) schedule(20_000) // a stalled connection: try again soon, not in 5 minutes
        break
      } finally {
        await turn?.end()
      }
    } while (again)
  })().finally(() => { running = null })
  return running
}

/** Show which photos the last sync found nowhere, and which of them have been missing for days. */
async function showMissing(id: string, s: FileStore, pulled: PullReport | null) {
  const missing = pulled?.missing ?? []
  const before = await getMeta<MissingSince>(missingKey(id), {})
  const since = noteMissing(before, missing, Date.now(), !!pulled?.failed)
  if (JSON.stringify(since) !== JSON.stringify(before)) await setMeta(missingKey(id), since)
  if (store !== s) return // disconnected meanwhile
  missingImages.replace(missing)
  lateImages.replace(latePhotos(since, missing, Date.now()))
}

/** Take nothing about photos in this storage for granted any more: each is looked for, and sent again if it is gone. */
async function forgetStoredPhotos(id: string) {
  await db.transaction('rw', db.meta, db.blobs, async () => {
    await setMeta(imagesKey(id), [])
    await db.blobs.toCollection().modify({ onRemote: 0 })
  })
}

const syncedBefore = async (id: string) => Object.keys((await getMeta<SyncState>(syncKey(id), emptySyncState())).revs).length > 0

/**
 * Which entries this storage never got, for after a start-over. Usually the ones waiting to be sent (`dirty`). But when
 * another storage was in use since the last sync with this one, that mark is about the other one, so whatever changed
 * after that last sync counts too. If no sync with this storage ever finished, nothing is known to be there: all of them.
 */
async function unsentTo(id: string): Promise<(e: Entry) => boolean> {
  const last = await getMeta<number | null>(lastSyncKey(id), null)
  if (last === null) return (await syncedBefore(id)) ? (e) => !!e.dirty : () => true
  const others = await db.meta.where('key').startsWith(lastSyncKey('')).toArray()
  const elsewhere = others.some((o) => o.key !== lastSyncKey(id) && Number(o.value) > last)
  return (e) => !!e.dirty || (elsewhere && e.updatedAt > last)
}

/** The start-over markers this device has acted on in this storage. Builds up to 29 kept only the last one (`reset:<id>`). */
async function readSeen(id: string): Promise<SeenMarkers> {
  const last = await getMeta<string | undefined>(resetKey(id), undefined)
  return last === undefined ? undefined : [...(await getMeta<string[]>(seenKey(id), [])), last]
}

/** `reset:<id>` stays plain text: a tab still running an older build reads it, and would clear the device if it did not match. */
async function saveSeen(id: string, seen: string[], marker: ResetMarker | null) {
  await setMeta(seenKey(id), seen)
  await setMeta(resetKey(id), marker?.id ?? NO_MARKER)
}

/**
 * Held while this device starts over, so its other windows can tell a note of now from one left behind. They wait for their
 * turn meanwhile (turns.ts); this is for a window that still runs build 32 or older, which knows nothing of turns.
 */
const ERASING = 'interstitial-diary:start-over'
const erasingNow = async () => !!(await navigator.locks?.query())?.held?.some((l) => l.name === ERASING)
const whileErasing = (job: () => Promise<void>): Promise<void> => (navigator.locks ? navigator.locks.request(ERASING, job) : job())

/**
 * Throws when a device is emptying this storage right now (startOver.ts, the note): sending the old journal again would undo that,
 * and what is new here would be erased there. It ends by itself: the note's marker is there (finished), or this device has
 * known the note for NOTE_WAIT (broke off). A note this device left behind itself is removed.
 */
async function waitForStartOver(id: string, s: FileStore) {
  const note = await readNote(s)
  if (!note) return
  const known = await getMeta<{ id: string; since: number; own?: boolean } | null>(noteKey(id), null)
  const own = known?.id === note && !!known.own
  const marker = await readMarker(s)
  const done = !!marker && (marker.id === note || !!marker.before?.includes(note))
  if (own && !(await erasingNow())) {
    // Left behind by this device: the app was closed while it started over. Without the marker the storage was not (all)
    // emptied and this device was not cleared, so the journal is still here and is sent again: say so.
    if (!done) set({ startOverBrokeOff: true })
    return removeNote(s)
  }
  if (done) return
  if (known?.id !== note) await setMeta(noteKey(id), { id: note, since: Date.now() })
  // Either way: a clock that was set back must not make it wait for longer.
  else if (!own && Math.abs(Date.now() - known.since) >= NOTE_WAIT) return
  throw new StartingOverError()
}

/**
 * If another device started the journal over since this device last synced with this storage, clear this device's
 * copy first (so the next sync doesn't upload it all again), except what the storage never got: this device has the only
 * copy of that. See storage/startOver.ts for the rules. Clearing needs a `whole` turn: another window may be sending photos.
 */
async function followStartOver(id: string, s: FileStore, whole: boolean) {
  const seen = await readSeen(id)
  const marker = await readMarker(s)
  const action = resetAction(seen, marker, await syncedBefore(id))
  const unsent = await unsentTo(id)
  if (store !== s) return // Stop was pressed meanwhile: the entries stay on this device
  if (action === 'clear') {
    if (!whole) throw new NeedsWholeTurn()
    await eraseLocalJournal({ photos: draftPhotoHashes(), entry: unsent }) // what is being written here is new too
    clearMissing()
    set({ startedOverAt: marker!.at, lastReport: null, imagesFailed: 0, imageError: null })
  }
  if (action !== 'none') await saveSeen(id, seenAfter(seen, marker), marker)
}

/**
 * Start the journal over: erase every entry and photo in the storage (if one is connected) and on this device. Other
 * devices clear their copy when they next sync with that storage. Runs while no sync can; throws without changing
 * anything if the storage can't be reached or emptied. Can't be undone (call only after the user confirmed).
 */
export async function startOver(): Promise<void> {
  if (state.backendId && !store) {
    throw new Error(`Allow access to ${state.label ?? 'your storage'} first, so it can be emptied too.`)
  }
  await exclusiveHere(() => whileErasing(async () => {
    const id = state.backendId
    if (id && store) {
      const seen = await readSeen(id)
      const resetId = newResetId()
      await setMeta(noteKey(id), { id: resetId, since: Date.now(), own: true })
      const erased = purgedIds(await db.entries.toArray(), [])
      const marker = await eraseStorage(store, resetId, Date.now(), seen, erased)
      await saveSeen(id, seenAfter(seen, marker), marker)
    }
    await eraseLocalJournal()
    clearDraft()
    clearMissing()
    set({ lastReport: null, imagesFailed: 0, imageError: null, startedOverAt: null, startOverBrokeOff: false })
  }))
  void syncNow({ force: true })
}

/** Hide the notice that this device's own Start over did not finish. */
export function dismissStartOverBrokeOff() {
  set({ startOverBrokeOff: false })
}

/** Hide the "started over on another device" notice. */
export function dismissStartedOver() {
  set({ startedOverAt: null })
}

/**
 * Run a job while no sync can run, in this window or another one of this device (a sync asked for meanwhile waits, and
 * `running` is the job). Used by the photo cleanup, which edits the per-storage list of confirmed image paths that a sync
 * also reads and writes.
 */
async function exclusive<T>(job: () => Promise<T>): Promise<T> {
  while (running) await running
  const p = (async () => {
    const turn = await takeTurn(true)
    try {
      return await job()
    } finally {
      await turn.end()
    }
  })()
  const mine: Promise<void> = p.then(() => {}, () => {}).finally(() => { if (running === mine) running = null })
  running = mine
  return p
}

/** `exclusive`, for a job that erases something: not when another window changed the storage, which the person here can't have seen. */
const exclusiveHere = <T>(job: () => Promise<T>): Promise<T> => exclusive(async () => {
  if (await changedElsewhere()) {
    void pickUpOtherTab()
    throw new Error('The storage was changed or stopped in another window, so nothing was erased. Check it here, then try again.')
  }
  return job()
})

/**
 * Before deciding which photos are unused, bring the entries up to date: another device may have started using a photo
 * (its entry arrives in this sync). Without that, or with a storage that can't be reached, nothing is decided.
 * `erasing`: for "Delete permanently", whose message must say that nothing was erased.
 */
async function bringEntriesUpToDate(erasing = false): Promise<void> {
  if (!state.backendId) return // no storage: nothing to sync with
  if (!store && erasing) throw new Error(`Nothing was erased. Allow access to ${state.label ?? 'your storage'} first, then try again.`)
  if (!store) throw new Error(`Allow access to ${state.label ?? 'your storage'} first, so photos can be checked against the latest entries.`)
  await syncNow({ force: true }) // a full look: the decision below must be made from the latest files
  if (state.status !== 'ok') {
    if (erasing) throw new Error(`Nothing was erased, because saving to ${state.label ?? 'storage'} didn't work.${state.message ? ` ${state.message}` : ''}`)
    throw new Error(`Saving to ${state.label ?? 'storage'} didn't work, so photos can't be checked safely yet${state.message ? `: ${state.message}` : ''}.`)
  }
}

export type ImageCleanupPlan = CleanupPlan & { storageLabel: string | null }

/**
 * Photos used only by entries you deleted, and how much space removing them frees (storage and this device). Syncs
 * first. Changes nothing; `removeImagesOfDeletedEntries` does the removing, for the photos the user approved.
 */
export async function planImageCleanup(): Promise<ImageCleanupPlan> {
  await bringEntriesUpToDate()
  return exclusive(async () => ({ ...(await planCleanup(dexieCleanup, store)), storageLabel: state.backendId ? state.label : null }))
}

/**
 * Remove the approved photos (hashes from `planImageCleanup`) from storage and from this device: only ones still used
 * by no live entry now (see storage/cleanup.ts). Syncs first and runs while no sync can, because it edits the list of
 * image paths known to be in storage. Can't be undone.
 */
export async function removeImagesOfDeletedEntries(approved: string[]): Promise<CleanupResult> {
  await bringEntriesUpToDate()
  const result = await exclusiveHere(async () => {
    const id = state.backendId
    const confirmed = new Set(id ? await getMeta<string[]>(imagesKey(id), []) : [])
    const r = await removeUnusedImages(dexieCleanup, store, new Set(approved), confirmed)
    if (id) await setMeta(imagesKey(id), [...r.confirmed])
    return r
  })
  void syncNow({ force: true }) // anything a sync asked for while this ran, and any photo that turned out to be in use again
  return result
}

/**
 * Storages this device synced with before, other than the one in use now: files of the journal can still be there. By the time
 * of the last sync, not only by the day files it left: there are none when every entry was deleted. The same module with
 * another account or folder counts as the one in use (docs/LIMITS-AND-IDEAS.md).
 */
async function usedBefore(): Promise<string[]> {
  const ids = new Set((await db.meta.where('key').startsWith(lastSyncKey('')).primaryKeys()).map((k) => String(k).slice(lastSyncKey('').length)))
  for (const k of await db.meta.where('key').startsWith(syncKey('')).primaryKeys()) {
    const id = String(k).slice(syncKey('').length)
    if (await syncedBefore(id)) ids.add(id)
  }
  return [...ids].filter((id) => id !== state.backendId && backendById(id)).sort()
}

/** The names of those storages, for the warning at "Delete permanently". */
export const storagesBefore = async (): Promise<string[]> => (await usedBefore()).map((id) => backendById(id)!.name)

export interface PurgeResult {
  erased: number // entries
  photosLeft: number // photos the storage did not let go of yet: every sync tries again
}

/**
 * "Delete permanently": erase these deleted entries for good, on this device and, at their next sync, on the others
 * (see lib/purge.ts). Order matters: the deletion is synced first (so the tombstone is in storage), then the entries' photos
 * are written down (afterwards nothing would name them), then the entries are scrubbed and their photos leave this device,
 * in one transaction, and last the photo files leave the storage. When that breaks off, every later sync goes on with it.
 * They are written down for the storages used before too: the first sync after connecting one again removes them there.
 * A photo another entry (live or still restorable) uses stays. Throws, erasing nothing, when the storage can't be reached.
 * Can't be undone (call only after the user confirmed).
 */
export async function purgeDeleted(ids: string[]): Promise<PurgeResult> {
  await bringEntriesUpToDate(true)
  const synced = !!state.backendId
  const result = await exclusiveHere(async (): Promise<PurgeResult> => {
    const from = store // read together: Stop can be pressed meanwhile
    const id = state.backendId
    const wanted = new Set(ids)
    const target = (await db.entries.toArray()).filter((e) => wanted.has(e.id) && e.deleted && !e.purged && !(synced && e.dirty))
    if (!target.length) return { erased: 0, photosLeft: 0 }
    const photos = await withEveryPhoto(target)
    for (const place of [...(id ? [id] : []), ...(await usedBefore())]) await noteErased(imagesFor(place).erase, photos)
    for (const e of target) dropEdit(e.id) // an unfinished edit holds the same text, and would keep its photos here
    const erased = await purgeLocal(target.map((e) => e.id), synced)
    if (!from || !id) return { erased, photosLeft: 0 }
    const images = imagesFor(id)
    const confirmed = new Set(await getMeta<string[]>(imagesKey(id), []))
    const r = await erasePhotos(images.erase, dexieLocal.snapshot, from, confirmed)
    await setMeta(imagesKey(id), [...r.confirmed])
    return { erased, photosLeft: r.report.left }
  })
  void syncNow({ force: true }) // lists them in purged.json
  return result
}

/** Originals on screen (the photo viewer), never dropped while shown. hash -> number of holders. */
const held = new Map<string, number>()
export function holdOriginal(hash: string): () => void {
  held.set(hash, (held.get(hash) ?? 0) + 1)
  return () => {
    const n = (held.get(hash) ?? 1) - 1
    if (n > 0) held.set(hash, n)
    else held.delete(hash)
  }
}

/** Each photo costs a request or two, and a sync waits for them; the rest is done after the next syncs. */
const TRIM_AT_ONCE = 50

/**
 * Keep local originals within the cache limit (the saved setting, 1 GB unless changed in Settings), but only while the
 * active storage is a separate copy that has confirmed them (never with "Files inside this browser", never without
 * storage). Storage is asked about each photo right before it is dropped; one that is gone there stays here and is sent
 * again soon (one that only an older version uses: when that version is brought back). `max`: how many to look at in one go, so a sync isn't held up. Never throws.
 */
async function trimOriginals(backendId: string, keep: ReadonlySet<string> = new Set(), max = TRIM_AT_ONCE) {
  const s = store
  if (!s || !supportsBlobs(s) || state.backendId !== backendId || backendById(backendId)?.insideBrowser) return
  let entries: Entry[] | null = null
  let confirmed: string[] = []
  let gone = false
  try {
    await evictOriginalsToLimit(async (hash, size) => {
      if (store !== s) throw new Error('the storage was changed meanwhile')
      if (!entries) {
        entries = await entriesWithOldPhotos()
        confirmed = await getMeta<string[]>(imagesKey(backendId), [])
      }
      const there = await isStored(s, entries, confirmed, hash, size)
      if (!there) gone = true
      return there
    }, new Set([...keep, ...held.keys()]), max)
    if (gone) {
      forceNext = true // the storage itself has nothing new to report, so the cheap check would skip it
      schedule(1500)
    }
  } catch (e) {
    console.warn('Could not trim cached photos:', e)
  }
}

/** Trim now, e.g. after the limit was lowered in Settings. Does nothing unless the limit applies (see `trimOriginals`). */
export async function applyOriginalsLimit(): Promise<void> {
  if (state.backendId) await trimOriginals(state.backendId, new Set(), Infinity)
}

/** Whether the cache limit does anything right now, for Settings. */
export function useOriginalsLimitMode() {
  const s = useStorage()
  return limitMode(s.backendId, !!(s.backendId && backendById(s.backendId)?.insideBrowser), s.status === 'needs-permission')
}

export type OriginalResult =
  | { kind: 'ok'; blob: Blob }
  | { kind: 'no-storage' } // no storage connected (or it can't hold images): nowhere to get it from
  | { kind: 'not-found' } // storage doesn't have it (yet)
  | { kind: 'error'; message: string }

const loading = new Map<string, Promise<OriginalResult>>()

/**
 * The full original of a photo, for the viewer: from this device, else downloaded from storage and kept (within the
 * cache limit). Also makes a missing thumbnail from it. One download per photo at a time.
 */
export function loadOriginal(ref: Pick<ImageRef, 'hash' | 'ext'>, day: string): Promise<OriginalResult> {
  const running = loading.get(ref.hash)
  if (running) return running
  const p = (async (): Promise<OriginalResult> => {
    const local = await db.blobs.get(ref.hash)
    if (local) {
      await touchOriginal(ref.hash)
      return { kind: 'ok', blob: local.blob }
    }
    const s = store
    const id = state.backendId
    if (!s || !id || !supportsBlobs(s)) return { kind: 'no-storage' }
    try {
      let blob = await fetchOriginal(s, ref, [day.slice(0, 4)])
      if (!blob) {
        // Another entry may use it in its own year, or it was left in the old year's folder when the entry was moved.
        blob = await fetchOriginal(s, ref, otherYears(await entriesWithOldPhotos(), ref.hash, day, new Date().getFullYear()))
      }
      if (!blob) return { kind: 'not-found' }
      const mime = typeForExt(ref.ext)?.mime ?? 'application/octet-stream'
      const kept = await saveFetchedOriginal(ref.hash, new Blob([blob], { type: mime }), mime)
      if (isDisplayable(ref) && !(await db.thumbs.get(ref.hash))) {
        const t = await makeThumbnail(kept)
        if (t) await db.thumbs.put({ hash: ref.hash, blob: t.thumb, w: t.w, h: t.h })
      }
      void trimOriginals(id, new Set([ref.hash])) // asks the storage, so the viewer doesn't wait for it
      return { kind: 'ok', blob: kept }
    } catch (e) {
      return { kind: 'error', message: describe(e) }
    }
  })().finally(() => loading.delete(ref.hash))
  loading.set(ref.hash, p)
  return p
}

/** Open the saved storage, without syncing. True when it is open. */
async function openStore(saved: SavedStorage, interactive: boolean): Promise<boolean> {
  const backend = backendById(saved.backendId)
  if (!backend) {
    set({ status: 'error', message: `Unknown storage “${saved.backendId}”` })
    return false
  }
  connectedAt = saved.connectedAt
  set({ backendId: backend.id })
  // Not awaited yet: asking for a folder's permission must follow the click right away.
  const known = getMeta<number | null>(lastSyncKey(backend.id), null).then((at) => {
    if (state.backendId === backend.id && state.lastSync === null) set({ lastSync: at })
  })
  const r = await backend.open(saved.config as never, interactive)
  await known
  if (state.backendId !== backend.id || connectedAt !== saved.connectedAt) return false // stopped, or another one chosen, meanwhile
  if (r.ok) {
    store = r.store
    bookmark = null
    set({ label: r.label, status: 'ok', message: null })
  } else {
    set({ label: backend.name, status: r.reason === 'needs-permission' ? 'needs-permission' : 'error', message: r.message ?? null })
  }
  return r.ok
}

async function openSaved(saved: SavedStorage, interactive: boolean) {
  if (await openStore(saved, interactive)) await syncNow()
}

let started = false
export async function initStorage() {
  if (started) return
  started = true
  void navigator.storage?.persist?.().catch(() => false) // ask the browser not to evict our data
  liveQuery(() => db.entries.where('dirty').equals(1).count()).subscribe({
    next: (n) => {
      set({ pending: n })
      if (n && store) schedule(1500)
    },
  })
  // Cheap when everything is saved (an index count); only then looks at which entries use the unsaved photos.
  liveQuery(async () => {
    const unsaved = await dexieImages.unsaved()
    return unsaved.length ? imagesWaiting(await db.entries.toArray(), new Set(unsaved)) : 0
  }).subscribe({ next: (n) => set({ imagesWaiting: n }) })
  const expire = () => void expireVersions().catch((e) => console.warn('Could not remove old versions:', e))
  expire()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') expire()
    if (document.visibilityState === 'visible') void pickUpOtherTab().then(() => syncNow())
    else void syncNow()
  }) // flush when hidden, pull when shown
  setInterval(() => void syncNow({ force: true }), 5 * 60_000) // pick up changes made by other apps; always a full look, a safety net behind the cheap checks
  if (await finishSignInReturn()) return set({ restored: true }) // the new storage is open and syncing already
  const saved = await getMeta<SavedStorage | null>('storage', null)
  if (saved) {
    const opening = openSaved(saved, false) // sets backendId before its first await
    set({ restored: true })
    await opening
  } else {
    set({ restored: true })
  }
}

/** The account a saved storage belongs to; null for a module without accounts, or when its id is not known. */
const accountOf = (s: { backendId: string; config: unknown }): string | null =>
  backendById(s.backendId)?.accountOf?.(s.config as never) ?? null

const hasAccounts = (backendId: string): boolean => !!backendById(backendId)?.accountOf

/** Copy what this device knows about one storage (its last sync, the start-overs it has seen) to another place. */
async function copyKnown(from: string, to: string) {
  for (const key of [lastSyncKey, seenKey, resetKey]) {
    const row = await db.meta.get(key(from))
    if (row) await setMeta(key(to), row.value)
    else await db.meta.delete(key(to))
  }
}

/**
 * Save another storage (or none) in place of the current one. The account of the one that goes is kept (only its id), so
 * a later sign-in is known to be the same account or a different one. So is what this device knows about that account, apart
 * from the others, for when it comes back after another one. The start-over markers it has seen (`reset:<id>`) go when the module
 * has accounts and this one is not known: they say nothing about another account. A folder can't be told from another one,
 * so there they stay, and the question says so (askStartedOver).
 */
async function replaceSaved(next: SavedStorage | null) {
  await db.transaction('rw', db.meta, db.entries, async () => {
    const old = await getMeta<SavedStorage | null>('storage', null)
    const account = old && accountOf(old)
    if (old && account) {
      await setMeta(accountKey(old.backendId), account)
      // Builds up to 26 did not keep the time of the last sync: it was at least as late as the newest entry sent.
      if ((await getMeta<number | null>(lastSyncKey(old.backendId), null)) === null && (await syncedBefore(old.backendId))) {
        const sent = (await db.entries.toArray()).filter((e) => !e.dirty)
        await setMeta(lastSyncKey(old.backendId), sent.reduce((t, e) => Math.max(t, e.updatedAt), 1))
      }
      // Without a finished sync there is nothing new to know: what was kept from an earlier time stays.
      if ((await getMeta<number | null>(lastSyncKey(old.backendId), null)) !== null) await copyKnown(old.backendId, accountPlace(old.backendId, account))
    } else if (old && hasAccounts(old.backendId)) await db.meta.delete(resetKey(old.backendId))
    if (next) await setMeta('storage', next)
    else await db.meta.delete('storage')
  })
}

/** Whether a finished sign-in is for the account this device last used there, or for another one. */
async function compareAccount(backendId: string, config: unknown): Promise<'same' | 'other' | 'unknown'> {
  const now = accountOf({ backendId, config })
  if (!now) return 'unknown'
  const saved = await getMeta<SavedStorage | null>('storage', null)
  const current = saved?.backendId === backendId ? accountOf(saved) : null
  const last = current ?? (await getMeta<string | null>(accountKey(backendId), null))
  return !last ? 'unknown' : last === now ? 'same' : 'other'
}

/**
 * Whether connecting this storage again, after Stop or after using another one, would erase entries here because the
 * journal was started over meanwhile: then the marker, to ask about first. Null when there is nothing to ask.
 * `place`: where what this device knows about it is kept (the module's id, or an `accountPlace`).
 */
async function startedOverMeanwhile(place: string, s: FileStore): Promise<ResetMarker | null> {
  const seen = await readSeen(place)
  if (seen === undefined) return null
  const marker = await readMarker(s)
  if (resetAction(seen, marker, true) !== 'clear') return null
  const unsent = await unsentTo(place)
  return (await db.entries.toArray()).some((e) => !e.deleted && !unsent(e)) ? marker : null
}

/**
 * Start using a storage that was just set up: save it, and compare everything afresh against it. Waits for a running
 * sync and lets none start until the switch is complete: a sync with the old storage that ended after this would save
 * its list of confirmed photos (and "saved there" marks) over the fresh start, and the new storage would never get them.
 *
 * `place`: it is the storage this device used before (signed in again, or the person said so), and what it knows about it is
 * kept there: which start-overs it has seen and when it last synced, so a start-over since is followed. Without it the device
 * is newly connected: it keeps its entries and only notes the marker.
 */
async function adopt(backendId: string, config: unknown, s: FileStore, label: string, place?: string) {
  await exclusive(async () => {
    const at = Date.now()
    await replaceSaved({ backendId, config, connectedAt: at })
    await setMeta(syncKey(backendId), emptySyncState()) // new location: compare everything afresh
    await forgetStoredPhotos(backendId) // ...and it doesn't have the photos yet
    const known = place !== undefined && (await readSeen(place)) !== undefined
    if (known && place !== backendId) await copyKnown(place, backendId)
    if (!known) await db.meta.bulkDelete([lastSyncKey(backendId), resetKey(backendId), missingKey(backendId)])
    const lastSync = await getMeta<number | null>(lastSyncKey(backendId), null)
    store = s
    bookmark = null
    connectedAt = at
    clearMissing() // that answer was about the old storage
    set({
      backendId, label, status: 'ok', message: null, lastSync, lastReport: null, imagesFailed: 0, imageError: null,
      signInError: null, clockOff: null,
    })
  })
  await syncNow()
}

/**
 * Choose a storage module (call from a click handler). A module that signs in on another site leaves the page here. When it was
 * started over since this device used it, that is asked about first, like after a sign-in; also when it is the one in use, which may
 * be chosen again before it heard of the start-over.
 */
export async function connect(backendId: string) {
  const backend = backendById(backendId)
  if (!backend) return
  try {
    const { config, store: s, label } = await backend.setup()
    const marker = await startedOverMeanwhile(backendId, s)
    if (marker) void askStartedOver({ backendId, config, store: s, label }, marker, backendId) // not awaited, like the ones below
    else await adopt(backendId, config, s, label)
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return // picker canceled
    set(failed(e))
  }
}

/**
 * If this page load is the return from a sign-in page (Dropbox), finish that setup. True when the new storage was
 * adopted; on failure the message is shown and the saved storage (if any) opens as usual. A sign-in with another account
 * than before, or one that would erase entries here (startedOverMeanwhile), is only adopted after the person says so;
 * until then the saved storage opens as usual too. Never throws.
 */
async function finishSignInReturn(): Promise<boolean> {
  try {
    const r = await resumeFromRedirect(location.href, metaPending, backendById)
    if (!r) return false
    history.replaceState(history.state, '', r.cleanUrl) // a reload must not try the same sign-in again
    if (!r.ok) {
      set({ signInError: r.message })
      return false
    }
    const account = await compareAccount(r.backendId, r.config)
    if (account === 'other') {
      void askOtherAccount(r) // not awaited: the app starts with the old storage while the question is open
      return false
    }
    // Signing in again to the storage in use asks nothing: that device goes on as if it had stayed signed in.
    const inUse = (await getMeta<SavedStorage | null>('storage', null))?.backendId === r.backendId
    const marker = account === 'same' && !inUse ? await startedOverMeanwhile(r.backendId, r.store) : null
    if (marker) {
      void askStartedOver(r, marker, r.backendId) // not awaited either
      return false
    }
    await adopt(r.backendId, r.config, r.store, r.label, account === 'same' ? r.backendId : undefined)
    return true
  } catch (e) {
    set({ signInError: describe(e) })
    return false
  }
}

interface SignedIn { backendId: string; config: unknown; store: FileStore; label: string }

/**
 * The sign-in was for another account: going on copies this whole journal there and merges it with what is there, so ask
 * first. The new sign-in is only in memory until a yes: Cancel, Back or closing the app drops it and changes nothing.
 * This device may have used that account earlier; when the journal there was started over since, that is the next question.
 */
async function askOtherAccount(r: SignedIn) {
  const name = backendById(r.backendId)?.name ?? r.label
  const yes = await confirmDialog(
    `This is a different ${name} account than the one this device used before.\n\n`
    + 'If you go on, your whole journal is copied to this account and merged with any journal already in it. '
    + 'From then on the two are one journal. Going back to the other account later does not separate them again: '
    + 'it takes this account’s entries along, and what was deleted here is deleted there too.\n\n'
    + `Nothing has been copied yet. If you meant the other account, press Cancel, switch accounts on ${name}’s website, and sign in here again.`,
    { confirmLabel: 'Use this account', danger: true },
  )
  if (!yes) return
  try {
    const account = accountOf(r)
    const place = account && accountPlace(r.backendId, account)
    const marker = place ? await startedOverMeanwhile(place, r.store) : null
    if (place && marker) await askStartedOver(r, marker, place)
    else await adopt(r.backendId, r.config, r.store, r.label)
  } catch (e) {
    set({ signInError: describe(e) })
  }
}

/**
 * The journal was started over while this device was not connected (after Stop, or with another storage). The person may
 * have stopped to keep this copy, so they choose. Like askOtherAccount: Cancel, Back or closing the app changes nothing.
 * `place`: where what this device knows about that storage is kept (see adopt).
 */
async function askStartedOver(r: SignedIn, marker: ResetMarker, place: string) {
  const accounts = hasAccounts(r.backendId)
  const name = (accounts && backendById(r.backendId)?.name) || r.label
  const answer = await choiceDialog(
    `The journal in ${name} was started over on another device (${new Date(marker.at).toLocaleString()}), and this device still has old entries.\n\n`
    + `“Clear this device” erases the old entries here, like on your other devices. Entries written or changed here since this device last synced with ${name} are kept and sent there.\n\n`
    + `“Keep everything” sends all entries on this device to ${name}, so the old journal comes back on your other devices too.\n\n`
    + (accounts ? '' : 'If this is not the folder this device used last, don’t choose “Clear this device”: it could erase entries that were never saved in this folder.\n\n')
    + 'Nothing has been sent or erased yet. Cancel leaves it that way.',
    { confirmLabel: 'Clear this device', otherLabel: 'Keep everything', danger: true },
  )
  if (!answer) return
  try {
    await adopt(r.backendId, r.config, r.store, r.label, answer === 'main' ? place : undefined) // 'other': as if newly connected
  } catch (e) {
    set(accounts ? { signInError: describe(e) } : failed(e))
  }
}

/**
 * When this window comes back into view: if another tab (or, on Android, the browser tab a sign-in returned to) chose
 * a storage or pressed Stop meanwhile, do the same here. Everything else was already done by that tab, in the shared
 * database. A window with a storage open also looks before each sync (syncNow).
 */
async function pickUpOtherTab() {
  try {
    if (!(await changedElsewhere())) return
    while (running) await running
    if (!(await changedElsewhere())) return // this window's own change, or a sync followed it already
    await followOtherWindow()
    await syncNow()
  } catch (e) {
    console.warn('Could not check for storage chosen in another tab:', e)
  }
}

/** Re-grant access after a restart (call from a click handler). A sign-in module signs in again instead. */
export async function reconnect() {
  const saved = await getMeta<SavedStorage | null>('storage', null)
  if (!saved) return
  if (backendById(saved.backendId)?.resumeSetup) return connect(saved.backendId)
  await openSaved(saved, true)
}

/** Hide the "sign-in could not be finished" message. */
export function dismissSignInError() {
  set({ signInError: null })
}

/** The state without a storage. */
const OFF: Partial<StorageState> = {
  backendId: null, label: null, status: 'off', message: null, lastSync: null, lastReport: null, imagesFailed: 0, imageError: null,
  activity: null, clockOff: null,
}

/** From here on this window sends nothing to the storage it had open. */
function letGoOfStore() {
  store = null
  bookmark = null
  connectedAt = undefined
  clearTimeout(timer)
  clearMissing()
}

export async function disconnect() {
  letGoOfStore()
  await replaceSaved(null)
  set(OFF)
}

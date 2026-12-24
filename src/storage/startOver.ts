import { parsePurged, purgedJson } from '../lib/purge'
import { PURGED_PATH } from './sync'
import type { FileStore } from './types'

/*
 * "Start over": erase the whole journal, on this device and in the storage, and make the other devices erase their
 * copy too (otherwise their next sync would upload it all again).
 *
 * The device that starts over leaves a note, empties the storage (FileStore.removeAll), writes a marker file with a new id and
 * takes the note away. The note tells a device that syncs in between why its files are gone, so it waits instead of sending
 * them again (`waitForStartOver` in manager.ts). It lies outside the folders that are emptied.
 * Every device remembers, per storage module, the marker ids it has already acted on (`resetKey`). On each sync:
 * - a marker this device hasn't seen, while it had seen another one or none ("none") → this device clears its own
 *   copy first, then syncs (so it gets only what was written after the start-over). Live entries that the storage never
 *   got are kept and sent, because this device has the only copy (`unsentTo` in manager.ts);
 * - nothing remembered yet: if it had synced with this storage before (it ran an older app version until now) and
 *   there is a marker → it clears too; if it just connected → it only remembers the current marker. Connecting a
 *   device keeps its entries and uploads them, as always.
 * An old marker can come back, when files are restored in Dropbox. It must not count as a new start-over, so a device never
 * forgets an id, and each marker names the earlier ones (`before`) for devices that joined later.
 * Signing in again to the same account is not "just connected": what was remembered stays (`adopt` in manager.ts). After
 * Stop or another storage in between, the person is asked before anything is cleared (`askStartedOver`).
 * A device still RUNNING an older version knows nothing about the marker and uploads its copy again; nothing here can
 * stop that, so every device must have this version before anyone starts over.
 * The marker is not a diary file (list() never returns it), so the sync engine ignores it.
 */

export const RESET_PATH = '.meta/reset.json'

/** "A device is emptying this storage": `{ id }`, the id its marker will get. Not a diary file either. */
export const NOTE_PATH = 'starting-over.json'

/**
 * How long a device believes one and the same note, from when it first saw it, by its own clock. After that the device
 * that wrote it probably broke off, and everything goes on as if there were no note.
 */
export const NOTE_WAIT = 10 * 60_000

/** Another device is emptying the storage: this sync must not send anything. */
export class StartingOverError extends Error {
  constructor() {
    super('Another device is erasing the journal. This device waits before it syncs. What you write is saved here. If the other device doesn’t finish, syncing starts again by itself.')
    this.name = 'StartingOverError'
  }
}

/** The journal was started over after this sync began: it must begin again, and follow the marker. */
export class StartedOverError extends Error {}

export interface ResetMarker {
  id: string
  at: number // when the journal was started over (ms, the starting device's clock)
  before?: string[] // the ids of earlier start-overs (build 30 on)
}

/** What a device remembers: the marker ids it has acted on ("none" = there was no marker), or undefined: nothing yet. */
export type SeenMarkers = string[] | undefined

/** Meta key: the last marker id this device has acted on for this storage module. All of them: `seenKey` in manager.ts. */
export const resetKey = (backendId: string) => `reset:${backendId}`
export const NO_MARKER = 'none'

export async function readMarker(store: FileStore): Promise<ResetMarker | null> {
  const text = await store.read(RESET_PATH)
  if (!text) return null
  try {
    const m = JSON.parse(text) as Partial<ResetMarker>
    if (typeof m.id !== 'string' || !m.id || typeof m.at !== 'number') return null
    const before = Array.isArray(m.before) ? m.before.filter((b) => typeof b === 'string' && b) : []
    return { id: m.id, at: m.at, ...(before.length && { before }) }
  } catch {
    return null // not ours or damaged: ignore it rather than erase anything
  }
}

/** The id in the note, or null when there is none (a damaged one counts as none). */
export async function readNote(store: FileStore): Promise<string | null> {
  const text = await store.read(NOTE_PATH)
  if (!text) return null
  try {
    const id = (JSON.parse(text) as { id?: unknown } | null)?.id
    return typeof id === 'string' && id ? id : null
  } catch {
    return null
  }
}

/** Take the note away. When that fails it does no harm: it is ignored once its marker is there, or after NOTE_WAIT. */
export async function removeNote(store: FileStore): Promise<void> {
  await store.remove(NOTE_PATH).catch((e) => console.warn('Could not remove the start-over note:', e))
}

export type ResetAction = 'none' | 'remember' | 'clear'

/**
 * What a sync should do about the marker, given what this device remembers (undefined = nothing yet) and whether it
 * has synced with this storage before (its sync state lists files).
 * Nothing remembered + synced before = a device that was already using this storage when it got this app version: if
 * there is a marker, the journal was started over while it ran an older version, so it clears too (2026-11-12: a phone
 * in exactly this state uploaded its old copy again). Nothing remembered + never synced = it just connected: it keeps
 * its entries and only remembers the marker.
 */
export function resetAction(seen: SeenMarkers, marker: ResetMarker | null, syncedBefore: boolean): ResetAction {
  if (seen === undefined) return marker && syncedBefore ? 'clear' : 'remember'
  if (!marker) return 'none' // no marker (or it was removed by hand): nothing to act on
  return seen.includes(marker.id) ? 'none' : 'clear'
}

/** What to remember after acting on this marker (null: there was none). */
export const seenAfter = (seen: SeenMarkers, marker: ResetMarker | null): string[] =>
  [...new Set([...(seen ?? []), marker?.id ?? NO_MARKER, ...(marker?.before ?? [])])]

/**
 * Empty the storage and leave a new marker. Throws (changing nothing) if the module can't empty its storage. The marker
 * is written after that, so a failure part-way leaves no marker and other devices keep their copies. The note goes first and
 * is taken away last: whoever finds files gone finds the note or the marker, if it looks for them in that order. `seen`: what this device
 * remembers; those ids and the ones in storage are named in the new marker.
 * The list of entries erased for good (ids only) goes back right after the emptying, with those this device knows (`erased`): else
 * an old file that is put back later would bring them back.
 */
export async function eraseStorage(store: FileStore, id: string, now = Date.now(), seen?: SeenMarkers, erased: readonly string[] = []): Promise<ResetMarker> {
  if (!store.removeAll) throw new Error('This storage can’t be emptied by the app. Delete its files yourself, then try again.')
  const old = await readMarker(store)
  const before = [...new Set([...(old ? [old.id, ...(old.before ?? [])] : []), ...(seen ?? [])])].filter((b) => b !== NO_MARKER)
  const marker: ResetMarker = { id, at: now, ...(before.length && { before }) }
  try {
    await store.write(NOTE_PATH, JSON.stringify({ id }))
    const ids = [...new Set([...parsePurged(await store.read(PURGED_PATH)), ...erased])].sort()
    await store.removeAll()
    if (ids.length) await store.write(PURGED_PATH, purgedJson(ids))
    await store.write(RESET_PATH, JSON.stringify(marker))
  } finally {
    await removeNote(store)
  }
  return marker
}

export const newResetId = () => `${Date.now().toString(36)}-${crypto.getRandomValues(new Uint32Array(2)).join('')}`

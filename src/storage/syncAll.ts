import { type ImageLocal, type PullReport, type PushReport, pullImages, pushImages } from './attachments'
import { parsePurged } from '../lib/purge'
import { RequestTimeoutError } from './backends/timeout'
import { type EraseReport, erasePhotos, noteErased } from './cleanup'
import { PURGED_PATH, syncOnce } from './sync'
import { type BlobStore, type FileStore, type LocalStore, type SyncReport, type SyncState, supportsBlobs } from './types'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * One full sync run: text sync → push images → remove erased photos → pull images. Each image pass has its own error handling.
 * - The text goes first: a photo can take minutes on a slow connection, and the app is often closed before that. So another
 *   device can see an entry before its photo is in storage ("Not synced yet").
 * - `onText` is called (and awaited) as soon as the text sync worked, to save its state: the app may be closed during the photos.
 * - Thumbnails are pulled after the text sync, so entries that just arrived get theirs in the same run.
 * - An image failure never fails the run; it is reported in `images`/`pulled` instead.
 * - A text sync failure still throws, exactly as syncOnce does (and the pull pass is skipped). The photos are sent first all
 *   the same, so a day file that keeps failing does not strand them; not when the storage stopped answering.
 * - `onTextEnd` is called after the text sync, whether it worked or not, and before any photo: from there on another window
 *   may sync its text (turns.ts).
 * - When a day file had vanished from storage, the photos may have too: everything known about them is forgotten before
 *   the day file is written back (afterwards nothing would show that something was lost), so all are looked for again.
 * - `beforeWriteBack` is called (and awaited) before that. If it throws, nothing is sent, no photos either: the files are gone
 *   because the journal is being started over (manager.ts `waitForStartOver`).
 * - Photos of entries erased for good on another device are not pushed, and what was there already is removed after the
 *   text sync (cleanup.ts `erasePhotos`). So is what an erase on this device could not remove yet.
 */
export async function syncAll(
  local: LocalStore,
  images: ImageLocal,
  store: FileStore,
  prev: SyncState,
  confirmed: ReadonlySet<string>,
  onProgress?: (text: string) => void,
  onText?: (state: SyncState) => Promise<void>,
  beforeWriteBack?: () => Promise<void>,
  onTextEnd?: () => Promise<void>,
): Promise<{
  state: SyncState
  report: SyncReport
  images: PushReport | null
  pulled: PullReport | null
  erased: EraseReport
  confirmed: Set<string>
}> {
  let pulled: PullReport | null = null
  let nextConfirmed = new Set(confirmed)
  const blobs = supportsBlobs(store)
  const push = async (s: BlobStore): Promise<PushReport> => {
    try {
      onProgress?.('Checking photos')
      const r = await pushImages(images, s, nextConfirmed, onProgress, async () => new Set(parsePurged(await s.read(PURGED_PATH))))
      nextConfirmed = r.confirmed
      return r.report
    } catch (e) {
      return { written: 0, pending: 0, errors: [message(e)] }
    }
  }
  let stopped = false
  const onLostDay = async () => {
    stopped = true
    await beforeWriteBack?.()
    stopped = false
    nextConfirmed = new Set()
    if (!blobs) return
    try {
      await images.forgetStored()
    } catch (e) {
      console.warn('Could not mark the photos to be checked again:', e) // the text goes on; the photos are still checked below
    }
  }
  onProgress?.('Saving entries')
  let text: Awaited<ReturnType<typeof syncOnce>>
  try {
    text = await syncOnce(local, store, prev, onLostDay, (entries) => noteErased(images.erase, entries))
  } catch (e) {
    await onTextEnd?.()
    if (blobs && !stopped && !(e instanceof RequestTimeoutError)) await push(store)
    throw e
  }
  const { state, report } = text
  await onText?.(state)
  await onTextEnd?.()
  const imageReport = blobs ? await push(store) : null
  let erased: EraseReport = { removed: 0, left: 0, errors: [] }
  try {
    const r = await erasePhotos(images.erase, () => local.snapshot(), store, nextConfirmed)
    erased = r.report
    nextConfirmed = r.confirmed
  } catch (e) {
    erased.errors.push(message(e))
  }
  if (blobs) {
    try {
      onProgress?.('Checking thumbnails')
      const r = await pullImages(images, store, nextConfirmed)
      pulled = r.report
      nextConfirmed = r.confirmed
    } catch (e) {
      pulled = { fetched: 0, rebuilt: 0, missing: [], failed: 0, errors: [message(e)] }
    }
  }
  return { state, report, images: imageReport, pulled, erased, confirmed: nextConfirmed }
}

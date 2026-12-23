import { type ImageLocal, type PullReport, type PushReport, pullImages, pushImages } from './attachments'
import { syncOnce } from './sync'
import { type BlobStore, type FileStore,type LocalStore, type SyncReport, type SyncState, supportsBlobs } from './types'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * One full sync run: push images → text sync → pull images. Each image pass has its own error handling.
 * - Originals are written before the day files that refer to them.
 * - Thumbnails are pulled after the text sync, so entries that just arrived get theirs in the same run.
 * - An image failure never blocks the text sync and never makes it fail; it is reported in `images`/`pulled` instead.
 * - A text sync failure still throws, exactly as syncOnce does (and the pull pass is skipped).
 * - When a day file had vanished from storage, the photos may have too: everything known about them is forgotten before
 *   the day file is written back (afterwards nothing would show that something was lost), and they are pushed again.
 */
export async function syncAll(
  local: LocalStore,
  images: ImageLocal,
  store: FileStore,
  prev: SyncState,
  confirmed: ReadonlySet<string>,
  onProgress?: (text: string) => void,
): Promise<{
  state: SyncState
  report: SyncReport
  images: PushReport | null
  pulled: PullReport | null
  confirmed: Set<string>
}> {
  let imageReport: PushReport | null = null
  let pulled: PullReport | null = null
  let nextConfirmed = new Set(confirmed)
  const blobs = supportsBlobs(store)
  const push = async (s: BlobStore) => {
    const before: number = imageReport?.written ?? 0
    try {
      onProgress?.('Checking photos')
      const r = await pushImages(images, s, nextConfirmed, onProgress)
      imageReport = { ...r.report, written: before + r.report.written }
      nextConfirmed = r.confirmed
    } catch (e) {
      imageReport = { written: before, pending: 0, errors: [message(e)] }
    }
  }
  if (blobs) await push(store)
  onProgress?.('Saving entries')
  let lostDay = false
  const { state, report } = await syncOnce(local, store, prev, async () => {
    lostDay = true
    if (!blobs) return
    try {
      await images.forgetStored()
    } catch (e) {
      console.warn('Could not mark the photos to be checked again:', e) // the text goes on; the photos are still checked below
    }
  })
  if (blobs && lostDay) {
    nextConfirmed = new Set()
    if (!(imageReport as PushReport | null)?.stalled) await push(store) // a stalled connection: the next sync does it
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
  return { state, report, images: imageReport, pulled, confirmed: nextConfirmed }
}

/*
 * Turns between the windows of one device (a browser tab and the installed app, say). They share one database and one saved
 * sync state, so two of them syncing at once can each write a day file without the other's entry, and that state then says
 * the file is up to date: the entry would never get there. Two devices don't have this problem, each has a state of its own.
 *
 * Two Web Locks, always taken in this order (or two windows could wait for each other for ever):
 *
 * - PHOTOS: a whole sync, photos included, and every job that no sync may run beside. Can take minutes.
 * - TEXT: only while the entries are compared and written. A window that can't have PHOTOS does just this part, so what is
 *   written there doesn't wait for the other window's photos.
 *
 * The browser lets go of a lock when its window closes. Without Web Locks everything goes ahead as if alone.
 */

const PHOTOS = 'interstitial-diary:photos'
const TEXT = 'interstitial-diary:text'

/** Lets go of the lock; resolves when others can have it. Calling it again does nothing. */
type Release = () => Promise<void>

/** Waits for the lock; with `ifFree` it doesn't wait, and gives null when another window has it. */
function take(name: string, ifFree = false): Promise<Release | null> {
  if (typeof navigator === 'undefined' || !navigator.locks) return Promise.resolve(async () => {})
  return new Promise((resolve, reject) => {
    const ended: Promise<void> = navigator.locks.request(name, { ifAvailable: ifFree }, (lock) => {
      if (!lock) return resolve(null)
      return new Promise<void>((letGo) => {
        resolve(() => { letGo(); return ended })
      })
    })
    ended.catch(reject)
  })
}

export interface Turn {
  /** False: another window is busy with photos or a job, so only the text may be synced now. */
  whole: boolean
  /** The text is done: another window may sync its text while this one goes on with the photos. */
  textDone: Release
  end: Release
}

/** Wait for this window's turn. `whole`: also wait for the other window's photos, however long they take. */
export async function takeTurn(whole: boolean): Promise<Turn> {
  const photos = await take(PHOTOS, !whole)
  try {
    const textDone = (await take(TEXT))!
    return { whole: !!photos, textDone, end: async () => { await textDone(); await photos?.() } }
  } catch (e) {
    await photos?.()
    throw e
  }
}

/** Resolves when no other window is busy with photos or a job. */
export async function othersDone(): Promise<void> {
  await (await take(PHOTOS))!()
}

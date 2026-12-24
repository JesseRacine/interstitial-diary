import { type Entry, type ImageRef, sameImages } from './entry'

/*
 * Unfinished edits of existing entries and notes: what is in an edit box, kept as it changes, so it survives the box
 * leaving the screen (Settings, a tab, a search, scrolling away, the entry being deleted on another device) and, in
 * localStorage, a restart. On this device only: it never syncs. One edit per entry. The unsaved NEW entry is in draft.ts.
 *
 * Pressing Edit again goes on with the kept edit, from the version it started from (`base`), so saveEdit still notices a
 * version that arrived since. Edits whose box is not on screen are "waiting": UnfinishedEdits.tsx lists them.
 * A new note that was not saved yet is kept here too, under an id of its own (newNotes.ts). So is writing that was saved here
 * but never sent, when its entry was erased for good on another device (keepErased): the person says what happens to it.
 */

/** The version of the entry that an edit started from. */
export type EditBase = Pick<Entry, 'id' | 'text' | 'images' | 'createdAt'>

export interface OpenEdit {
  base: EditBase
  text: string // the entry's whole text; for a note with its `=@name` marker
  photos: ImageRef[]
  time: number | null // the picked time, null when it was not changed
}

const KEY = 'openEdits'

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const size = (v: unknown) => (typeof v === 'number' && v >= 0 ? v : 0)

/** Photo references read from localStorage; anything that is not one is left out. */
export function parsePhotos(v: unknown): ImageRef[] {
  if (!Array.isArray(v)) return []
  return (v as (Partial<ImageRef> | null)[]).flatMap((p) =>
    p && /^[0-9a-f]{8,64}$/.test(str(p.hash)) && /^[a-z0-9]{1,5}$/.test(str(p.ext))
      ? [{ hash: p.hash!, ext: p.ext!, w: size(p.w), h: size(p.h) }]
      : [])
}

type Edits = Map<string, OpenEdit> // by entry id

/** What was saved. Anything that is not what this app writes is left out. */
function load(): Edits {
  const out: Edits = new Map()
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    if (!Array.isArray(list)) return out
    for (const e of list as (Partial<OpenEdit> | null)[]) {
      const b = e?.base
      if (!e || !b || !str(b.id) || typeof b.text !== 'string' || typeof b.createdAt !== 'number' || typeof e.text !== 'string') continue
      out.set(b.id, {
        base: { id: b.id, text: b.text, createdAt: b.createdAt, images: parsePhotos(b.images) },
        text: e.text,
        photos: parsePhotos(e.photos),
        time: typeof e.time === 'number' ? e.time : null,
      })
    }
  } catch { /* blocked, or damaged */ }
  return out
}

let memory: Edits | null = null // this window's copy
let unsaved = false // the last save failed (localStorage blocked or full): only `memory` is right
const current = (): Edits => (memory ??= load())

const onScreen = new Set<string>() // entries whose edit box is open
let waiting: OpenEdit[] | null = null
const listeners = new Set<() => void>()

function changed(): void {
  const next = [...current().values()].filter((e) => !onScreen.has(e.base.id))
  // The same list object while nothing in it changed: typing in an open box must not redraw the notice.
  if (JSON.stringify(next) !== JSON.stringify(waiting)) waiting = next
  listeners.forEach((l) => l())
}

/** Change the edits, starting from the saved copy, so another window's edits stay. */
function change(fn: (edits: Edits) => void): void {
  const next = new Map(unsaved ? current() : load())
  fn(next)
  memory = next
  try {
    if (next.size) localStorage.setItem(KEY, JSON.stringify([...next.values()]))
    else localStorage.removeItem(KEY)
    unsaved = false
  } catch {
    unsaved = true // kept while the app is open
  }
  changed()
}

// Another window changed the saved copy: show the same here. Not when this window has edits that could not be saved.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if ((e.key !== KEY && e.key !== null) || unsaved) return
    memory = load()
    changed()
  })
}

/** For `useSyncExternalStore`, with `hasEdit` or `waitingEdits`. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const readEdit = (id: string): OpenEdit | null => current().get(id) ?? null
export const hasEdit = (id: string): boolean => current().has(id)

/** Every edit, also one whose box is on screen. */
export const allEdits = (): OpenEdit[] => [...current().values()]

/** The edits whose box is not on screen. The same array until one of them changes. */
export function waitingEdits(): OpenEdit[] {
  return (waiting ??= [...current().values()].filter((e) => !onScreen.has(e.base.id)))
}

/** Keep what is in an edit box now. A box that says the same as its base has nothing to lose and is forgotten. */
export function keepEdit({ base, text, photos, time }: OpenEdit): void {
  const nothingNew = text.trim() === base.text.trim() && sameImages({ images: photos }, base) && (time === null || time === base.createdAt)
  if (nothingNew) return dropEdit(base.id)
  const edit: OpenEdit = { base: { id: base.id, text: base.text, createdAt: base.createdAt, images: base.images ?? [] }, text, photos, time }
  if (JSON.stringify(edit) === JSON.stringify(readEdit(base.id))) return
  change((edits) => { edits.set(base.id, edit) })
}

/** Forget an edit: saved, canceled or discarded. */
export function dropEdit(id: string): void {
  if (current().has(id) || load().has(id)) change((edits) => { edits.delete(id) })
}

const ERASED = 'erased:'

/** Whether this is unsent writing of an entry that was erased for good elsewhere, not an edit box. */
export const isErased = ({ base }: { base: EditBase }): boolean => base.id.startsWith(ERASED)

/**
 * This entry has changes that were never sent, and another device erased it for good: keep the text and photo references
 * until the person saves them as a new entry or erases them. Not when an unfinished edit of the entry already holds it all.
 */
export function keepErased(e: Entry): void {
  const text = e.text.trim()
  if (!text) return
  const holdsAll = (x: OpenEdit | undefined) =>
    !!x && x.text.includes(text) && (e.images ?? []).every((i) => x.photos.some((p) => p.hash === i.hash))
  if (holdsAll(current().get(e.id)) || holdsAll(load().get(e.id))) return
  keepEdit({ base: { id: ERASED + e.id, text: '', createdAt: e.createdAt }, text: e.text, photos: e.images ?? [], time: null })
}

/** Photos that were still being prepared when their edit box left the screen. */
export function addLatePhotos(base: EditBase, photos: ImageRef[]): void {
  const edit = readEdit(base.id) ?? { base, text: base.text, photos: base.images ?? [], time: null }
  const extra = photos.filter((p) => !edit.photos.some((q) => q.hash === p.hash))
  if (extra.length) keepEdit({ ...edit, photos: [...edit.photos, ...extra] })
}

/** The edit box of this entry is on screen. Returns the function to call when it no longer is. */
export function markOpen(id: string): () => void {
  onScreen.add(id)
  changed()
  return () => {
    onScreen.delete(id)
    changed()
  }
}

/** The photos that unfinished edits use, in this window or in the saved copy (see draftPhotoHashes in draft.ts). */
export function editPhotoHashes(): string[] {
  return [...current().values(), ...load().values()].flatMap((e) => e.photos.map((p) => p.hash))
}

/** Forget every edit ("Start over"). */
export function clearEdits(): void {
  change((edits) => { edits.clear() })
}

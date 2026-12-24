import type { ImageRef } from './entry'
import { clearEdits, editPhotoHashes, parsePhotos } from './openEdits'

/*
 * The unsaved new entry: what is in the entry box (components/Capture.tsx) and its photos. Kept here so it survives the
 * box leaving the screen (Settings, a tab, search), and in localStorage so it survives a restart. On this device only: it
 * never syncs. The photos' bytes are already in the database (lib/attach.ts); here are only their references.
 *
 * Each window works on its own copy, read once when it opens; the last one to change writes the saved copy.
 */

export type CaptureMode = 'entry' | 'track' | 'note'

export interface Draft {
  mode: CaptureMode
  text: string
  name: string // the Track form's name
  who: string // the Note form's "Note about"
  day: string | null // catch-up: the picked past day (null = today)
  time: string // catch-up: "HH:MM"
  exact: number | null // catch-up: the guessed time to the millisecond (see Capture.tsx)
  photos: ImageRef[]
}

export const EMPTY_DRAFT: Draft = { mode: 'entry', text: '', name: '', who: '', day: null, time: '', exact: null, photos: [] }

const KEY = 'entryDraft'

/** Whether there is anything to lose. A picked day alone is not: reopening then starts on Today. */
const hasContent = (d: Draft) =>
  !!d.text.trim() || d.photos.length > 0 || (d.mode === 'track' && !!d.name.trim()) || (d.mode === 'note' && !!d.who.trim())

const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** What was saved, or an empty draft. Anything that is not what this app writes is left out. */
function load(): Draft {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null
    if (!v || typeof v !== 'object') return EMPTY_DRAFT
    const day = /^\d{4}-\d{2}-\d{2}$/.test(str(v.day)) ? str(v.day) : null
    return {
      mode: v.mode === 'track' || v.mode === 'note' ? v.mode : 'entry',
      text: str(v.text),
      name: str(v.name),
      who: str(v.who),
      day,
      time: day ? str(v.time) : '',
      exact: day && typeof v.exact === 'number' ? v.exact : null,
      photos: parsePhotos(v.photos),
    }
  } catch {
    return EMPTY_DRAFT // blocked, or damaged
  }
}

let current: Draft | null = null // this window's copy; also what is left when localStorage is blocked or full
const now = () => (current ??= load())

// Whether what is in the box is also in localStorage. false: it lasts only while the app stays open, and the box says so.
let kept = true
const keptListeners = new Set<() => void>()
function setKept(value: boolean) {
  if (kept === value) return
  kept = value
  keptListeners.forEach((l) => l())
}
/** false while the unsaved entry could not be written down (localStorage full or blocked): closing the app would lose it. */
export const draftKept = (): boolean => kept
/** Told when draftKept changes. Returns how to stop. */
export function onDraftKept(listener: () => void): () => void {
  keptListeners.add(listener)
  return () => { keptListeners.delete(listener) }
}

/** The draft to put in the box. */
export function readDraft(): Draft {
  const d = now()
  return hasContent(d) ? d : EMPTY_DRAFT
}

/** Change parts of the draft and save it (or remove the saved copy when nothing is left to lose). */
export function writeDraft(patch: Partial<Draft>): void {
  const before = now()
  const next = { ...before, ...patch }
  if (JSON.stringify(next) === JSON.stringify(before)) return // nothing new: leave another window's draft alone
  current = next
  try {
    if (hasContent(next)) localStorage.setItem(KEY, JSON.stringify(next))
    else if (hasContent(before)) localStorage.removeItem(KEY)
    setKept(true)
  } catch {
    setKept(!hasContent(next)) // blocked or full: kept while the app is open, and the box says so
  }
}

/**
 * The photos that the unsaved entry and unfinished edits (openEdits.ts) use, in this window or in the saved copy: they
 * must not be deleted as unused.
 */
export function draftPhotoHashes(): Set<string> {
  return new Set([...[...now().photos, ...load().photos].map((p) => p.hash), ...editPhotoHashes()])
}

const cleared = new Set<() => void>()

/** Forget the draft and the unfinished edits ("Start over"). */
export function clearDraft(): void {
  clearEdits()
  current = EMPTY_DRAFT
  try { localStorage.removeItem(KEY) } catch { /* blocked: nothing was saved */ }
  setKept(true)
  cleared.forEach((l) => l())
}

/** Told after clearDraft, for the photo list that App holds. Returns how to stop. */
export function onDraftCleared(listener: () => void): () => void {
  cleared.add(listener)
  return () => { cleared.delete(listener) }
}

/** Text shared from another app goes below what was already in the box. */
export function withShared(text: string, shared: string): string {
  if (!shared) return text
  return text.trim() ? `${text.trimEnd()}\n${shared}` : shared
}

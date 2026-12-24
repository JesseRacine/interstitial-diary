import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { GONE, deleteEntry, saveEdit } from '../lib/db'
import { clockLabel } from '../lib/clock'
import { alertDialog, confirmDialog } from '../lib/dialog'
import { failureText } from '../lib/failure'
import { type Entry, dayKey, entryImages, formatGap, sameImages, shortDayLabel } from '../lib/entry'
import { fromDateTimeInput, isAllowedTime, retimedCreatedAt, toDateTimeInput } from '../lib/retime'
import { AttachButton, DraftChips } from './DraftImages'
import { EntryImages } from './EntryImages'
import { useOpenEvent, useOpenTracking } from './eventNav'
import { useAutoGrow, useCoarsePointer } from '../lib/hooks'
import { isNote } from '../lib/notes'
import { type EditBase, addLatePhotos, dropEdit, hasEdit, keepEdit, markOpen, readEdit, subscribe } from '../lib/openEdits'
import { NewerVersion } from './NewerVersion'
import { OldVersionsOf } from './OldVersions'
import { useHasOldVersion } from './oldVersionsContext'
import { EntryText } from './text'
import { useDraftImages, useImageInput } from './useDraftImages'

export function EntryItem({ entry, gapMinutes, showDate, terms, highlighted, bubble, onTag, onOpenDay, onOpenImage }: {
  entry: Entry
  gapMinutes?: number | null
  showDate?: boolean
  terms?: string[]
  highlighted?: boolean
  /** Chat-bubble look: text first, small time and actions underneath. */
  bubble?: boolean
  onTag: (tag: string) => void
  onOpenDay?: (e: Entry) => void
  onOpenImage?: (e: Entry, index: number) => void
}) {
  const openEvent = useOpenEvent()
  const openTracking = useOpenTracking()
  const coarse = useCoarsePointer()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(entry.text)
  const editRef = useRef<HTMLTextAreaElement>(null)
  // The edit box is large (index.css) and grows with the text, wrapped lines included. The key changes when editing
  // starts, so the box is measured as soon as it appears.
  useAutoGrow(editRef, `${editing}:${draft}`)
  // The entry as it was when Edit was pressed (`entry` follows every sync), and the newer version that stopped a save.
  const [base, setBase] = useState<EditBase>(entry)
  const photos = useDraftImages(entryImages(entry), undefined, (refs) => { if (editing) addLatePhotos(base, refs) })
  const input = useImageInput(photos)
  const images = entryImages(entry)
  const unfinished = useSyncExternalStore(subscribe, () => hasEdit(entry.id)) // kept in openEdits.ts
  const [newer, setNewer] = useState<Entry | null>(null)
  const hasOld = useHasOldVersion(entry.id)
  const [showOld, setShowOld] = useState(false)
  const [when, setWhen] = useState(() => toDateTimeInput(entry.createdAt))
  const [clock, setClock] = useState(0) // "now" as of the last time the field changed (the time check must not read the clock while rendering)
  const picked = fromDateTimeInput(when)
  const newCreatedAt = retimedCreatedAt(base.createdAt, picked)
  const whenError = Number.isNaN(picked)
    ? 'Pick a date and a time'
    : newCreatedAt !== base.createdAt && !isAllowedTime(newCreatedAt, clock)
      ? 'That time is in the future'
      : null
  const movesTo = !whenError && dayKey(newCreatedAt) !== dayKey(base.createdAt) ? shortDayLabel(dayKey(newCreatedAt)) : null

  /** Opens the box, with the unfinished edit of this entry when there is one. */
  const startEdit = () => {
    const kept = readEdit(entry.id)
    const from = kept?.base ?? entry
    setBase(from)
    setNewer(null)
    setDraft(kept?.text ?? entry.text)
    setWhen(toDateTimeInput(kept?.time ?? from.createdAt))
    setClock(Date.now())
    photos.reset(kept?.photos ?? images)
    setEditing(true)
  }
  /** Closes the box for good: saved or canceled, so nothing is kept. */
  const endEdit = () => {
    dropEdit(entry.id)
    setEditing(false)
  }
  useEffect(() => (editing ? markOpen(entry.id) : undefined), [editing, entry.id])
  const time = Number.isNaN(newCreatedAt) || newCreatedAt === base.createdAt ? null : newCreatedAt
  useEffect(() => {
    if (editing) keepEdit({ base, text: draft, photos: photos.images.flatMap((i) => (i.ref ? [i.ref] : [])), time })
  }, [editing, base, draft, photos.images, time])
  const canSave = !photos.busy && !!draft.trim() && !whenError
  /** `over`: the version this may replace. A version the person has not seen stops the save and is shown. */
  const save = async (over: EditBase) => {
    if (!canSave) return
    let stoppedBy: Awaited<ReturnType<typeof saveEdit>>
    try {
      stoppedBy = await saveEdit(over, { text: draft, images: photos.refs, time: picked })
    } catch (e) {
      void alertDialog(failureText(e, 'Not saved') + ' Your changes are still in the box.') // the edit stays open, and is kept (openEdits.ts)
      return
    }
    if (stoppedBy === null) endEdit()
    else if (stoppedBy === GONE) setEditing(false) // the edit is kept: UnfinishedEdits offers it back
    else setNewer(stoppedBy)
  }
  const remove = async () => {
    if (!(await confirmDialog('Delete this entry?', { confirmLabel: 'Delete', danger: true }))) return
    try {
      await deleteEntry(entry.id)
    } catch (e) {
      void alertDialog(failureText(e, 'Not deleted') + ' The entry is still here.')
    }
  }

  // A note on a person or place (lib/notes.ts) has no day that matters, and the journal does not show it: no date, time
  // or "open this day", and no When field in the editor.
  const note = isNote(entry)

  const meta = (
    <header className="entry-meta">
      {note ? (
        <span className="note-label">📝 Note</span>
      ) : (
        <>
          {showDate && (
            <button type="button" className="link" onClick={() => onOpenDay?.(entry)} title="Open this day">
              {shortDayLabel(entry.day)}
            </button>
          )}
          <span className="time">{clockLabel(entry.createdAt)}</span>
          {!bubble && gapMinutes != null && <span className="gap">{formatGap(gapMinutes)}</span>}
        </>
      )}
      <span className="spacer" />
      {!editing && (
        <span className="entry-actions">
          {hasOld && <button type="button" className="ghost" aria-expanded={showOld} onClick={() => setShowOld(!showOld)}>Older version</button>}
          <button type="button" className="ghost" onClick={startEdit}>{unfinished ? 'Continue editing' : 'Edit'}</button>
          <button type="button" className="ghost danger" onClick={remove}>Delete</button>
        </span>
      )}
    </header>
  )

  return (
    <article id={`entry-${entry.id}`} className={`entry${bubble ? ' bubble' : ''}${highlighted ? ' flash' : ''}`}>
      {!bubble && meta}
      {editing ? (
        <div className={`edit${input.dragging ? ' dragging' : ''}`} {...input.dropHandlers}>
          <textarea
            ref={editRef}
            value={draft}
            autoFocus
            aria-label="Edit entry"
            autoComplete="off"
            rows={Math.max(2, draft.split('\n').length)}
            onChange={(e) => setDraft(e.target.value)}
            onPaste={input.onPaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save(base)
              if (e.key === 'Escape') endEdit()
            }}
          />
          <DraftChips draft={photos} />
          {!note && <div className="row when">
            <label htmlFor={`when-${entry.id}`} className="muted">When</label>
            <input id={`when-${entry.id}`} type="datetime-local" value={when} onChange={(e) => { setWhen(e.target.value); setClock(Date.now()) }}
              aria-invalid={!!whenError} />
            {whenError && <span className="error">{whenError}</span>}
            {movesTo && <span className="muted">Moves to {movesTo}</span>}
          </div>}
          {newer && (
            <NewerVersion text={newer.text} canSave={canSave}
              when={!note && newer.createdAt !== newCreatedAt ? `${shortDayLabel(newer.day)} ${clockLabel(newer.createdAt)}` : undefined}
              images={sameImages(newer, { images: photos.refs }) ? undefined : entryImages(newer)}
              onKeepNewer={endEdit} onSaveMine={() => void save(newer)} />
          )}
          <div className="row">
            {!newer && <button type="button" className="primary" onClick={() => void save(base)} disabled={!canSave}>Save</button>}
            {!newer && <button type="button" onClick={endEdit}>Cancel</button>}
            <AttachButton draft={photos} />
            <span className="muted">{photos.busy ? 'Preparing photos…' : newer ? '' : coarse ? 'Enter for a new line' : 'Ctrl+Enter to save · Esc to cancel'}</span>
          </div>
        </div>
      ) : (
        <>
          <EntryText text={note ? entry.text.replace(/^(\s*)=/, '$1') : entry.text} terms={terms} onTag={onTag} onEvent={openEvent ? (title, date) => openEvent(entry, title, date) : undefined}
            onTrack={openTracking ? () => openTracking(entry) : undefined} />
          <EntryImages images={images} onOpen={onOpenImage ? (i) => onOpenImage(entry, i) : undefined} />
        </>
      )}
      {bubble && meta}
      {hasOld && showOld && !editing && <OldVersionsOf entry={entry} />}
    </article>
  )
}

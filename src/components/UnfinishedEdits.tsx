import { useEffect, useState, useSyncExternalStore } from 'react'
import { db, saveEditAsNew } from '../lib/db'
import { confirmDialog } from '../lib/dialog'
import { type Entry, shortDayLabel } from '../lib/entry'
import { useLive } from '../lib/hooks'
import { isNewNote } from '../lib/newNotes'
import { noteOf } from '../lib/notes'
import { oneAtATime } from '../lib/oneAtATime'
import { type OpenEdit, dropEdit, isErased, subscribe, waitingEdits } from '../lib/openEdits'
import { tagLabel } from '../lib/tagKinds'

/** The start of a text on one line, for the notice. */
const snippet = (text: string) => {
  const line = text.trim().replace(/\s+/g, ' ')
  return line.length > 60 ? `${line.slice(0, 60)}…` : line
}

/**
 * Edits that were left unfinished (lib/openEdits.ts): where to go on with each. When the entry was deleted meanwhile, its
 * text is offered back as a new entry. A new note that was not saved yet (lib/newNotes.ts) is listed too. When the entry
 * was erased for good on another device, the person chooses: save what is here as a new entry, or erase it too.
 */
export function UnfinishedEdits({ onGoTo, onOpenNotes }: { onGoTo: (e: Entry) => void; onOpenNotes: (key: string) => void }) {
  const waiting = useSyncExternalStore(subscribe, waitingEdits)
  const [once] = useState(oneAtATime)
  const ids = waiting.map((e) => e.base.id)
  // The entries as they are now, by id; an id that is not in the map has not been looked up yet.
  const rows = useLive<Map<string, Entry | undefined>>(async () => {
    const found = await db.entries.bulkGet(ids)
    return new Map(ids.map((id, i) => [id, found[i]]))
  }, [ids.join()], new Map())

  useEffect(() => {
    for (const { base, text } of waiting) {
      const row = rows.get(base.id)
      if (rows.has(base.id) && (!row || row.deleted) && !text.trim()) dropEdit(base.id)
    }
  }, [waiting, rows])

  const discard = async (edit: OpenEdit) => {
    if (await confirmDialog(`Discard this unfinished ${isNewNote(edit) ? 'note' : 'edit'}?`, { confirmLabel: 'Discard', danger: true })) dropEdit(edit.base.id)
  }
  const erase = async (edit: OpenEdit) => {
    if (await confirmDialog('Erase this text here too? This can’t be undone.', { confirmLabel: 'Erase', danger: true })) dropEdit(edit.base.id)
  }
  const saveAsNew = (edit: OpenEdit) => once(async () => {
    if (await saveEditAsNew(edit)) dropEdit(edit.base.id)
  })

  const shown = waiting.filter((e) => rows.has(e.base.id))
  if (!shown.length) return null
  return (
    <div className="unfinished-edits">
      {shown.map((edit) => {
        const row = rows.get(edit.base.id)
        const note = noteOf(edit.text)
        const discardButton = <button type="button" className="ghost" onClick={() => void discard(edit)}>Discard</button>
        if (note && isNewNote(edit)) {
          return (
            <div key={edit.base.id} className="notice row" role="note">
              <span className="grow">Unfinished note, {tagLabel(note.key)}: “{snippet(note.note)}”</span>
              <span className="actions">
                <button type="button" onClick={() => onOpenNotes(note.key)}>Go to it</button>
                {discardButton}
              </span>
            </div>
          )
        }
        if (!row || row.deleted) {
          const what = note ? 'note' : 'entry'
          const erased = isErased(edit) || !!row?.purged
          const photos = edit.photos.length
          return (
            <div key={edit.base.id} className="notice warn" role="alert">
              {isErased(edit)
                ? `This ${what} was deleted permanently on another device, but it was changed here and that was never sent. The text is still on this device:`
                : `The ${what} you were editing was deleted${erased ? ' permanently' : ''}. Your text is still here:`}
              <blockquote>{note ? note.note : edit.text}</blockquote>
              {erased && photos > 0 && <div className="muted">With {photos === 1 ? '1 photo' : `${photos} photos`}</div>}
              <div className="row">
                <button type="button" className="primary" onClick={() => void saveAsNew(edit)}>Save as a new {what}</button>
                {erased ? <button type="button" className="ghost danger" onClick={() => void erase(edit)}>Erase</button> : discardButton}
              </div>
            </div>
          )
        }
        return (
          <div key={edit.base.id} className="notice row" role="note">
            <span className="grow">Unfinished edit, {note ? tagLabel(note.key) : shortDayLabel(row.day)}: “{snippet(note ? note.note : edit.text)}”</span>
            <span className="actions">
              <button type="button" onClick={() => onGoTo(row)}>Go to it</button>
              {discardButton}
            </span>
          </div>
        )
      })}
    </div>
  )
}

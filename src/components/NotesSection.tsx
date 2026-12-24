import { useEffect, useState, useSyncExternalStore } from 'react'
import { GONE, addEntry, deleteEntry, saveNote } from '../lib/db'
import { confirmDialog } from '../lib/dialog'
import { useCoarsePointer } from '../lib/hooks'
import { dropNewNote, keepNewNote, newNoteId, readNewNote } from '../lib/newNotes'
import { type Note, noteOf, noteText } from '../lib/notes'
import { dropEdit, hasEdit, keepEdit, markOpen, readEdit, subscribe } from '../lib/openEdits'
import { displayName } from '../lib/tagKinds'
import { EntryImages } from './EntryImages'
import { NewerVersion } from './NewerVersion'
import { EntryText } from './text'

/**
 * The Notes at the top of a person's or place's page (see lib/notes.ts): facts that do not belong to a day, newest first,
 * with no date. Each note is an ordinary entry written `=@sam_jones fact`; this section only ever shows and edits the fact,
 * and writes the marker itself. What is typed in a new note is kept until it is saved or canceled (lib/newNotes.ts).
 * Add note, Edit and Delete are ordinary entry changes, so they sync like any other.
 *
 * Many notes start folded under one line ("3 notes"), so the entries below are not pushed away. A note with an unfinished
 * edit shows even then: "Go to it" (UnfinishedEdits.tsx) leads here.
 */
const FOLD_FROM = 3

export function NotesSection({ tag, notes, onTag, onOpenImage }: {
  tag: string // stored key, `@sam_jones` or `~blue_door`
  notes: Note[]
  onTag: (key: string) => void
  onOpenImage?: (entryId: string, index: number) => void
}) {
  const [adding, setAdding] = useState(false)
  const [folded, setFolded] = useState(notes.length >= FOLD_FROM) // decided once, so nothing folds or opens by itself later
  const edited = useSyncExternalStore(subscribe, () => notes.filter((n) => hasEdit(n.id)).map((n) => n.id).join()).split(',')
  const shown = folded ? notes.filter((n) => edited.includes(n.id)) : notes
  const name = displayName(tag)
  const unfinished = useSyncExternalStore(subscribe, () => hasEdit(newNoteId(tag)))
  useEffect(() => (adding ? markOpen(newNoteId(tag)) : undefined), [adding, tag])
  const endAdding = () => {
    dropNewNote(tag)
    setAdding(false)
  }

  return (
    <section className="notes" aria-label={`Notes about ${name}`}>
      <div className="notes-head">
        <h3>
          {notes.length === 0 ? 'Notes' : (
            <button type="button" className="notes-toggle" aria-expanded={!folded} onClick={() => setFolded(!folded)}>
              <span aria-hidden="true">📝</span> {notes.length} {notes.length === 1 ? 'note' : 'notes'} <span aria-hidden="true">{folded ? '▸' : '▾'}</span>
            </button>
          )}
        </h3>
        {!adding && <button type="button" onClick={() => setAdding(true)}>{unfinished ? 'Continue note' : '+ Add note'}</button>}
      </div>
      {adding && (
        <NoteEditor initial={readNewNote(tag)} onText={(text) => keepNewNote(tag, text)} label={`New note about ${name}`} saveLabel="Save note"
          onSave={async (text) => { await addEntry(noteText(tag, text)); endAdding(); setFolded(false); return null }}
          onCancel={endAdding} />
      )}
      {notes.length === 0 && !adding && (
        <p className="muted notes-empty">No notes yet. A note is a fact about {name} that does not belong to a day.</p>
      )}
      {shown.length > 0 && (
        <ul className="note-list">
          {shown.map((n) => <NoteItem key={n.id} note={n} onTag={onTag} onOpenImage={onOpenImage} />)}
        </ul>
      )}
    </section>
  )
}

function NoteItem({ note, onTag, onOpenImage }: { note: Note; onTag: (key: string) => void; onOpenImage?: (entryId: string, index: number) => void }) {
  /** While editing: the fact the edit started from, and the text the box opened with. */
  const [editing, setEditing] = useState<{ base: string; text: string } | null>(null)
  const unfinished = useSyncExternalStore(subscribe, () => hasEdit(note.id)) // kept in openEdits.ts, with the marker
  const open = editing !== null
  useEffect(() => (open ? markOpen(note.id) : undefined), [open, note.id])

  const startEdit = () => {
    const kept = readEdit(note.id)
    const fact = (text: string) => noteOf(text)?.note ?? text
    setEditing(kept ? { base: fact(kept.base.text), text: fact(kept.text) } : { base: note.note, text: note.note })
  }
  const endEdit = () => {
    dropEdit(note.id)
    setEditing(null)
  }
  if (editing) {
    const keep = (text: string) => keepEdit({
      base: { id: note.id, text: noteText(note.key, editing.base), createdAt: note.createdAt, images: note.images },
      text: noteText(note.key, text), photos: note.images ?? [], time: null,
    })
    return (
      <li className="note-item editing">
        <NoteEditor initial={editing.text} base={editing.base} label="Edit note" saveLabel="Save" onText={keep}
          onSave={async (text, over) => {
            const stoppedBy = await saveNote(note.id, over, text)
            if (stoppedBy === GONE) {
              setEditing(null) // the edit is kept: UnfinishedEdits offers it back
              return null
            }
            if (stoppedBy === null) endEdit()
            return stoppedBy
          }}
          onCancel={endEdit} />
      </li>
    )
  }
  return (
    <li className="note-item">
      <div className="note-body">
        {note.note ? <EntryText text={note.note} onTag={onTag} /> : <span className="muted">(empty note)</span>}
        {note.images && <EntryImages images={note.images} onOpen={onOpenImage ? (i) => onOpenImage(note.id, i) : undefined} />}
      </div>
      <span className="entry-actions">
        <button type="button" className="ghost" onClick={startEdit}>{unfinished ? 'Continue editing' : 'Edit'}</button>
        <button type="button" className="ghost danger" onClick={async () => { if (await confirmDialog('Delete this note?', { confirmLabel: 'Delete', danger: true })) await deleteEntry(note.id) }}>Delete</button>
      </span>
    </li>
  )
}

/** The text box for a new or edited note. Saving needs some text; Esc cancels; Ctrl+Enter saves (Enter is a new line). */
function NoteEditor({ initial, base = initial, label, saveLabel, onText, onSave, onCancel }: {
  initial: string
  base?: string // the fact the edit started from, when the box opens with an unfinished edit
  onText?: (text: string) => void
  label: string
  saveLabel: string
  /** `over`: the fact this may replace. Returns a newer fact that stopped the save, or null when it is done. */
  onSave: (text: string, over: string) => Promise<string | null>
  onCancel: () => void
}) {
  const [text, setText] = useState(initial)
  const [newer, setNewer] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const coarse = useCoarsePointer()
  const canSave = !busy && !!text.trim()
  const save = async (over: string) => {
    if (!canSave) return
    setBusy(true)
    try { setNewer(await onSave(text, over)) } finally { setBusy(false) }
  }
  return (
    <div className="note-editor">
      <textarea value={text} autoFocus autoComplete="off" aria-label={label}placeholder="For example: allergic to shellfish" rows={Math.max(2, text.split('\n').length)}
        onChange={(e) => { setText(e.target.value); onText?.(e.target.value) }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save(base)
          if (e.key === 'Escape') onCancel()
        }} />
      {newer !== null ? (
        <NewerVersion text={newer || '(empty note)'} canSave={canSave} onKeepNewer={onCancel} onSaveMine={() => void save(newer)} />
      ) : (
        <div className="row">
          <button type="button" className="primary" onClick={() => void save(base)} disabled={!canSave}>{saveLabel}</button>
          <button type="button" onClick={onCancel}>Cancel</button>
          {!coarse && <span className="muted small">Ctrl+Enter to save · Esc to cancel</span>}
        </div>
      )}
    </div>
  )
}

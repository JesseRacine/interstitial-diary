import { replaceTag } from './entry'
import { noteOf, noteText } from './notes'
import { type EditBase, type OpenEdit, allEdits, dropEdit, keepEdit, readEdit } from './openEdits'

/*
 * A new note typed on a person's or place's page (+ Add note) and not saved yet. Kept with the unfinished edits
 * (openEdits.ts), under an id made from the person or place instead of an entry's: one per page.
 */

const PREFIX = 'new-note:'

export const newNoteId = (key: string): string => PREFIX + key

/** Whether this is a new note, not an edit of an existing entry or note. */
export const isNewNote = ({ base }: { base: EditBase }): boolean => base.id.startsWith(PREFIX)

const factOf = (edit: OpenEdit | null): string => (edit && noteOf(edit.text)?.note) || ''

/** What was typed, '' when there is nothing. */
export const readNewNote = (key: string): string => factOf(readEdit(newNoteId(key)))

/** Keep what is in the box now; an empty box is forgotten. */
export function keepNewNote(key: string, text: string): void {
  keepEdit({ base: { id: newNoteId(key), text: noteText(key, ''), createdAt: 0 }, text: noteText(key, text), photos: [], time: null })
}

/** Forget it: saved or canceled. */
export const dropNewNote = (key: string): void => dropEdit(newNoteId(key))

/** A person or place was renamed or merged: their unsaved note goes along, below one that is already there. */
export function renameInNewNotes(from: string, to: string): void {
  for (const edit of allEdits().filter(isNewNote)) {
    const text = replaceTag(edit.text, from, to)
    const renamed = noteOf(text)
    if (text === edit.text || !renamed) continue
    const there = edit.base.id === newNoteId(renamed.key) ? '' : readNewNote(renamed.key)
    keepNewNote(renamed.key, there ? `${there}\n${renamed.note}` : renamed.note)
    if (edit.base.id !== newNoteId(renamed.key)) dropEdit(edit.base.id)
  }
}

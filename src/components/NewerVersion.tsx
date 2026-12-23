import type { ImageRef } from '../lib/entry'
import { EntryImages } from './EntryImages'

/**
 * Shown in an edit box when Save stopped because the entry was changed somewhere else meanwhile (saveEdit and saveNote in
 * lib/db.ts): the newer version, to read and copy from, and the choice between the two. What was typed stays in the box.
 */
export function NewerVersion({ text, when, images, canSave, onKeepNewer, onSaveMine }: {
  text: string
  when?: string // the newer version's date and time, when it is not the one in the box
  images?: ImageRef[] // the newer version's photos, when they are not the ones in the box
  canSave: boolean
  onKeepNewer: () => void
  onSaveMine: () => void
}) {
  return (
    <div className="notice warn newer-version" role="alert">
      <strong>Not saved yet: this was changed somewhere else while you were editing.</strong> The newer version:
      <blockquote>{text}</blockquote>
      {when && <div className="muted">When: {when}</div>}
      {images && (images.length ? <EntryImages images={images} /> : <div className="muted">No photos</div>)}
      <div className="muted">Your text is still in the box above. You can copy parts of this into it first.</div>
      <div className="row">
        <button type="button" onClick={onKeepNewer}>Keep the newer one</button>
        <button type="button" className="primary" onClick={onSaveMine} disabled={!canSave}>Save mine instead</button>
      </div>
    </div>
  )
}

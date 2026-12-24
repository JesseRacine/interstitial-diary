import { useState } from 'react'
import { bringBack, db, deleteVersion, onlyCopies } from '../lib/db'
import { clockLabel } from '../lib/clock'
import { confirmDialog } from '../lib/dialog'
import { type Entry, dayKey, entryImages, sameImages, shortDayLabel } from '../lib/entry'
import { useLive } from '../lib/hooks'
import { KEEP_DAYS, type OldVersion } from '../lib/versions'
import { EntryImages } from './EntryImages'

const replaced = (v: OldVersion) =>
  `Replaced ${shortDayLabel(dayKey(v.replacedAt))} ${clockLabel(v.replacedAt)} ${v.by === 'sync' ? 'by a version from another device' : 'when you brought back an older version'}`

const ONLY_COPY = 'It has a photo that is not in your storage, so this may be the only copy. It stays here until you bring it back or delete it.'

const askDelete = async (v: OldVersion) => {
  const photo = (await onlyCopies()).has(v.key) ? ' It has a photo that is not in your storage: if no other device has it, that photo is gone for good.' : ''
  if (await confirmDialog(`Delete this old version? The entry itself stays as it is.${photo}`, { confirmLabel: 'Delete', danger: true })) await deleteVersion(v.key)
}

/** Under an entry: its old versions, newest first. The current text is right above. */
export function OldVersionsOf({ entry }: { entry: Entry }) {
  const rows = useLive(async () => {
    const versions = await db.versions.where('entryId').equals(entry.id).reverse().sortBy('replacedAt')
    const only = await onlyCopies()
    return versions.map((v) => ({ v, only: only.has(v.key) }))
  }, [entry.id], [])
  return (
    <div className="old-versions">
      {rows.map(({ v, only }) => (
        <div key={v.key} className="notice">
          <div className="muted">{replaced(v)}</div>
          {only && <div>{ONLY_COPY}</div>}
          <blockquote>{v.text}</blockquote>
          {!sameImages(v, entry) && (v.images ? <EntryImages images={v.images} /> : <div className="muted">No photos</div>)}
          <div className="row">
            <button type="button" onClick={() => void bringBack(v.key)}>Bring back</button>
            <button type="button" className="ghost danger" onClick={() => void askDelete(v)}>Delete old version</button>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Settings: every old version on this device, with the current one to compare. */
export function OldVersionsCard() {
  const rows = useLive(async () => {
    const versions = await db.versions.orderBy('replacedAt').reverse().toArray()
    const entries = await db.entries.bulkGet(versions.map((v) => v.entryId))
    const only = await onlyCopies()
    return versions.flatMap((v, i) => (entries[i] ? [{ v, e: entries[i], only: only.has(v.key) }] : []))
  }, [], [])
  const [open, setOpen] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const back = async (key: string) => {
    setMessage((await bringBack(key)) ? 'Brought back. The version it replaced is in this list now.' : 'That version is not there any more.')
  }

  return (
    <div className="card">
      <h3>Replaced versions</h3>
      <p className="muted">
        When an entry was changed on two devices, the newest change wins. The version that was replaced on this device waits
        here for {KEEP_DAYS} days, so you can bring it back. Most are just older versions of something you edited elsewhere.
        One with a photo that is not in your storage stays until you delete it.
      </p>
      {rows.length === 0 ? (
        <p className="muted">No replaced versions.</p>
      ) : (
        <ul className="deleted-list">
          {rows.map(({ v, e, only }) => (
            <li key={v.key}>
              <div className="deleted-head muted">{shortDayLabel(e.day)} {clockLabel(e.createdAt)}{e.deleted ? ' · entry deleted' : ''}</div>
              <div className="deleted-head muted">{replaced(v)}</div>
              {only && <div>{ONLY_COPY}</div>}
              {open === v.key ? (
                <div className="version-compare">
                  <div>
                    <strong>Old version</strong>
                    <blockquote>{v.text}</blockquote>
                    <EntryImages images={v.images ?? []} />
                  </div>
                  <div>
                    <strong>{e.deleted ? 'Deleted version' : 'Now'}</strong>
                    <blockquote>{e.text}</blockquote>
                    <EntryImages images={entryImages(e)} />
                  </div>
                </div>
              ) : (
                <div className="deleted-text">{v.text}</div>
              )}
              <div className="row">
                <button type="button" aria-expanded={open === v.key} onClick={() => setOpen(open === v.key ? null : v.key)}>{open === v.key ? 'Hide' : 'Show'}</button>
                <button type="button" onClick={() => void back(v.key)}>Bring back</button>
                <button type="button" className="ghost danger" onClick={() => { setMessage(null); void askDelete(v) }}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {message && <p className="muted" role="status">{message}</p>}
    </div>
  )
}

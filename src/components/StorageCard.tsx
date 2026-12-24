import { useEffect, useState, useSyncExternalStore } from 'react'
import { lateNote } from '../lib/latePhotos'
import { db } from '../lib/db'
import { confirmDialog } from '../lib/dialog'
import { browserOnlyWarning, showHeaderWarning } from '../lib/dataSafety'
import { useLive } from '../lib/hooks'
import { BACKENDS, PLANNED_BACKENDS, backendById } from '../storage/backends'
import {
  connect, disconnect, dismissSignInError, dismissStartOverBrokeOff, dismissStartedOver, lateImages, missingImages, reconnect, syncNow, useStorage,
} from '../storage/manager'
import { ago, statusText, typingTrouble } from '../storage/statusText'

/** Modules that sign in on another site (Dropbox) get access back by signing in again; a folder by allowing access. */
const signsIn = (backendId: string | null) => !!(backendId && backendById(backendId)?.resumeSetup)
import { useBrowserOnlyMode } from './useBrowserOnlyMode'

function useTick(ms: number) {
  const [, setN] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setN((n) => n + 1), ms)
    return () => clearInterval(t)
  }, [ms])
}

/**
 * The warning in the thin bar that stands in for the header while the phone keyboard is up: nothing as long as saving
 * works. `onMouseDown` keeps the cursor in the text, so the bar (and this button) is still there when the tap arrives.
 */
export function TypingTrouble({ onOpenSettings }: { onOpenSettings: () => void }) {
  const s = useStorage()
  const trouble = typingTrouble(s, signsIn(s.backendId))
  if (!trouble) return null
  return (
    <button type="button" className="badge warn" title={s.message ?? ''} onMouseDown={(e) => e.preventDefault()}
      onClick={() => (trouble.action === 'reconnect' ? void reconnect() : onOpenSettings())}>
      ⚠ {trouble.text}
    </button>
  )
}

/** Photos this device holds (live, so the warning appears with the first photo). */
const usePhotoCount = () => useLive(() => db.blobs.count(), [], 0)
/** 1 when there is an entry, else 0. A deleted one counts, but not the empty row of one erased for good, which stays after "Start over". */
const useAnyEntry = () => useLive(() => db.entries.filter((e) => !e.purged).limit(1).count(), [], 0)

/**
 * Compact indicator for the header. With no storage chosen it warns "Only in this browser" as soon as there is an
 * entry or a photo (the longer explanation is in Settings).
 */
export function StorageBadge({ onOpenSettings }: { onOpenSettings: () => void }) {
  const s = useStorage()
  const photos = usePhotoCount()
  const entries = useAnyEntry()
  useTick(30_000)
  if (s.startedOverAt) {
    return <button type="button" className="badge warn" onClick={onOpenSettings} title="The journal was started over on another device">ⓘ Journal started over</button>
  }
  if (s.startOverBrokeOff) {
    return <button type="button" className="badge warn" onClick={onOpenSettings} title="Start over was interrupted on this device: the journal is still here">⚠ Start over didn’t finish</button>
  }
  if (s.signInError) {
    return <button type="button" className="badge warn" onClick={onOpenSettings} title={s.signInError}>⚠ Sign-in not finished</button>
  }
  if (s.status === 'off') {
    if (!showHeaderWarning(s.restored, true, entries, photos)) return null
    const w = browserOnlyWarning('none', photos)
    return <button type="button" className="badge warn" onClick={onOpenSettings} title={w.body}>⚠ {w.short}</button>
  }
  if (s.status === 'needs-permission') {
    return signsIn(s.backendId)
      ? <button type="button" className="badge warn" onClick={() => void reconnect()} title={`Sign in to ${s.label ?? 'storage'} again`}>⚠ Sign in to {s.label} again</button>
      : <button type="button" className="badge warn" onClick={() => void reconnect()} title={`Allow access to ${s.label ?? 'storage'} again`}>⚠ Reconnect folder</button>
  }
  return (
    <button type="button" className={`badge ${s.status}`} onClick={onOpenSettings} title={s.message ?? s.label ?? ''}>
      <span className="dot" /> {statusText(s)}
    </button>
  )
}

export function StorageCard() {
  const s = useStorage()
  const missing = useSyncExternalStore(missingImages.subscribe, () => missingImages.size)
  const late = useSyncExternalStore(lateImages.subscribe, () => lateImages.size)
  const [choosing, setChoosing] = useState(false)
  const photos = usePhotoCount()
  useTick(30_000)
  const showChoices = s.status === 'off' || choosing
  const mode = useBrowserOnlyMode()
  const warning = mode ? browserOnlyWarning(mode, photos) : null

  return (
    <div className="card">
      <h3>Where entries are saved</h3>
      <p className="muted">
        Entries are always kept in this browser for fast search. A storage also saves them (and their photos) as files you own.
      </p>
      {s.startedOverAt && (
        <div className="notice warn" role="alert">
          <strong>Journal started over.</strong> On {new Date(s.startedOverAt).toLocaleString()} another device erased the
          journal, so this device’s copy was cleared too. Entries that were
          not saved there yet were kept.{' '}
          <button type="button" className="ghost" onClick={dismissStartedOver}>OK</button>
        </div>
      )}
      {s.startOverBrokeOff && (
        <div className="notice warn" role="alert">
          <strong>Start over didn’t finish.</strong> It was interrupted on this device (the app was closed, or the connection was lost),
          so the journal is still here and is saved to {s.label ?? 'your storage'} again. A photo that only {s.label ?? 'your storage'} had
          in full may be missing. If you still want an empty journal, start over again.{' '}
          <button type="button" className="ghost" onClick={dismissStartOverBrokeOff}>OK</button>
        </div>
      )}
      {s.signInError && (
        <div className="notice warn" role="alert">
          <strong>Sign-in not finished.</strong> {s.signInError}{' '}
          <button type="button" className="ghost" onClick={dismissSignInError}>OK</button>
        </div>
      )}
      {warning && (
        <div className="notice warn" role="note">
          <strong>{warning.title}.</strong> {warning.body}
        </div>
      )}

      {s.status !== 'off' && (
        <div className="storage-current">
          <div>
            <strong>{s.label}</strong>
            <div className={`muted${s.status === 'error' ? ' error' : ''}`}>
              {statusText(s)}
              {s.status === 'syncing' && s.activity ? ` · ${s.activity}…` : ''}
              {(s.status === 'error' || s.status === 'needs-permission') && s.message && s.problem !== 'full' ? ` · ${s.message}` : ''}
              {(s.status === 'error' || s.status === 'needs-permission') && s.lastSync ? ` · last synced ${ago(s.lastSync)}` : ''}
              {s.lastReport && s.status === 'ok' && !s.pending
                ? ` · last run read ${s.lastReport.read}, wrote ${s.lastReport.written} file${s.lastReport.written === 1 ? '' : 's'}`
                : ''}
            </div>
            {s.status === 'waiting' && <div className="muted">{s.message}</div>}
            {s.imageError && <div className="muted error">Photos: {s.imageError} (will retry)</div>}
            {missing > 0 && (
              <div className="muted">
                {missing} photo{missing === 1 ? '' : 's'} from another device {missing === 1 ? "hasn't" : "haven't"} arrived
                yet ({missing === 1 ? 'it appears' : 'they appear'} once that device has synced)
                {late > 0 && `. ${lateNote(late, missing)}`}
              </div>
            )}
          </div>
          <div className="row">
            {s.status === 'needs-permission' ? (
              <button type="button" className="primary" onClick={() => void reconnect()}>{signsIn(s.backendId) ? 'Sign in again' : 'Allow access'}</button>
            ) : (
              <button type="button" onClick={() => void syncNow({ force: true })} disabled={s.status === 'syncing'}>Save now</button>
            )}
            <button type="button" onClick={() => setChoosing(!choosing)}>{choosing ? 'Cancel' : 'Change'}</button>
            <button type="button" className="ghost danger" onClick={async () => { if (await confirmDialog('Stop saving to files? Your entries stay in this browser, and existing files are left as they are.', { confirmLabel: 'Stop saving' })) await disconnect() }}>Stop</button>
          </div>
        </div>
      )}

      {showChoices && (
        <ul className="backends">
          {BACKENDS.map((b) => {
            const reason = b.unsupportedReason()
            const active = s.backendId === b.id
            return (
              <li key={b.id} className={reason ? 'disabled' : ''}>
                <div>
                  <strong>{b.name}</strong>
                  <p className="muted">{reason ?? b.description}</p>
                </div>
                <button type="button" className="primary" disabled={!!reason}
                  onClick={async () => { await connect(b.id); setChoosing(false) }}>
                  {active ? 'Choose again' : 'Use this'}
                </button>
              </li>
            )
          })}
          {PLANNED_BACKENDS.map((b) => (
            <li key={b.name} className="disabled">
              <div>
                <strong>{b.name}</strong>
                <p className="muted">{b.description}</p>
              </div>
              <span className="muted soon">Coming later</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

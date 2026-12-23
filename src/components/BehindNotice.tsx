import { useEffect, useState } from 'react'
import { behindSince, behindText } from '../lib/behind'
import { backendById } from '../storage/backends'
import { reconnect, syncNow, useStorage } from '../storage/manager'

/** A sync that is running gets this long before the notice appears: usually it catches up right away. */
const GRACE = 5000

/** Above the journal, when this device has not synced for a day or more (lib/behind.ts). */
export function BehindNotice() {
  const s = useStorage()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const t = setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick) }
  }, [])
  const backend = s.backendId ? backendById(s.backendId) : undefined
  const since = behindSince({ backendId: s.backendId, insideBrowser: !!backend?.insideBrowser, lastSync: s.lastSync }, now)

  // Both hold the `since` they are about, so they end by themselves with the next sync that works.
  const [ready, setReady] = useState<number | null>(null) // stays while it tries again, so the notice does not flicker
  const [hidden, setHidden] = useState<number | null>(null)
  const problem = s.status === 'error' || s.status === 'needs-permission'
  useEffect(() => {
    if (since === null) return
    const t = setTimeout(() => setReady(since), problem ? 0 : GRACE)
    return () => clearTimeout(t)
  }, [since, problem])

  if (since === null || ready !== since || hidden === since) return null
  return (
    <div className="notice warn behind-notice" role="note">
      <span>{behindText(since)}</span>
      <div className="row">
        {s.status === 'needs-permission'
          ? <button type="button" className="primary" onClick={() => void reconnect()}>{backend?.resumeSetup ? 'Sign in again' : 'Allow access'}</button>
          : <button type="button" className="primary" onClick={() => void syncNow({ force: true })} disabled={s.status === 'syncing'}>{s.status === 'syncing' ? 'Trying…' : 'Try again'}</button>}
        <button type="button" onClick={() => setHidden(since)}>Hide</button>
      </div>
    </div>
  )
}

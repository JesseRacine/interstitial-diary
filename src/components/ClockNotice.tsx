import { useState } from 'react'
import { clockIsOff, clockText } from '../lib/clockCheck'
import { useStorage } from '../storage/manager'

/** Above the journal, when the storage's time shows that this device's clock is wrong (lib/clockCheck.ts). */
export function ClockNotice() {
  const { clockOff } = useStorage()
  const [hidden, setHidden] = useState(false) // until the app restarts
  if (hidden || !clockIsOff(clockOff)) return null
  return (
    <div className="notice warn clock-notice" role="note">
      <span>{clockText(clockOff)}</span>
      <div className="row">
        <button type="button" onClick={() => setHidden(true)}>Hide</button>
      </div>
    </div>
  )
}

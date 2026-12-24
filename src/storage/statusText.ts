import { dayKey, shortDayLabel } from '../lib/entry'
import { DropboxError } from './backends/dropbox-store'
import { RequestTimeoutError } from './backends/timeout'
import type { StorageState } from './manager'

/*
 * The words of the save status pill (header), of the line in Settings, and of the warning in the thin bar that stands in
 * for the header while the phone keyboard is up. Kept apart from the components so it can be tested.
 */

/** Why a sync failed, as far as the pill can say it in two or three words. */
export type ProblemKind = 'offline' | 'full' | 'slow' | 'other'

/** What browsers call a request that never reached the server (Chrome, Firefox, Safari). */
const NO_NETWORK = /failed to fetch|networkerror|load failed/i

/** `online` is the browser's own word (`navigator.onLine`); it can say "online" on a network that leads nowhere. */
export function problemKind(e: unknown, online: boolean): ProblemKind {
  if (e instanceof DropboxError && e.summary.startsWith('path/insufficient_space')) return 'full'
  if (e instanceof DOMException && e.name === 'QuotaExceededError') return 'full'
  if (!online) return 'offline'
  if (e instanceof TypeError && NO_NETWORK.test(e.message)) return 'offline'
  if (e instanceof RequestTimeoutError) return 'slow'
  return 'other'
}

export function ago(ts: number | null): string {
  if (!ts) return 'never'
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 10) return 'just now'
  if (s < 60) return `${s} s ago`
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  const day = dayKey(ts)
  return `${day === dayKey(Date.now()) ? '' : `${shortDayLabel(day)} `}${new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'} waiting`

/** "3 changes waiting", "1 photo waiting": what this device still has to save, live also while a sync fails. */
function waiting(s: StorageState): string[] {
  const photos = s.imagesWaiting + s.imagesFailed
  return [...(s.pending ? [count(s.pending, 'change')] : []), ...(photos ? [count(photos, 'photo')] : [])]
}

/** The short reason of a failed sync. */
export function problemText(s: StorageState): string {
  switch (s.problem) {
    case 'offline': return 'No connection'
    case 'full': return `${s.label ?? 'Storage'} is full`
    case 'slow': return `${s.label ?? 'Storage'} isn’t answering`
    default: return 'Problem saving'
  }
}

export function statusText(s: StorageState): string {
  const left = waiting(s)
  switch (s.status) {
    // With nothing waiting to be saved, a run is only a look at what the other devices did.
    case 'syncing': return left.length ? 'Saving…' : 'Checking…'
    case 'ok': return (s.pending ? left : [`Saved ${ago(s.lastSync)}`, ...left]).join(' · ')
    case 'needs-permission': return 'Access needed'
    case 'waiting': return ['Another device is starting over', ...left].join(' · ')
    case 'error': return [problemText(s), ...left].join(' · ')
    default: return 'Not saved to files'
  }
}

export interface TypingTrouble {
  text: string
  /** What a tap does: open Settings (where the full message is), or sign in / allow access again. */
  action: 'settings' | 'reconnect'
}

/**
 * While the phone keyboard is up the header and its pill are hidden. This is what the thin bar shows then: nothing as
 * long as saving works, else the reason. `signsIn`: the storage gets access back by signing in on another site (Dropbox),
 * not by allowing a folder again. After lost access nothing retries by itself (a new sign-in is the only way back).
 */
export function typingTrouble(s: StorageState, signsIn: boolean): TypingTrouble | null {
  if (s.status === 'error') return { text: problemText(s), action: 'settings' }
  if (s.status === 'needs-permission') {
    return { text: signsIn ? `Sign in to ${s.label ?? 'storage'} again` : 'Reconnect folder', action: 'reconnect' }
  }
  return null
}

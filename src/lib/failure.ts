/*
 * What to tell the person when something they asked for could not be written on this device (saving or deleting an entry).
 * The usual cause is a full device; anything else is said as the browser put it.
 */

const nameOf = (e: unknown): string => (e && typeof e === 'object' && 'name' in e ? String((e as { name: unknown }).name) : '')

/** Whether the browser refused a write because this device (or what the browser allows the app) is full. Dexie wraps it in `inner`. */
export function isDeviceFull(e: unknown): boolean {
  if (nameOf(e) === 'QuotaExceededError') return true
  const inner = e && typeof e === 'object' && 'inner' in e ? (e as { inner: unknown }).inner : null
  return !!inner && inner !== e && isDeviceFull(inner)
}

/** `lead` says what did not happen ("Not saved"). One or two short sentences, ending in a period. */
export function failureText(e: unknown, lead: string): string {
  if (isDeviceFull(e)) return `${lead}: this device is full. Free some space, then try again.`
  const why = (e instanceof Error ? e.message : String(e ?? '')).trim().replace(/[.\s]+$/, '')
  return why ? `${lead}: ${why}.` : `${lead}. Try again.`
}

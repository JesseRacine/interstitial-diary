import { dayKey, shortDayLabel } from './entry'

/*
 * "This device hasn't synced since ...": someone who edits an entry that is out of date here replaces the newer text from
 * another device (the newest edit wins, see merge.ts; the replaced text is kept for a while, see versions.ts).
 */

/** An app that is open syncs every few minutes, so a day without one success means that something is wrong. */
const BEHIND_AFTER = 24 * 3_600_000

/** When this device last synced, if that is so long ago that entries here may be out of date; else null. */
export function behindSince(s: { backendId: string | null; insideBrowser: boolean; lastSync: number | null }, now: number): number | null {
  if (!s.backendId || s.insideBrowser || s.lastSync === null) return null
  return now - s.lastSync >= BEHIND_AFTER ? s.lastSync : null
}

export const behindText = (since: number): string =>
  `This device hasn’t synced since ${shortDayLabel(dayKey(since))}. Entries you changed on another device may still show their old text here.`

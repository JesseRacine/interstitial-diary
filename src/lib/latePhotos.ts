/*
 * Photos of other devices that are in the storage nowhere yet. Usually the other device just has to sync, but when it is
 * lost or its app data was cleared they never come, and nothing in the storage says so. So each device remembers since when
 * it misses a photo, and after a few days the app says what to do instead of "Not synced yet".
 */

/** Long enough for a device that is not opened every day. */
const LATE_AFTER = 3 * 24 * 3_600_000

/** Photo hash -> when this device first found it missing (ms). */
export type MissingSince = Record<string, number>

/**
 * What to remember after a sync that found `missing`. With `unsure` (some photos could not be checked) nothing is
 * forgotten: a photo that is not in the list may just be one of those.
 */
export function noteMissing(before: MissingSince, missing: readonly string[], now: number, unsure: boolean): MissingSince {
  const since: MissingSince = unsure ? { ...before } : {}
  for (const hash of missing) since[hash] = before[hash] ?? now
  return since
}

/** The missing photos that should have arrived by now. */
export const latePhotos = (since: MissingSince, missing: readonly string[], now: number): string[] =>
  missing.filter((hash) => now - (since[hash] ?? now) >= LATE_AFTER)

export const LATE_HELP =
  'Open the app on the device that added it, and leave it open until it says “Saved”. If that device is gone, or its app data was cleared, the photo may be lost.'

/**
 * The question before a photo is taken out of its entry. `arrived` false: the full photo is not here and was not found in
 * storage. The device that added it sends only photos that are in an entry, so removing it means it never comes.
 */
export const removeQuestion = (arrived: boolean): string =>
  arrived
    ? 'Remove this photo from the entry? The photo file itself is kept.'
    : 'Remove this photo from the entry? It doesn’t seem to have arrived in storage yet. Once removed, it won’t be sent any more, and only the device that added it may still have it. To keep it, first open the app there and wait until it says “Saved”.'

/** For Settings, after "N photos from another device haven't arrived yet". */
export const lateNote = (late: number, missing: number): string =>
  `${late === missing ? 'Missing' : `${late} of them missing`} for 3 days or more: open the app on the device that added ${late === 1 ? 'it' : 'them'} and leave it open until it says “Saved”. If that device is gone, ${late === 1 ? 'the photo' : 'they'} may be lost.`

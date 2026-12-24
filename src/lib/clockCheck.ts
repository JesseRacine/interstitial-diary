/*
 * "This device's clock is about 3 hours ahead": the newest edit wins by the clock of the device it was made on (merge.ts),
 * so a wrong clock can let an older edit win. The storage's own time shows it (FileStore.clockOff). This only warns: stamps
 * and the merge stay as they are, because devices that corrected each other's stamps could disagree about the winner.
 */

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** Clocks that set themselves are right to a few seconds; a few minutes off rarely decides between two edits. */
const TOLERANCE = 5 * MINUTE

export const clockIsOff = (off: number | null): off is number => off !== null && Math.abs(off) >= TOLERANCE

/** 7 minutes, 3 hours, 2 days: never just one, given TOLERANCE and where the units change. */
function howFar(ms: number): string {
  if (ms < 1.5 * HOUR) return `${Math.round(ms / MINUTE)} minutes`
  if (ms < 36 * HOUR) return `${Math.round(ms / HOUR)} hours`
  return `${Math.round(ms / (24 * HOUR))} days`
}

export const clockText = (off: number): string =>
  `This device’s clock is about ${howFar(Math.abs(off))} ${off > 0 ? 'ahead' : 'behind'}. New entries get the wrong time, and an edit made here can ${
    off > 0 ? 'replace a newer one' : 'lose to an older one'} from another device. Set the clock right in this device’s settings; this message goes away after the next save.`

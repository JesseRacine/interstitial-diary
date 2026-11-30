import { dayKey } from './entry'

/*
 * Catch-up: writing entries for a past day (catch-up-plan.md). These helpers only pick times; addEntry(text, images,
 * at) saves at that time. Rules (the user, 2026-11-30):
 * - an empty day starts at noon;
 * - a day with entries starts one minute after its latest one, so a new entry never lands among them by surprise;
 * - after a save, the next one follows the entry just saved (+1 minute);
 * - the guess never leaves the day: near midnight it goes the smallest step after instead of a whole minute;
 * - gaps: each place between the day's entries offers a time in the middle of it; before the first entry one minute
 *   before it, after the last one the same time as the default.
 * `times` are the createdAt of the entries already on that day that the person can see (the caller picks which). All
 * the times are strictly after (or before) the entry they follow (or lead), so the order on screen is the order meant.
 */

const MINUTE = 60_000

/** Noon on a day (`2026-11-25`), local time. Far from midnight, so a daylight-saving change cannot move it to another day. */
export function noonOf(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d, 12).getTime()
}

/** The first whole minute strictly after `t`; if that is already the next day, the smallest step after `t`. */
function after(t: number): number {
  const next = (Math.floor(t / MINUTE) + 1) * MINUTE
  return dayKey(next) === dayKey(t) ? next : t + 1
}

/**
 * The time a new catch-up entry on `day` starts with. `lastSaved` is the entry just saved in this catch-up (ignored if
 * it is on another day): the next one follows it, even when the day has later entries (the person put it there).
 */
export function nextCatchUpTime(day: string, times: number[], lastSaved?: number): number {
  if (lastSaved !== undefined && dayKey(lastSaved) === day) return after(lastSaved)
  const own = times.filter((t) => dayKey(t) === day)
  return own.length ? after(Math.max(...own)) : noonOf(day)
}

/** A place a new entry can go on a day with entries: between `after` and `before` (either missing at the day's ends). */
export interface Gap {
  after?: number // the entry it comes after; missing: before the first entry
  before?: number // the entry it comes before; missing: after the last entry
  at: number // the time offered
}

/**
 * The gaps of a day with entries, in order: before the first, between each two, after the last. A gap too short to hold
 * a whole minute strictly between its two entries is left out (as is "before the first" when that is past midnight).
 */
export function dayGaps(day: string, times: number[]): Gap[] {
  const sorted = times.filter((t) => dayKey(t) === day).sort((a, b) => a - b)
  if (!sorted.length) return []
  const out: Gap[] = []
  const first = sorted[0]
  const lead = Math.floor(first / MINUTE) * MINUTE - MINUTE // the whole minute before the first entry's minute
  if (dayKey(lead) === day) out.push({ before: first, at: lead })
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1]
    const b = sorted[i]
    const mid = Math.floor((a + b) / 2 / MINUTE) * MINUTE
    if (mid > a && mid < b) out.push({ after: a, before: b, at: mid })
  }
  const last = sorted[sorted.length - 1]
  out.push({ after: last, at: after(last) })
  return out
}

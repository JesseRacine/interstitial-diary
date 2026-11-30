import { describe, expect, it } from 'vitest'
import { dayGaps, nextCatchUpTime, noonOf } from './catchUp'
import { dayKey } from './entry'

const at = (d: number, h: number, m = 0, s = 0, ms = 0) => new Date(2026, 10, d, h, m, s, ms).getTime()
const DAY = '2026-11-25'

describe('noonOf', () => {
  it('is 12:00 local time on that day', () => {
    expect(noonOf(DAY)).toBe(at(25, 12))
  })
})

describe('nextCatchUpTime', () => {
  it('an empty day starts at noon', () => {
    expect(nextCatchUpTime(DAY, [])).toBe(at(25, 12))
  })

  it('a day with entries starts on the whole minute after the latest one, not in the middle', () => {
    expect(nextCatchUpTime(DAY, [at(25, 20, 5, 30), at(25, 9, 14)])).toBe(at(25, 20, 6))
    expect(nextCatchUpTime(DAY, [at(25, 20, 5)])).toBe(at(25, 20, 6))
  })

  it('ignores times of other days', () => {
    expect(nextCatchUpTime(DAY, [at(24, 22), at(26, 8)])).toBe(at(25, 12))
  })

  it('follows the entry just saved, even before later entries of the day', () => {
    expect(nextCatchUpTime(DAY, [at(25, 9, 14), at(25, 20, 5)], at(25, 12))).toBe(at(25, 12, 1))
    expect(nextCatchUpTime(DAY, [at(25, 20, 5)], at(25, 19, 0))).toBe(at(25, 19, 1)) // a typed 7:00 pm → 7:01 pm
  })

  it('a saved entry of another day does not count', () => {
    expect(nextCatchUpTime(DAY, [], at(24, 12))).toBe(at(25, 12))
  })

  it('never leaves the day near midnight, and still comes after', () => {
    const late = at(25, 23, 59, 30)
    const t = nextCatchUpTime(DAY, [late])
    expect(dayKey(t)).toBe(DAY)
    expect(t).toBeGreaterThan(late)
    const t2 = nextCatchUpTime(DAY, [late], t)
    expect(dayKey(t2)).toBe(DAY)
    expect(t2).toBeGreaterThan(t)
  })
})

describe('dayGaps', () => {
  it('an empty day has none (the default noon is the only choice)', () => {
    expect(dayGaps(DAY, [])).toEqual([])
  })

  it('before the first, the middle of each gap, after the last', () => {
    expect(dayGaps(DAY, [at(25, 20, 5), at(25, 9, 14, 37)])).toEqual([
      { before: at(25, 9, 14, 37), at: at(25, 9, 13) },
      { after: at(25, 9, 14, 37), before: at(25, 20, 5), at: at(25, 14, 39) },
      { after: at(25, 20, 5), at: at(25, 20, 6) },
    ])
  })

  it('every offered time is strictly inside its gap, so the entry shows where it was put', () => {
    const times = [at(25, 7, 0, 10), at(25, 7, 3), at(25, 12, 0, 59), at(25, 18, 30)]
    for (const g of dayGaps(DAY, times)) {
      if (g.after !== undefined) expect(g.at).toBeGreaterThan(g.after)
      if (g.before !== undefined) expect(g.at).toBeLessThan(g.before)
      expect(dayKey(g.at)).toBe(DAY)
    }
  })

  it('leaves out a gap too short for a whole minute between, and "before" right after midnight', () => {
    const gaps = dayGaps(DAY, [at(25, 0, 0, 20), at(25, 9, 14, 10), at(25, 9, 14, 50)])
    expect(gaps.map((g) => [g.after, g.before])).toEqual([
      [at(25, 0, 0, 20), at(25, 9, 14, 10)],
      [at(25, 9, 14, 50), undefined],
    ])
  })
})

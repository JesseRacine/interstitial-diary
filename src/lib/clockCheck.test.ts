import { describe, expect, it } from 'vitest'
import { clockIsOff, clockText } from './clockCheck'

const MIN = 60_000
const HOUR = 60 * MIN

describe('a clock that is wrong enough to say so', () => {
  it.each<[string, number | null, boolean]>([
    ['not known', null, false],
    ['right', 0, false],
    ['a few minutes ahead', 4 * MIN, false],
    ['a few minutes behind', -4 * MIN, false],
    ['5 minutes ahead', 5 * MIN, true],
    ['5 minutes behind', -5 * MIN, true],
  ])('%s', (_what, off, wrong) => expect(clockIsOff(off)).toBe(wrong))

  it.each<[number, string]>([
    [7 * MIN, 'about 7 minutes ahead'],
    [-89 * MIN, 'about 89 minutes behind'],
    [90 * MIN, 'about 2 hours ahead'],
    [-3 * HOUR, 'about 3 hours behind'],
    [36 * HOUR, 'about 2 days ahead'],
    [-365 * 24 * HOUR, 'about 365 days behind'],
  ])('says how far (%i ms)', (off, words) => expect(clockText(off)).toContain(`This device’s clock is ${words}.`))

  it('says what can go wrong: ahead beats newer edits, behind loses to older ones', () => {
    expect(clockText(3 * HOUR)).toContain('replace a newer one')
    expect(clockText(-3 * HOUR)).toContain('lose to an older one')
  })
})
